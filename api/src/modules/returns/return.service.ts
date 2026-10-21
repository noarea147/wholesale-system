import type { CreditNote } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { BusinessRuleError, NotFoundError } from "../../lib/errors.js";
import { asDocumentLocale, asLocale } from "../../lib/locale.js";
import { formatMoneyIn, money } from "../../lib/money.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import type { AuditRepository } from "../audit/audit.repository.js";
import type { CounterRepository } from "../businesses/counter.repository.js";
import type { InventoryRepository } from "../inventory/inventory.repository.js";
import { StockLedger } from "../inventory/stock-ledger.js";
import type { InvoiceRepository } from "../invoices/invoice.repository.js";
import { renderCreditNotePdf } from "../invoices/invoice-pdf.js";
import { toInvoiceSnapshot } from "../invoices/invoice.service.js";
import type { LocationService } from "../locations/location.service.js";
import type { EmailDeliveryService } from "../mail/email-delivery.service.js";
import type { EmailOutboxRepository } from "../mail/email-outbox.repository.js";
import { refundMessage } from "../mail/templates.js";
import type { OrderAccessTokens } from "../orders/order-access.js";
import type { OrderRepository } from "../orders/order.repository.js";
import { commissionAmount } from "../promotions/promotion-rules.js";
import type { ReferralRepository } from "../referrals/referral.repository.js";
import { computeCredit, type CreditBreakdown } from "./credit-note-calculator.js";
import type { CreditNoteRepository } from "./credit-note.repository.js";

export interface ReturnRepos {
  orders: OrderRepository;
  invoices: InvoiceRepository;
  creditNotes: CreditNoteRepository;
  counters: CounterRepository;
  inventory: InventoryRepository;
  referrals: ReferralRepository;
  audit: AuditRepository;
  emails: EmailOutboxRepository;
}

export interface ReturnInput {
  lines: { variantId: string; quantity: number }[];
  reason: string;
  /** Put the goods back on the shelf (no: damaged, thrown away). */
  restock: boolean;
  refundDelivery?: boolean;
}

type StoredLine = CreditBreakdown["lines"][number] & { variantId: string | null };

export function toCreditNoteDto(note: CreditNote) {
  const totals = note.totals as unknown as Omit<CreditBreakdown, "lines">; // written only by ReturnService
  return {
    id: note.id,
    number: note.number,
    orderId: note.orderId,
    issuedAt: note.issuedAt.toISOString(),
    reason: note.reason,
    restocked: note.restockLocationId !== null,
    lines: (note.lines as unknown as StoredLine[]).map((line) => ({
      sku: line.sku,
      description: line.description,
      quantity: line.quantity,
      total: money(line.totalInclVat, note.currency),
    })),
    totalInclVat: money(totals.totalInclVat, note.currency),
    totalVat: money(totals.totalVat, note.currency),
  };
}

/**
 * Goods returned after a completed order. The invoice never changes: a credit note (avoir)
 * offsets part of it — numbered per business and year, append-only — and the cash refunded is
 * recorded on it. Returned goods go back to stock (or not, when damaged); the referral partner's
 * commission on them is taken back; the customer is told and can download the credit note.
 */
export class ReturnService {
  constructor(
    private readonly repos: { creditNotes: CreditNoteRepository; invoices: InvoiceRepository; orders: OrderRepository },
    private readonly transaction: TransactionRunner<ReturnRepos>,
    private readonly locations: LocationService,
    private readonly accessTokens: OrderAccessTokens,
    private readonly emails: EmailDeliveryService,
    private readonly appUrl: string,
  ) {}

  async create(tenant: MembershipContext, orderId: string, input: ReturnInput) {
    const { businessId } = tenant;
    const result = await this.transaction(async ({ orders, invoices, creditNotes, counters, inventory, referrals, audit, emails }) => {
      // The order row lock serialises returns of the same order.
      const order = await orders.lock(businessId, orderId);
      if (!order) throw new NotFoundError("Order");
      await this.locations.assertAccess(tenant, order.locationId);
      if (order.status !== "COMPLETED") throw new BusinessRuleError("Only completed orders can be returned", "ORDER_NOT_COMPLETED");
      const invoice = await invoices.findByOrder(businessId, orderId);
      if (!invoice) throw new NotFoundError("Invoice");

      const orderLines = await orders.lines(businessId, orderId);
      const skuOf = new Map(orderLines.map((line) => [line.variantId, line.sku]));
      for (const line of input.lines) {
        if (!skuOf.has(line.variantId)) throw new BusinessRuleError("This item is not in the order", "LINE_NOT_IN_ORDER", { variantId: line.variantId });
      }
      const previous = await creditNotes.listForOrder(businessId, orderId);
      const alreadyReturned = new Map<string, number>();
      for (const note of previous) {
        for (const line of note.lines as unknown as StoredLine[]) alreadyReturned.set(line.sku, (alreadyReturned.get(line.sku) ?? 0) + line.quantity);
      }

      const snapshot = toInvoiceSnapshot(invoice);
      const credit = computeCredit({
        invoiceLines: snapshot.breakdown.lines,
        alreadyReturned,
        returns: input.lines.map((line) => ({ sku: skuOf.get(line.variantId)!, quantity: line.quantity })),
        refundDelivery: input.refundDelivery ?? false,
      });

      const settings = await invoices.documentSettings(businessId);
      const now = new Date();
      const year = Number(new Intl.DateTimeFormat("en", { timeZone: settings.timezone, year: "numeric" }).format(now));
      const sequence = await counters.next(businessId, `credit-note:${year}`);
      const variantOf = new Map(orderLines.map((line) => [line.sku, line.variantId]));
      const { lines, ...totals } = credit;
      const note = await creditNotes.create({
        businessId,
        invoiceId: invoice.id,
        orderId,
        number: `AV-${year}-${String(sequence).padStart(6, "0")}`,
        issuedAt: now,
        currency: invoice.currency,
        reason: input.reason,
        restockLocationId: input.restock ? order.locationId : null,
        lines: lines.map((line) => ({ ...line, variantId: variantOf.get(line.sku) ?? null })),
        totals,
        createdById: tenant.userId,
      });

      const goods = input.lines.filter((line) => line.quantity > 0);
      if (input.restock && goods.length > 0) {
        await new StockLedger(inventory, { businessId, actorUserId: tenant.userId }).putIn(order.locationId, goods, "CUSTOMER_RETURN", {
          referenceType: "CREDIT_NOTE",
          referenceId: note.id,
        });
      }

      // The partner earned commission on these goods: take back their share (never more than is left).
      const terms = await orders.settlementView(businessId, orderId);
      if (terms.referralCodeId && terms.commissionBps && credit.goodsInclVat > 0) {
        const remaining = await referrals.orderCommission(orderId);
        const reversal = Math.min(commissionAmount(credit.goodsInclVat, terms.commissionBps), remaining);
        const referral = await referrals.findById(businessId, terms.referralCodeId);
        if (referral && reversal > 0) {
          await referrals.addEntry({
            businessId,
            referralCodeId: referral.id,
            partnerUserId: referral.partnerUserId,
            type: "REVERSAL",
            amount: -reversal,
            orderId,
            note: note.number,
          });
        }
      }

      await audit.record({
        businessId,
        actorUserId: tenant.userId,
        action: "order.returned",
        targetType: "credit_note",
        targetId: note.id,
        data: { orderId, number: note.number, total: credit.totalInclVat, restocked: input.restock, reason: input.reason },
      });

      const summary = await orders.summary(businessId, orderId);
      if (!summary.contactEmail) return { note, emailIds: [] };
      const locale = asLocale(summary.locale);
      const url = `${this.appUrl}/shops/${summary.business.slug}/orders/${orderId}?token=${this.accessTokens.issue(orderId)}`;
      const emailId = await emails.enqueue(
        refundMessage(
          locale,
          summary.contactEmail,
          { shopName: summary.business.name, number: summary.number, contactName: summary.contactName, total: formatMoneyIn(locale, credit.totalInclVat, invoice.currency), creditNote: note.number },
          url,
        ),
      );
      return { note, emailIds: [emailId] };
    });
    await this.emails.deliverNow(result.emailIds);
    return toCreditNoteDto(result.note);
  }

  async list(businessId: string, page: PageQuery) {
    return mapPage(await this.repos.creditNotes.list(businessId, page), toCreditNoteDto);
  }

  async pdf(businessId: string, creditNoteId: string) {
    const note = await this.repos.creditNotes.findById(businessId, creditNoteId);
    if (!note) throw new NotFoundError("Credit note");
    return this.render(note);
  }

  /** For the customer or a guest, once they proved access to the order. */
  async pdfForOrder(businessId: string, orderId: string, creditNoteId: string) {
    const note = await this.repos.creditNotes.findById(businessId, creditNoteId);
    if (!note || note.orderId !== orderId) throw new NotFoundError("Credit note");
    return this.render(note);
  }

  private async render(note: CreditNote) {
    const invoice = (await this.repos.invoices.findById(note.businessId, note.invoiceId))!;
    const snapshot = toInvoiceSnapshot(invoice);
    const { locale, timezone } = await this.repos.invoices.documentSettings(note.businessId);
    const totals = note.totals as unknown as Omit<CreditBreakdown, "lines">;
    const lines = (note.lines as unknown as StoredLine[]).map((line) => ({ ...line, discount: 0 }));
    const content = await renderCreditNotePdf(
      {
        number: note.number,
        issuedAt: note.issuedAt.toISOString(),
        invoiceNumber: invoice.number,
        orderNumber: snapshot.orderNumber,
        currency: note.currency,
        reason: note.reason,
        seller: snapshot.seller,
        buyer: snapshot.buyer,
        lines,
        vatSummary: totals.vatSummary,
        totalExclVat: totals.totalExclVat,
        totalVat: totals.totalVat,
        totalInclVat: totals.totalInclVat,
      },
      asDocumentLocale(locale),
      timezone,
    );
    return { filename: `${asDocumentLocale(locale) === "fr" ? "avoir" : "credit-note"}-${note.number}.pdf`, content };
  }
}

