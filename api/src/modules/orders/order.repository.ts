import type {
  Business,
  CreditNote,
  Location,
  Order,
  OrderActor,
  OrderAmendment,
  OrderEvent,
  OrderLine,
  OrderStatus,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import { Prisma as PrismaNs } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { utc } from "../../lib/sql.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export type OrderWithDetails = Order & {
  lines: OrderLine[];
  events: OrderEvent[];
  amendments: OrderAmendment[];
  creditNotes: Pick<CreditNote, "id" | "number" | "issuedAt" | "totals" | "currency">[];
  location: Pick<Location, "id" | "name" | "code" | "type" | "addressLine" | "city" | "phone">;
  business: Pick<Business, "id" | "name" | "slug">;
};

const details = {
  lines: { orderBy: { sku: "asc" } },
  events: { orderBy: { createdAt: "asc" } },
  amendments: { orderBy: { createdAt: "asc" } },
  creditNotes: { orderBy: { issuedAt: "asc" }, select: { id: true, number: true, issuedAt: true, totals: true, currency: true } },
  location: { select: { id: true, name: true, code: true, type: true, addressLine: true, city: true, phone: true } },
  business: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.OrderInclude;

export interface AmendableOrder {
  id: string;
  status: OrderStatus;
  fulfilmentType: Order["fulfilmentType"];
  locationId: string;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  promotionId: string | null;
}

/** What dispatch needs to move an order, read under a row lock. */
export interface DispatchSnapshot {
  id: string;
  businessId: string;
  number: number;
  status: OrderStatus;
  fulfilmentType: Order["fulfilmentType"];
  locationId: string;
  triedLocationIds: string[];
  rerouteCount: number;
  deliveryLatitude: number | null;
  deliveryLongitude: number | null;
  total: number;
  currency: string;
  customerUserId: string | null;
  locale: string;
  timezone: string;
  orderConfirmationMinutes: number;
  /** The order history is written in the business's language. */
  businessLocale: string;
}

export type NewOrder = Omit<Prisma.OrderUncheckedCreateInput, "lines" | "events" | "number" | "createdAt" | "updatedAt">;
export type NewOrderLine = Omit<Prisma.OrderLineUncheckedCreateInput, "id" | "orderId" | "businessId">;

export class OrderRepository {
  constructor(private readonly db: Db | Tx) {}

  /** Creates the order with its lines. Call inside a transaction. */
  async create(order: NewOrder & { number: number }, lines: NewOrderLine[]): Promise<Order> {
    const created = await this.db.order.create({ data: order });
    await this.db.orderLine.createMany({
      data: lines.map((line) => ({ ...line, orderId: created.id, businessId: order.businessId })),
    });
    return created;
  }

  async addEvent(event: {
    businessId: string;
    orderId: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    actor: OrderActor;
    actorUserId: string | null;
    note: string | null;
  }): Promise<void> {
    await this.db.orderEvent.create({ data: event });
  }

  findById(businessId: string, id: string): Promise<OrderWithDetails | null> {
    return this.db.order.findUnique({ where: { businessId_id: { businessId, id } }, include: details });
  }

  findByIdempotencyKey(businessId: string, idempotencyKey: string): Promise<Order | null> {
    return this.db.order.findUnique({ where: { businessId_idempotencyKey: { businessId, idempotencyKey } } });
  }

  /** Locks the order row for a status change and returns what the state machine needs. */
  async lock(businessId: string, id: string): Promise<Pick<Order, "status" | "fulfilmentType" | "locationId"> | null> {
    const rows = await this.db.$queryRaw<Pick<Order, "status" | "fulfilmentType" | "locationId">[]>`
      SELECT status, fulfilment_type AS "fulfilmentType", location_id AS "locationId"
      FROM orders WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  }

  // ─────────────── Amendments ───────────────

  /** Locks the order and returns what an amendment needs (status, place, money, promotion). */
  async lockForAmendment(businessId: string, id: string) {
    const rows = await this.db.$queryRaw<AmendableOrder[]>`
      SELECT id, status, fulfilment_type AS "fulfilmentType", location_id AS "locationId", subtotal, discount,
             delivery_fee AS "deliveryFee", total, promotion_id AS "promotionId"
      FROM orders WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    return rows[0] ?? null;
  }

  /** Lets this transaction (only) change an open order's lines and amounts; the triggers check the rest. */
  async beginAmendment(): Promise<void> {
    await this.db.$executeRaw`SELECT set_config('app.order_amendment', 'on', true)`;
  }

  async setLineQuantity(businessId: string, lineId: string, quantity: number, unitPrice: number): Promise<void> {
    await this.db.orderLine.update({ where: { id: lineId, businessId }, data: { quantity, lineTotal: unitPrice * quantity } });
  }

  async removeLine(businessId: string, lineId: string): Promise<void> {
    await this.db.orderLine.delete({ where: { id: lineId, businessId } });
  }

  async setAmounts(businessId: string, id: string, amounts: { subtotal: number; discount: number; total: number }): Promise<void> {
    await this.db.order.update({ where: { businessId_id: { businessId, id } }, data: amounts });
  }

  async addAmendment(data: Prisma.OrderAmendmentUncheckedCreateInput): Promise<void> {
    await this.db.orderAmendment.create({ data });
  }

  lines(businessId: string, orderId: string): Promise<OrderLine[]> {
    return this.db.orderLine.findMany({ where: { businessId, orderId } });
  }

  async updateStatus(
    businessId: string,
    id: string,
    data: { status: OrderStatus; paymentStatus?: PaymentStatus; cancelReason?: string | null; confirmDeadline?: null },
  ): Promise<void> {
    await this.db.order.update({ where: { businessId_id: { businessId, id } }, data });
  }

  /** What settlement needs when an order reaches a final state. */
  settlementView(businessId: string, id: string) {
    return this.db.order.findUniqueOrThrow({
      where: { businessId_id: { businessId, id } },
      select: { subtotal: true, discount: true, promotionId: true, referralCodeId: true, commissionBps: true },
    });
  }

  /** For notifications: who bought it and from which shop. */
  async summary(businessId: string, id: string) {
    return this.db.order.findUniqueOrThrow({
      where: { businessId_id: { businessId, id } },
      select: {
        id: true,
        businessId: true,
        number: true,
        total: true,
        currency: true,
        customerUserId: true,
        locale: true,
        contactName: true,
        contactEmail: true,
        business: { select: { name: true, slug: true } },
      },
    });
  }

  // ─────────────── Dispatch ───────────────

  /** Pending orders whose location did not confirm in time (not yet escalated). */
  dueForDispatch(now: Date, limit: number): Promise<{ id: string; businessId: string }[]> {
    return this.db.$queryRaw<{ id: string; businessId: string }[]>`
      SELECT id, business_id AS "businessId" FROM orders
      WHERE status = 'PENDING' AND escalated_at IS NULL AND confirm_deadline <= ${utc(now)}
      ORDER BY confirm_deadline
      LIMIT ${limit}`;
  }

  /**
   * Locks the order for dispatch. With `skipLocked` (the worker), an order another worker or
   * request is handling is skipped instead of waited for; `dueAt` re-checks it is still due.
   */
  async lockForDispatch(
    businessId: string,
    id: string,
    options: { skipLocked?: boolean; dueAt?: Date } = {},
  ): Promise<DispatchSnapshot | null> {
    const due = options.dueAt ?? null;
    const rows = options.skipLocked
      ? await this.db.$queryRaw<DispatchSnapshot[]>`${dispatchSelect(businessId, id, due)} FOR UPDATE OF o SKIP LOCKED`
      : await this.db.$queryRaw<DispatchSnapshot[]>`${dispatchSelect(businessId, id, due)} FOR UPDATE OF o`;
    return rows[0] ?? null;
  }

  async updateDispatch(
    businessId: string,
    id: string,
    data: {
      locationId?: string;
      triedLocationIds?: string[];
      rerouteCount?: number;
      confirmDeadline: Date | null;
      escalatedAt: Date | null;
    },
  ): Promise<void> {
    await this.db.order.update({ where: { businessId_id: { businessId, id } }, data });
  }

  async list(
    businessId: string,
    filters: { status?: OrderStatus; locationIds?: string[] },
    page: PageQuery,
  ): Promise<Page<OrderWithDetails>> {
    const rows = await this.db.order.findMany({
      where: {
        businessId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.locationIds ? { locationId: { in: filters.locationIds } } : {}),
      },
      include: details,
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }

  /** A signed-in customer's orders across every shop. */
  async listForCustomer(userId: string, page: PageQuery): Promise<Page<OrderWithDetails>> {
    const rows = await this.db.order.findMany({ where: { customerUserId: userId }, include: details, ...pageArgs(page) });
    return toPage(rows, page.limit);
  }

  findForCustomer(userId: string, id: string): Promise<OrderWithDetails | null> {
    return this.db.order.findFirst({ where: { id, customerUserId: userId }, include: details });
  }
}

function dispatchSelect(businessId: string, id: string, dueAt: Date | null) {
  return PrismaNs.sql`
    SELECT o.id, o.business_id AS "businessId", o.number, o.status, o.fulfilment_type AS "fulfilmentType",
           o.location_id AS "locationId", o.tried_location_ids AS "triedLocationIds", o.reroute_count AS "rerouteCount",
           o.delivery_latitude AS "deliveryLatitude", o.delivery_longitude AS "deliveryLongitude",
           o.total, o.currency, o.customer_user_id AS "customerUserId", o.locale,
           b.timezone, b.order_confirmation_minutes AS "orderConfirmationMinutes", b.locale AS "businessLocale"
    FROM orders o JOIN businesses b ON b.id = o.business_id
    WHERE o.business_id = ${businessId}::uuid AND o.id = ${id}::uuid
    ${
      dueAt
        ? PrismaNs.sql`AND o.status = 'PENDING' AND o.escalated_at IS NULL AND o.confirm_deadline <= ${utc(dueAt)}`
        : PrismaNs.empty
    }`;
}
