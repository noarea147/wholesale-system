import type { Invoice, Prisma } from "@prisma/client";
import { asDocumentLocale } from "../../lib/locale.js";
import { NotFoundError } from "../../lib/errors.js";
import { mapPage, type PageQuery } from "../../lib/pagination.js";
import { money } from "../../lib/money.js";
import type { CounterRepository } from "../businesses/counter.repository.js";
import { computeInvoice, type InvoiceBreakdown } from "./invoice-calculator.js";
import type { InvoiceRepository } from "./invoice.repository.js";
import { renderInvoicePdf } from "./invoice-pdf.js";

export interface InvoiceRepos {
  invoices: InvoiceRepository;
  counters: CounterRepository;
}

export interface InvoiceParty {
  name: string;
  legalName?: string | null;
  taxId: string | null;
  address: string | null;
  phone?: string | null;
  email?: string | null;
}

/** The frozen content of an invoice, as stored and as rendered. */
export interface InvoiceSnapshot {
  number: string;
  issuedAt: string;
  orderNumber: number;
  paymentMethod: string;
  currency: string;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  breakdown: InvoiceBreakdown;
}

function yearIn(timezone: string, at: Date): number {
  return Number(new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric" }).format(at));
}

export function toInvoiceSnapshot(invoice: Invoice): InvoiceSnapshot {
  const totals = invoice.totals as unknown as Omit<InvoiceBreakdown, "lines"> & { orderNumber: number; paymentMethod: string };
  return {
    number: invoice.number,
    issuedAt: invoice.issuedAt.toISOString(),
    orderNumber: totals.orderNumber,
    paymentMethod: totals.paymentMethod,
    currency: invoice.currency,
    seller: invoice.seller as unknown as InvoiceParty,
    buyer: invoice.buyer as unknown as InvoiceParty,
    breakdown: {
      lines: invoice.lines as unknown as InvoiceBreakdown["lines"],
      vatSummary: totals.vatSummary,
      totalExclVat: totals.totalExclVat,
      totalVat: totals.totalVat,
      totalInclVat: totals.totalInclVat,
    },
  };
}

function toInvoiceDto(invoice: Invoice) {
  const snapshot = toInvoiceSnapshot(invoice);
  const m = (amount: number) => money(amount, invoice.currency);
  return {
    id: invoice.id,
    orderId: invoice.orderId,
    number: snapshot.number,
    issuedAt: snapshot.issuedAt,
    orderNumber: snapshot.orderNumber,
    seller: snapshot.seller,
    buyer: snapshot.buyer,
    lines: snapshot.breakdown.lines.map((line) => ({
      ...line,
      unitPriceInclVat: m(line.unitPriceInclVat),
      discount: m(line.discount),
      totalInclVat: m(line.totalInclVat),
      vat: m(line.vat),
      totalExclVat: m(line.totalExclVat),
    })),
    vatSummary: snapshot.breakdown.vatSummary.map((bucket) => ({
      vatRateBps: bucket.vatRateBps,
      totalExclVat: m(bucket.totalExclVat),
      vat: m(bucket.vat),
    })),
    totalExclVat: m(snapshot.breakdown.totalExclVat),
    totalVat: m(snapshot.breakdown.totalVat),
    totalInclVat: m(snapshot.breakdown.totalInclVat),
  };
}

/**
 * Invoices are issued once, when an order completes (cash received), inside that transaction.
 * Numbers run per business and calendar year (in the business's time zone) with no gaps.
 * The stored snapshot is final: later changes to the business or customer never alter it.
 */
export class InvoiceService {
  constructor(private readonly invoices: InvoiceRepository) {}

  async issue({ invoices, counters }: InvoiceRepos, businessId: string, orderId: string, now = new Date()): Promise<Invoice> {
    const order = await invoices.orderForInvoice(businessId, orderId);
    const year = yearIn(order.business.timezone, now);
    const sequence = await counters.next(businessId, `invoice:${year}`);
    const number = `${year}-${String(sequence).padStart(6, "0")}`;

    const breakdown = computeInvoice({
      lines: order.lines.map((line) => ({
        sku: line.sku,
        description: `${line.productName} — ${line.variantName}`,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
        vatRateBps: line.vatRateBps,
      })),
      discount: order.discount,
      deliveryFee: order.deliveryFee,
      deliveryVatRateBps: order.deliveryVatRateBps,
    });
    if (breakdown.totalInclVat !== order.total) {
      throw new Error(`Invoice total ${breakdown.totalInclVat} does not match order total ${order.total}`);
    }

    const company = order.customer?.customerAccounts[0];
    const seller: InvoiceParty = {
      name: order.business.name,
      legalName: order.business.legalName,
      taxId: order.business.taxId,
      address: order.business.legalAddress,
    };
    const buyer: InvoiceParty = {
      name: company?.companyName ?? order.contactName,
      taxId: company?.taxId ?? null,
      address: order.deliveryAddress ? `${order.deliveryAddress}, ${order.deliveryCity}` : null,
      phone: order.contactPhone,
      email: order.contactEmail,
    };
    const { lines, ...totals } = breakdown;

    return invoices.create({
      businessId,
      orderId,
      number,
      issuedAt: now,
      currency: order.currency,
      seller: seller as unknown as Prisma.InputJsonObject,
      buyer: buyer as unknown as Prisma.InputJsonObject,
      lines: lines as unknown as Prisma.InputJsonArray,
      totals: { ...totals, orderNumber: order.number, paymentMethod: order.paymentMethod } as unknown as Prisma.InputJsonObject,
    });
  }

  async list(businessId: string, page: PageQuery) {
    return mapPage(await this.invoices.list(businessId, page), toInvoiceDto);
  }

  async get(businessId: string, invoiceId: string) {
    return toInvoiceDto(await this.findOrThrow(businessId, invoiceId));
  }

  async pdf(businessId: string, invoiceId: string): Promise<{ filename: string; content: Buffer }> {
    return this.render(await this.findOrThrow(businessId, invoiceId));
  }

  /** For customer and guest access, once the caller has proven access to the order. */
  async pdfForOrder(businessId: string, orderId: string): Promise<{ filename: string; content: Buffer }> {
    const invoice = await this.invoices.findByOrder(businessId, orderId);
    if (!invoice) throw new NotFoundError("Invoice");
    return this.render(invoice);
  }

  private async findOrThrow(businessId: string, invoiceId: string): Promise<Invoice> {
    const invoice = await this.invoices.findById(businessId, invoiceId);
    if (!invoice) throw new NotFoundError("Invoice");
    return invoice;
  }

  private async render(invoice: Invoice) {
    const { locale, timezone } = await this.invoices.documentSettings(invoice.businessId);
    const content = await renderInvoicePdf(toInvoiceSnapshot(invoice), asDocumentLocale(locale), timezone);
    return { filename: `${asDocumentLocale(locale) === "fr" ? "facture" : "invoice"}-${invoice.number}.pdf`, content };
  }
}
