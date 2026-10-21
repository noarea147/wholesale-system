import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import { pageQuerySchema } from "../../lib/pagination.js";
import { sendPdf } from "../invoices/invoice.controller.js";
import { guestTokenSchema } from "../invoices/invoice.schemas.js";
import type { OrderService } from "../orders/order.service.js";
import type { ReturnService } from "./return.service.js";
import { creditNoteParamsSchema, guestCreditNoteParamsSchema, myCreditNoteParamsSchema, returnParamsSchema, returnSchema } from "./return.schemas.js";

export class ReturnController {
  constructor(
    private readonly returns: ReturnService,
    private readonly orders: OrderService,
  ) {}

  create = async (req: Request, res: Response) => {
    const { orderId } = parse(returnParamsSchema, req.params);
    const input = parse(returnSchema, req.body);
    res.status(201).json({ data: await this.returns.create(getMembership(req), orderId, input) });
  };

  list = async (req: Request, res: Response) => {
    const page = await this.returns.list(getMembership(req).businessId, parse(pageQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  pdf = async (req: Request, res: Response) => {
    const { creditNoteId } = parse(creditNoteParamsSchema, req.params);
    sendPdf(res, await this.returns.pdf(getMembership(req).businessId, creditNoteId));
  };

  myPdf = async (req: Request, res: Response) => {
    const { orderId, creditNoteId } = parse(myCreditNoteParamsSchema, req.params);
    const ref = await this.orders.customerOrderRef(getAuth(req).userId, orderId);
    sendPdf(res, await this.returns.pdfForOrder(ref.businessId, ref.orderId, creditNoteId));
  };

  /** Guests open it from their order link: the token may come as a query parameter. */
  guestPdf = async (req: Request, res: Response) => {
    const { shopSlug, orderId, creditNoteId } = parse(guestCreditNoteParamsSchema, req.params);
    const token = parse(guestTokenSchema, req.get("x-order-token") ?? req.query.token);
    const ref = await this.orders.guestOrderRef(shopSlug, orderId, token);
    sendPdf(res, await this.returns.pdfForOrder(ref.businessId, ref.orderId, creditNoteId));
  };
}
