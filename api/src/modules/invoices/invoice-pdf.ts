import PDFDocument from "pdfkit";
import type { DocumentLocale } from "../../lib/locale.js";
import { formatMoneyIn } from "../../lib/money.js";
import { DOCUMENT_LABELS } from "./document-labels.js";
import { documentFonts } from "./document-fonts.js";
import type { InvoiceParty, InvoiceSnapshot } from "./invoice.service.js";

export function percentText(bps: number, locale: DocumentLocale): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(bps / 10_000);
}

export function documentDate(iso: string, locale: DocumentLocale, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "short", timeZone }).format(new Date(iso));
}

/** A tax document (invoice or credit note), ready to lay out. Amounts are never recomputed here. */
interface DocumentSpec {
  title: string;
  references: string[];
  currency: string;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  lines: { sku: string; description: string; quantity: number; unitPriceInclVat: number; discount: number; vatRateBps: number; totalInclVat: number }[];
  vatSummary: { vatRateBps: number; totalExclVat: number; vat: number }[];
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
  note?: string;
  footer: string;
}

/** Renders a stored invoice in the business's language (the stored invoice is the legal record). */
export function renderInvoicePdf(invoice: InvoiceSnapshot, locale: DocumentLocale, timeZone: string): Promise<Buffer> {
  const L = DOCUMENT_LABELS[locale];
  return renderDocument(
    {
      title: L.invoice,
      references: [L.number(invoice.number), L.date(documentDate(invoice.issuedAt, locale, timeZone)), L.order(invoice.orderNumber)],
      currency: invoice.currency,
      seller: invoice.seller,
      buyer: invoice.buyer,
      lines: invoice.breakdown.lines,
      vatSummary: invoice.breakdown.vatSummary,
      totalExclVat: invoice.breakdown.totalExclVat,
      totalVat: invoice.breakdown.totalVat,
      totalInclVat: invoice.breakdown.totalInclVat,
      footer: L.payment[invoice.paymentMethod] ?? L.paid,
    },
    locale,
  );
}

export interface CreditNoteDocument {
  number: string;
  issuedAt: string;
  invoiceNumber: string;
  orderNumber: number;
  currency: string;
  reason: string;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  lines: DocumentSpec["lines"];
  vatSummary: DocumentSpec["vatSummary"];
  totalExclVat: number;
  totalVat: number;
  totalInclVat: number;
}

/** A credit note: the same layout, amounts refunded, referring to the invoice it offsets. */
export function renderCreditNotePdf(note: CreditNoteDocument, locale: DocumentLocale, timeZone: string): Promise<Buffer> {
  const L = DOCUMENT_LABELS[locale];
  return renderDocument(
    {
      title: L.creditNote,
      references: [L.number(note.number), L.date(documentDate(note.issuedAt, locale, timeZone)), L.forInvoice(note.invoiceNumber), L.order(note.orderNumber)],
      currency: note.currency,
      seller: note.seller,
      buyer: note.buyer,
      lines: note.lines,
      vatSummary: note.vatSummary,
      totalExclVat: note.totalExclVat,
      totalVat: note.totalVat,
      totalInclVat: note.totalInclVat,
      note: note.reason,
      footer: L.refunded,
    },
    locale,
  );
}

const REGULAR = "Regular";
const BOLD = "Bold";

function renderDocument(spec: DocumentSpec, locale: DocumentLocale): Promise<Buffer> {
  const L = DOCUMENT_LABELS[locale];
  const percent = (bps: number) => percentText(bps, locale);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `${spec.title} ${spec.references[0] ?? ""}` } });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const { regular, bold } = documentFonts();
    doc.registerFont(REGULAR, regular).registerFont(BOLD, bold).font(REGULAR);

    const m = (amount: number) => formatMoneyIn(locale, amount, spec.currency);

    // Header
    party(doc, spec.seller, 50, 50, true, L.taxId);
    doc.fontSize(20).font(BOLD).text(spec.title, 350, 50, { width: 195, align: "right" });
    doc.fontSize(10).font(REGULAR);
    spec.references.forEach((reference, i) => doc.text(reference, 350, i === 0 ? 78 : undefined, { width: 195, align: "right" }));

    doc.font(BOLD).text(L.billTo, 50, 160);
    party(doc, spec.buyer, 50, 175, false, L.taxId);

    // Lines
    const columns = [
      { label: L.description, x: 50, width: 190, align: "left" as const },
      { label: L.quantity, x: 240, width: 35, align: "right" as const },
      { label: L.unitInclVat, x: 280, width: 75, align: "right" as const },
      { label: L.discount, x: 360, width: 55, align: "right" as const },
      { label: L.vat, x: 420, width: 35, align: "right" as const },
      { label: L.totalInclVat, x: 460, width: 85, align: "right" as const },
    ];
    let y = 260;
    doc.font(BOLD).fontSize(9);
    for (const column of columns) doc.text(column.label, column.x, y, { width: column.width, align: column.align });
    y += 16;
    doc.moveTo(50, y - 4).lineTo(545, y - 4).stroke();
    doc.font(REGULAR);

    for (const line of spec.lines) {
      // The delivery line is stored by reference, so it reads in the document's language.
      const description = line.sku === "DELIVERY" ? L.delivery : `${line.description}\n${line.sku}`;
      const cells = [description, String(line.quantity), m(line.unitPriceInclVat), line.discount ? `-${m(line.discount)}` : "", percent(line.vatRateBps), m(line.totalInclVat)];
      const height = Math.max(doc.heightOfString(cells[0]!, { width: columns[0]!.width }), 12);
      if (y + height > 720) {
        doc.addPage();
        y = 50;
      }
      columns.forEach((column, i) => doc.text(cells[i]!, column.x, y, { width: column.width, align: column.align }));
      y += height + 6;
    }

    // VAT summary and totals
    y += 10;
    doc.moveTo(300, y).lineTo(545, y).stroke();
    y += 8;
    const row = (label: string, value: string, bold = false) => {
      doc.font(bold ? BOLD : REGULAR).text(label, 300, y, { width: 150 }).text(value, 450, y, { width: 95, align: "right" });
      y += 15;
    };
    for (const bucket of spec.vatSummary) {
      row(L.base(percent(bucket.vatRateBps)), m(bucket.totalExclVat));
      row(L.vatAt(percent(bucket.vatRateBps)), m(bucket.vat));
    }
    row(L.totalExclVatSummary, m(spec.totalExclVat));
    row(L.totalVatSummary, m(spec.totalVat));
    row(L.totalInclVatSummary, m(spec.totalInclVat), true);

    if (spec.note) doc.font(REGULAR).fontSize(9).text(spec.note, 50, y + 10, { width: 245 });
    doc.font(REGULAR).fontSize(9).text(spec.footer, 50, Math.max(y + 20, 740), { width: 495, align: "center" });
    doc.end();
  });
}

function party(doc: PDFKit.PDFDocument, who: InvoiceParty, x: number, y: number, isSeller: boolean, taxIdLabel: string): void {
  doc.fontSize(isSeller ? 14 : 10).font(BOLD).text(who.legalName || who.name, x, y, { width: 280 });
  doc.fontSize(10).font(REGULAR);
  if (who.legalName && who.legalName !== who.name) doc.text(who.name, { width: 280 });
  if (who.address) doc.text(who.address, { width: 280 });
  if (who.taxId) doc.text(`${taxIdLabel}: ${who.taxId}`, { width: 280 });
  if (who.phone) doc.text(who.phone, { width: 280 });
  if (who.email) doc.text(who.email, { width: 280 });
}
