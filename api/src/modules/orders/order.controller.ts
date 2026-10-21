import type { Request, Response } from "express";
import { z } from "zod";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import { pageQuerySchema } from "../../lib/pagination.js";
import type { CheckoutService } from "./checkout.service.js";
import type { DispatchService } from "../dispatch/dispatch.service.js";
import type { OrderService } from "./order.service.js";
import type { OrderAmendmentService } from "./order-amendment.service.js";
import type { OrderAction } from "./order-state.js";
import {
  amendSchema,
  checkoutSchema,
  customerCancelSchema,
  idempotencyKeySchema,
  listOrdersQuerySchema,
  myOrderParamsSchema,
  orderParamsSchema,
  orderTokenSchema,
  quoteSchema,
  reassignSchema,
  rejectSchema,
  shopOrderParamsSchema,
  staffActionSchema,
  staffCancelSchema,
} from "./order.schemas.js";

const shopParamsSchema = z.object({ shopSlug: z.string().min(1).max(80) });

/** Public checkout + guest order links, under /shops/:shopSlug. */
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly orders: OrderService,
  ) {}

  quote = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    const input = parse(quoteSchema, req.body);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ data: await this.checkout.quote(shopSlug, input, req.auth?.userId ?? null) });
  };

  place = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    const idempotencyKey = parse(idempotencyKeySchema, req.get("idempotency-key"));
    const input = parse(checkoutSchema, req.body);
    const result = await this.checkout.place(shopSlug, input, idempotencyKey, req.auth?.userId ?? null, req.locale);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(result.created ? 201 : 200).json({ data: { order: result.order, accessToken: result.accessToken } });
  };

  guestOrder = async (req: Request, res: Response) => {
    const { shopSlug, orderId } = parse(shopOrderParamsSchema, req.params);
    const token = parse(orderTokenSchema, req.get("x-order-token"));
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ data: await this.orders.getAsGuest(shopSlug, orderId, token) });
  };

  guestCancel = async (req: Request, res: Response) => {
    const { shopSlug, orderId } = parse(shopOrderParamsSchema, req.params);
    const token = parse(orderTokenSchema, req.get("x-order-token"));
    const { reason } = parse(customerCancelSchema, req.body ?? {});
    res.json({ data: await this.orders.cancelAsGuest(shopSlug, orderId, token, reason ?? null) });
  };
}

/** The signed-in customer's own orders, under /me/orders. */
export class MyOrdersController {
  constructor(private readonly orders: OrderService) {}

  list = async (req: Request, res: Response) => {
    const page = await this.orders.listMine(getAuth(req).userId, parse(pageQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  get = async (req: Request, res: Response) => {
    const { orderId } = parse(myOrderParamsSchema, req.params);
    res.json({ data: await this.orders.getMine(getAuth(req).userId, orderId) });
  };

  cancel = async (req: Request, res: Response) => {
    const { orderId } = parse(myOrderParamsSchema, req.params);
    const { reason } = parse(customerCancelSchema, req.body ?? {});
    res.json({ data: await this.orders.cancelMine(getAuth(req).userId, orderId, reason ?? null) });
  };
}

/** The business's order desk, under /businesses/:businessId/orders. */
export class BusinessOrdersController {
  constructor(
    private readonly orders: OrderService,
    private readonly dispatcher: DispatchService,
    private readonly amendments: OrderAmendmentService,
  ) {}

  list = async (req: Request, res: Response) => {
    const query = parse(listOrdersQuerySchema, req.query);
    const page = await this.orders.listForBusiness(getMembership(req), query);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  get = async (req: Request, res: Response) => {
    const { orderId } = parse(orderParamsSchema, req.params);
    res.json({ data: await this.orders.getForBusiness(getMembership(req), orderId) });
  };

  confirm = this.action("CONFIRM");
  markReady = this.action("MARK_READY");
  dispatch = this.action("DISPATCH");
  complete = this.action("COMPLETE");

  /** Staff must say why they cancel: the customer sees the reason. */
  cancel = async (req: Request, res: Response) => {
    const { orderId } = parse(orderParamsSchema, req.params);
    const { reason } = parse(staffCancelSchema, req.body);
    res.json({ data: await this.orders.actAsStaff(getMembership(req), orderId, "CANCEL", reason) });
  };

  /** A location passes a delivery order on; dispatch offers it to the next nearest one. */
  reject = async (req: Request, res: Response) => {
    const { orderId } = parse(orderParamsSchema, req.params);
    const { reason } = parse(rejectSchema, req.body);
    const tenant = getMembership(req);
    await this.dispatcher.reject(tenant, orderId, reason);
    res.status(204).end(); // the order may now belong to a location this staff member cannot see
  };

  /** Changes quantities of an open order (e.g. an item refused at the door). */
  amend = async (req: Request, res: Response) => {
    const { orderId } = parse(orderParamsSchema, req.params);
    const input = parse(amendSchema, req.body);
    await this.amendments.amend(getMembership(req), orderId, input);
    res.json({ data: await this.orders.getForBusiness(getMembership(req), orderId) });
  };

  reassign = async (req: Request, res: Response) => {
    const { orderId } = parse(orderParamsSchema, req.params);
    const { locationId } = parse(reassignSchema, req.body);
    await this.dispatcher.reassign(getMembership(req), orderId, locationId);
    res.json({ data: await this.orders.getForBusiness(getMembership(req), orderId) });
  };

  private action(action: Exclude<OrderAction, "CANCEL">) {
    return async (req: Request, res: Response) => {
      const { orderId } = parse(orderParamsSchema, req.params);
      const { note } = parse(staffActionSchema, req.body ?? {});
      res.json({ data: await this.orders.actAsStaff(getMembership(req), orderId, action, note ?? null) });
    };
  }
}
