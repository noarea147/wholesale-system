import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import { pageQuerySchema } from "../../lib/pagination.js";
import type { OrderService } from "../orders/order.service.js";
import type { InvoiceService } from "./invoice.service.js";
import { guestInvoiceParamsSchema, guestTokenSchema, invoiceParamsSchema, myInvoiceParamsSchema } from "./invoice.schemas.js";

export class InvoiceController {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly orders: OrderService,
  ) {}

  list = async (req: Request, res: Response) => {
    const page = await this.invoices.list(getMembership(req).businessId, parse(pageQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  get = async (req: Request, res: Response) => {
    const { invoiceId } = parse(invoiceParamsSchema, req.params);
    res.json({ data: await this.invoices.get(getMembership(req).businessId, invoiceId) });
  };

  pdf = async (req: Request, res: Response) => {
    const { invoiceId } = parse(invoiceParamsSchema, req.params);
    sendPdf(res, await this.invoices.pdf(getMembership(req).businessId, invoiceId));
  };

  myPdf = async (req: Request, res: Response) => {
    const { orderId } = parse(myInvoiceParamsSchema, req.params);
    const ref = await this.orders.customerOrderRef(getAuth(req).userId, orderId);
    sendPdf(res, await this.invoices.pdfForOrder(ref.businessId, ref.orderId));
  };

  /** Guests open the PDF from their order link, so the token may come as a query parameter. */
  guestPdf = async (req: Request, res: Response) => {
    const { shopSlug, orderId } = parse(guestInvoiceParamsSchema, req.params);
    const token = parse(guestTokenSchema, req.get("x-order-token") ?? req.query.token);
    const ref = await this.orders.guestOrderRef(shopSlug, orderId, token);
    sendPdf(res, await this.invoices.pdfForOrder(ref.businessId, ref.orderId));
  };
}

export function sendPdf(res: Response, file: { filename: string; content: Buffer }): void {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(file.content);
}
