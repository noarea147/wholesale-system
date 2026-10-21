import { randomUUID } from "node:crypto";
import { causeText } from "../dispatch/dispatch-texts.js";
import { Prisma } from "@prisma/client";
import { AppError, BusinessRuleError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { hashToken } from "../../lib/crypto.js";
import type { Logger } from "../../lib/logger.js";
import { formatMoneyIn, money } from "../../lib/money.js";
import type { Locale } from "../../lib/locale.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { CustomerRepository } from "../customers/customer.repository.js";
import type { InventoryRepository } from "../inventory/inventory.repository.js";
import { StockLedger } from "../inventory/stock-ledger.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { orderPlacedMessage } from "../mail/templates.js";
import type { PriceListRepository } from "../pricing/price-list.repository.js";
import { resolveUnitPrice } from "../pricing/price-resolver.js";
import type { CheckoutRepository, CheckoutShop, FulfilmentCandidate } from "./checkout.repository.js";
import type { OrderAccessTokens } from "./order-access.js";
import { rankForDelivery } from "./fulfilment-router.js";
import { confirmationDeadline, type OpeningHours } from "../dispatch/opening-hours.js";
import type { NotificationRepository } from "../notifications/notification.repository.js";
import { OrderNotifier } from "../notifications/order-notifier.js";
import type { OrderRepository } from "./order.repository.js";
import type { CounterRepository } from "../businesses/counter.repository.js";
import type { PromotionRepository } from "../promotions/promotion.repository.js";
import { normalizeCode, promotionDiscount } from "../promotions/promotion-rules.js";
import type { ReferralRepository } from "../referrals/referral.repository.js";
import { toCustomerOrderDto, type CustomerOrderDto } from "./order.dto.js";
import type { CheckoutInput, QuoteInput } from "./order.schemas.js";

/** Totals are stored as INTEGER; refuse orders that could not be represented. */
const MAX_ORDER_TOTAL = 2_000_000_000;
const MAX_ATTEMPTS = 3;

export interface CheckoutRepos {
  orders: OrderRepository;
  inventory: InventoryRepository;
  customers: CustomerRepository;
  notifications: NotificationRepository;
  emails: EmailOutboxRepository;
  counters: CounterRepository;
  promotions: PromotionRepository;
}

interface PricedLine {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  quantity: number;
  unitPrice: number;
  retailUnitPrice: number;
  lineTotal: number;
  vatRateBps: number;
}

/** Everything an order needs, computed from the database — never from client-sent prices. */
interface CheckoutPlan {
  shop: CheckoutShop;
  pricing: { mode: "RETAIL" | "WHOLESALE"; priceListId: string | null };
  lines: PricedLine[];
  subtotal: number;
  discount: number;
  promotion: { id: string; code: string; oncePerCustomer: boolean } | null;
  referral: { id: string; code: string; commissionBps: number } | null;
  deliveryFee: number;
  total: number;
  location: FulfilmentCandidate;
}

interface Deps {
  checkout: CheckoutRepository;
  orders: OrderRepository;
  customers: CustomerRepository;
  priceLists: PriceListRepository;
  promotions: PromotionRepository;
  referrals: ReferralRepository;
  transaction: TransactionRunner<CheckoutRepos>;
  accessTokens: OrderAccessTokens;
  emails: EmailDeliveryService;
  logger: Logger;
  appUrl: string;
}

export class CheckoutService {
  constructor(private readonly deps: Deps) {}

  /** A dry run of checkout: same prices, same fees, same stock check, same errors. */
  async quote(shopSlug: string, input: QuoteInput, viewerUserId: string | null) {
    const plan = await this.plan(shopSlug, input, viewerUserId);
    const currency = plan.shop.currency;
    return {
      pricing: plan.pricing.mode,
      lines: plan.lines.map((line) => ({
        ...line,
        unitPrice: money(line.unitPrice, currency),
        retailUnitPrice: money(line.retailUnitPrice, currency),
        lineTotal: money(line.lineTotal, currency),
      })),
      subtotal: money(plan.subtotal, currency),
      discount: money(plan.discount, currency),
      promoCode: plan.promotion?.code ?? null,
      referralCode: plan.referral?.code ?? null,
      deliveryFee: money(plan.deliveryFee, currency),
      total: money(plan.total, currency),
      fulfilment: {
        type: input.fulfilment.type,
        location: { name: plan.location.name, address: plan.location.addressLine, city: plan.location.city },
      },
    };
  }

  /**
   * Places the order. Idempotent per (shop, Idempotency-Key): a retry returns the original order.
   * Stock is reserved in the same transaction that creates the order; if another order took the
   * stock between planning and reserving, the plan is recomputed (possibly at another location).
   */
  async place(
    shopSlug: string,
    input: CheckoutInput,
    idempotencyKey: string,
    viewerUserId: string | null,
    /** The customer's language: their emails and notifications about this order use it. */
    locale: Locale,
  ): Promise<{ order: CustomerOrderDto; accessToken: string; created: boolean }> {
    const shop = await this.findShop(shopSlug);
    const requestHash = hashToken(JSON.stringify({ input, viewerUserId }));

    const existing = await this.replay(shop.id, idempotencyKey, requestHash);
    if (existing) return existing;

    for (let attempt = 1; ; attempt++) {
      const plan = await this.plan(shopSlug, input, viewerUserId);
      if (input.expectedTotal !== undefined && input.expectedTotal !== plan.total) {
        throw new AppError(409, "PRICE_CHANGED", "Prices changed since you last looked; review the new total", {
          total: money(plan.total, plan.shop.currency),
        });
      }

      const orderId = randomUUID();
      const accessToken = this.deps.accessTokens.issue(orderId);
      let emailIds: string[];
      try {
        emailIds = await this.deps.transaction((repos) =>
          this.persist(repos, plan, input, { orderId, accessToken, idempotencyKey, requestHash, viewerUserId, locale }),
        );
      } catch (error) {
        if (isIdempotencyConflict(error)) return (await this.replay(shop.id, idempotencyKey, requestHash))!;
        if (error instanceof AppError && error.code === "INSUFFICIENT_STOCK" && attempt < MAX_ATTEMPTS) continue;
        if (error instanceof AppError && error.code === "INSUFFICIENT_STOCK") throw this.outOfStockAfterRace();
        throw error;
      }

      await this.deps.emails.deliverNow(emailIds);
      const order = (await this.deps.orders.findById(shop.id, orderId))!;
      return { order: toCustomerOrderDto(order), accessToken, created: true };
    }
  }

  // ─────────────── Planning ───────────────

  private async plan(shopSlug: string, input: QuoteInput, viewerUserId: string | null): Promise<CheckoutPlan> {
    const shop = await this.findShop(shopSlug);
    const { fulfilment } = input;

    if (fulfilment.type === "DELIVERY" && !shop.deliveryEnabled) throw this.fulfilmentUnavailable("Delivery");
    if (fulfilment.type === "PICKUP" && !shop.pickupEnabled) throw this.fulfilmentUnavailable("Pickup");

    const pricing = await this.viewerPricing(shop.id, viewerUserId);
    const lines = await this.priceLines(shop, input.lines, pricing.priceListId);
    const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);

    const { discount, promotion } = await this.applyPromotion(shop.id, input.promoCode, subtotal, viewerUserId);
    const goods = subtotal - discount;
    await this.assertWholesaleMinimum(shop, pricing.priceListId, goods);
    const referral = await this.findReferral(shop.id, input.referralCode, viewerUserId);

    // Free delivery is judged on what the customer actually pays for goods.
    const freeDelivery = shop.freeDeliveryThreshold !== null && goods >= shop.freeDeliveryThreshold;
    const deliveryFee = fulfilment.type === "DELIVERY" && !freeDelivery ? shop.deliveryFee : 0;
    const total = goods + deliveryFee;
    if (total > MAX_ORDER_TOTAL) {
      throw new BusinessRuleError("This order is too large to place online; contact the shop", "ORDER_TOO_LARGE");
    }

    const location = await this.chooseLocation(shop, input, referral?.locationId ?? null);
    return {
      shop,
      pricing,
      lines,
      subtotal,
      discount,
      promotion,
      referral: referral ? { id: referral.id, code: referral.code, commissionBps: referral.commissionBps } : null,
      deliveryFee,
      total,
      location,
    };
  }

  /** Promo codes are optional; an unknown or invalid code is an error, never silently ignored. */
  private async applyPromotion(businessId: string, code: string | undefined, subtotal: number, viewerUserId: string | null) {
    if (!code) return { discount: 0, promotion: null };
    const promotion = await this.deps.promotions.findByCode(businessId, normalizeCode(code));
    if (!promotion) throw new BusinessRuleError("This promo code does not exist", "PROMO_INVALID");

    const discount = promotionDiscount(promotion, subtotal, new Date(), { signedIn: viewerUserId !== null });
    if (promotion.oncePerCustomer && viewerUserId && (await this.deps.promotions.usesBy(promotion.id, viewerUserId)) > 0) {
      throw new BusinessRuleError("You have already used this promo code", "PROMO_ALREADY_USED");
    }
    return { discount, promotion: { id: promotion.id, code: promotion.code, oncePerCustomer: promotion.oncePerCustomer } };
  }

  /** Wholesale price lists may require a minimum order value (goods after discount). */
  private async assertWholesaleMinimum(shop: CheckoutShop, priceListId: string | null, goods: number): Promise<void> {
    if (!priceListId) return;
    const priceList = await this.deps.priceLists.findById(shop.id, priceListId);
    if (priceList?.minOrderAmount !== null && priceList?.minOrderAmount !== undefined && goods < priceList.minOrderAmount) {
      throw new BusinessRuleError("Your order is below the minimum for wholesale orders", "BELOW_MINIMUM_ORDER", {
        minimum: money(priceList.minOrderAmount, shop.currency),
        current: money(goods, shop.currency),
      });
    }
  }

  /** A referral code credits a partner; you cannot refer yourself. */
  private async findReferral(businessId: string, code: string | undefined, viewerUserId: string | null) {
    if (!code) return null;
    const referral = await this.deps.referrals.findActiveByCode(businessId, normalizeCode(code));
    if (!referral) throw new BusinessRuleError("This referral code is not valid", "REFERRAL_INVALID");
    if (viewerUserId && referral.partnerUserId === viewerUserId) {
      throw new BusinessRuleError("You cannot use your own referral code", "REFERRAL_SELF");
    }
    return referral;
  }

  /** Blocked customers cannot buy; wholesale customers get their price list. */
  private async viewerPricing(businessId: string, viewerUserId: string | null): Promise<CheckoutPlan["pricing"]> {
    if (!viewerUserId) return { mode: "RETAIL", priceListId: null };
    const customer = await this.deps.customers.findByUser(businessId, viewerUserId);
    if (customer?.status === "BLOCKED") {
      throw new ForbiddenError("This account cannot place orders with this shop", "CUSTOMER_BLOCKED");
    }
    const priceListId = await this.deps.customers.activePriceListId(businessId, viewerUserId);
    return priceListId ? { mode: "WHOLESALE", priceListId } : { mode: "RETAIL", priceListId: null };
  }

  private async priceLines(
    shop: CheckoutShop,
    wanted: QuoteInput["lines"],
    priceListId: string | null,
  ): Promise<PricedLine[]> {
    const businessId = shop.id;
    const variantIds = wanted.map((line) => line.variantId);
    const variants = new Map((await this.deps.checkout.variants(businessId, variantIds)).map((v) => [v.id, v]));

    const unavailable = wanted.filter((line) => {
      const variant = variants.get(line.variantId);
      return !variant || variant.status !== "ACTIVE" || variant.product.status !== "ACTIVE";
    });
    if (unavailable.length > 0) {
      throw new BusinessRuleError("Some items are no longer available", "ITEM_UNAVAILABLE", {
        variantIds: unavailable.map((line) => line.variantId),
      });
    }

    const belowMinimum = wanted.filter((line) => line.quantity < variants.get(line.variantId)!.minOrderQuantity);
    if (belowMinimum.length > 0) {
      throw new BusinessRuleError("Some items have a minimum order quantity", "BELOW_MINIMUM_QUANTITY", {
        lines: belowMinimum.map((line) => ({
          variantId: line.variantId,
          requested: line.quantity,
          minimum: variants.get(line.variantId)!.minOrderQuantity,
        })),
      });
    }

    const tiers = priceListId
      ? await this.deps.priceLists.tiersForVariants(businessId, priceListId, variantIds)
      : new Map<string, never[]>();

    return wanted.map(({ variantId, quantity }) => {
      const variant = variants.get(variantId)!;
      const { unitPrice } = resolveUnitPrice(variant.price, quantity, tiers.get(variantId) ?? []);
      return {
        variantId,
        sku: variant.sku,
        productName: variant.product.name,
        variantName: variant.name,
        quantity,
        unitPrice,
        retailUnitPrice: variant.price,
        lineTotal: unitPrice * quantity,
        vatRateBps: variant.product.vatRateBps ?? shop.vatRateBps,
      };
    });
  }

  /**
   * Pickup: the chosen point of sale must have everything.
   * Delivery: the nearest active, online-selling location that has everything.
   * Orders are never split across locations.
   */
  private async chooseLocation(
    shop: CheckoutShop,
    input: QuoteInput,
    preferredLocationId: string | null,
  ): Promise<FulfilmentCandidate> {
    const businessId = shop.id;
    const { fulfilment, lines } = input;

    if (fulfilment.type === "PICKUP") {
      const location = await this.deps.checkout.pickupLocation(businessId, fulfilment.locationId);
      if (!location) throw new NotFoundError("Pickup location");
      const able = await this.deps.checkout.locationsWithAllLines(businessId, lines, { onlyIds: [location.id] });
      if (able.length === 0) throw await this.outOfStock(businessId, input, [location.id]);
      return location;
    }

    const candidates = await this.deps.checkout.locationsWithAllLines(businessId, lines);
    if (candidates.length === 0) throw await this.outOfStock(businessId, input);

    const ranked = rankForDelivery(candidates, { latitude: fulfilment.latitude, longitude: fulfilment.longitude });
    if (ranked.length === 0) {
      throw new BusinessRuleError("We do not deliver to this address yet; try pickup", "OUT_OF_DELIVERY_AREA");
    }
    // Same rule as dispatch: a location whose schedule is never open can never confirm, so skip it.
    const now = new Date();
    const confirmable = ranked.filter(
      (location) =>
        confirmationDeadline(location.openingHours as OpeningHours | null, shop.timezone, now, shop.orderConfirmationMinutes) !==
        null,
    );
    // A referral code tied to a point of sale sends the order there when that shop can serve it.
    const preferred = preferredLocationId ? confirmable.find((location) => location.id === preferredLocationId) : undefined;
    return preferred ?? confirmable[0] ?? ranked[0]!;
  }

  // ─────────────── Persisting ───────────────

  /** Writes everything an order is, in one transaction. Returns the queued email IDs to send after commit. */
  private async persist(
    { orders, inventory, customers, notifications, emails, counters, promotions }: CheckoutRepos,
    plan: CheckoutPlan,
    input: CheckoutInput,
    ids: { orderId: string; accessToken: string; idempotencyKey: string; requestHash: string; viewerUserId: string | null; locale: Locale },
  ): Promise<string[]> {
    const businessId = plan.shop.id;
    const { fulfilment, contact } = input;

    // Lock order: stock rows (sorted by the ledger) first, the order-number counter last.
    await new StockLedger(inventory, { businessId, actorUserId: ids.viewerUserId }).reserve(
      plan.location.id,
      plan.lines.map(({ variantId, quantity }) => ({ variantId, quantity })),
      { referenceType: "ORDER", referenceId: ids.orderId },
    );
    if (ids.viewerUserId) await customers.ensure(businessId, ids.viewerUserId);

    // Taking the redemption locks the promotion row: concurrent checkouts with this code queue
    // here, so the cap and the once-per-customer rule hold even under a rush.
    if (plan.promotion) {
      if (!(await promotions.redeem(plan.promotion.id))) {
        throw new BusinessRuleError("This promo code has just been fully used", "PROMO_EXHAUSTED");
      }
      if (plan.promotion.oncePerCustomer && ids.viewerUserId && (await promotions.usesBy(plan.promotion.id, ids.viewerUserId)) > 0) {
        throw new BusinessRuleError("You have already used this promo code", "PROMO_ALREADY_USED");
      }
    }

    // The location gets N minutes of its own opening time to confirm. A schedule that is
    // never open cannot confirm at all, so such an order is escalated straight away.
    const now = new Date();
    const deadline = confirmationDeadline(
      plan.location.openingHours as OpeningHours | null,
      plan.shop.timezone,
      now,
      plan.shop.orderConfirmationMinutes,
    );

    const number = await counters.next(businessId, "order");
    await orders.create(
      {
        id: ids.orderId,
        confirmDeadline: deadline,
        triedLocationIds: [plan.location.id],
        escalatedAt: deadline ? null : now,
        businessId,
        number,
        fulfilmentType: fulfilment.type,
        locationId: plan.location.id,
        paymentMethod: fulfilment.type === "DELIVERY" ? "CASH_ON_DELIVERY" : "PAY_AT_PICKUP",
        pricingMode: plan.pricing.mode,
        priceListId: plan.pricing.priceListId,
        customerUserId: ids.viewerUserId,
        contactName: contact.name,
        contactPhone: contact.phone,
        contactEmail: contact.email ?? null,
        locale: ids.locale,
        deliveryAddress: fulfilment.type === "DELIVERY" ? fulfilment.address : null,
        deliveryCity: fulfilment.type === "DELIVERY" ? fulfilment.city : null,
        deliveryLatitude: fulfilment.type === "DELIVERY" ? fulfilment.latitude : null,
        deliveryLongitude: fulfilment.type === "DELIVERY" ? fulfilment.longitude : null,
        customerNote: input.note ?? "",
        currency: plan.shop.currency,
        subtotal: plan.subtotal,
        discount: plan.discount,
        promotionId: plan.promotion?.id ?? null,
        referralCodeId: plan.referral?.id ?? null,
        commissionBps: plan.referral?.commissionBps ?? null,
        deliveryFee: plan.deliveryFee,
        deliveryVatRateBps: plan.shop.vatRateBps,
        total: plan.total,
        accessTokenHash: hashToken(ids.accessToken),
        idempotencyKey: ids.idempotencyKey,
        requestHash: ids.requestHash,
      },
      plan.lines,
    );
    await orders.addEvent({
      businessId,
      orderId: ids.orderId,
      fromStatus: null,
      toStatus: "PENDING",
      actor: "CUSTOMER",
      actorUserId: ids.viewerUserId,
      note: null,
    });

    const notifier = new OrderNotifier(notifications);
    const summary = {
      id: ids.orderId,
      businessId,
      number,
      total: plan.total,
      currency: plan.shop.currency,
      customerUserId: ids.viewerUserId,
      locale: ids.locale,
    };
    await notifier.assigned(summary, plan.location);
    if (!deadline) await notifier.escalated(summary, (locale) => causeText({ reason: { kind: "noHours", location: plan.location.name } }, locale));

    if (!contact.email) return [];
    const url = `${this.deps.appUrl}/shops/${plan.shop.slug}/orders/${ids.orderId}?token=${ids.accessToken}`;
    const emailId = await emails.enqueue(
      orderPlacedMessage(
        ids.locale,
        contact.email,
        {
          shopName: plan.shop.name,
          number,
          contactName: contact.name,
          total: formatMoneyIn(ids.locale, plan.total, plan.shop.currency),
          fulfilment: fulfilment.type,
        },
        url,
      ),
    );
    return [emailId];
  }

  /** Same key + same request → the original order. Same key + different request → refuse. */
  private async replay(businessId: string, idempotencyKey: string, requestHash: string) {
    const existing = await this.deps.orders.findByIdempotencyKey(businessId, idempotencyKey);
    if (!existing) return null;
    if (existing.requestHash !== requestHash) {
      throw new AppError(409, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different order");
    }
    const order = (await this.deps.orders.findById(businessId, existing.id))!;
    return { order: toCustomerOrderDto(order), accessToken: this.deps.accessTokens.issue(existing.id), created: false };
  }

  // ─────────────── Errors ───────────────

  private async findShop(shopSlug: string): Promise<CheckoutShop> {
    const shop = await this.deps.checkout.shop(shopSlug);
    if (!shop) throw new NotFoundError("Shop");
    return shop;
  }

  private fulfilmentUnavailable(kind: string): BusinessRuleError {
    return new BusinessRuleError(`${kind} is not offered by this shop`, "FULFILMENT_UNAVAILABLE");
  }

  /** Says which lines are short and the most one location could supply. */
  private async outOfStock(businessId: string, input: QuoteInput, locationIds?: string[]): Promise<BusinessRuleError> {
    const best = await this.deps.checkout.bestAvailability(
      businessId,
      input.lines.map((line) => line.variantId),
      locationIds,
    );
    const short = input.lines
      .map((line) => ({ variantId: line.variantId, requested: line.quantity, available: Math.max(best.get(line.variantId) ?? 0, 0) }))
      .filter((line) => line.available < line.requested);
    return new BusinessRuleError(
      short.length > 0 ? "Some items are out of stock" : "No single location can supply the whole order",
      "OUT_OF_STOCK",
      { lines: short },
    );
  }

  private outOfStockAfterRace(): BusinessRuleError {
    return new BusinessRuleError("Items sold out while placing the order; please try again", "OUT_OF_STOCK", { lines: [] });
  }
}

function isIdempotencyConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    JSON.stringify(error.meta ?? {}).includes("idempotency_key")
  );
}
