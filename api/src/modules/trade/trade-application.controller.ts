import type { Request, Response } from "express";
import { getAuth, getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { TradeApplicationService } from "./trade-application.service.js";
import { applySchema, approveSchema, businessParamsSchema, listQuerySchema, myParamsSchema, rejectSchema, shopParamsSchema } from "./trade-application.schemas.js";

export class TradeApplicationController {
  constructor(private readonly applications: TradeApplicationService) {}

  apply = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    const input = parse(applySchema, req.body);
    res.status(201).json({ data: await this.applications.apply(getAuth(req).userId, shopSlug, input) });
  };

  listMine = async (req: Request, res: Response) => {
    res.json({ data: await this.applications.listMine(getAuth(req).userId) });
  };

  withdraw = async (req: Request, res: Response) => {
    const { applicationId } = parse(myParamsSchema, req.params);
    await this.applications.withdraw(getAuth(req).userId, applicationId);
    res.status(204).end();
  };

  list = async (req: Request, res: Response) => {
    const page = await this.applications.list(getMembership(req), parse(listQuerySchema, req.query));
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  approve = async (req: Request, res: Response) => {
    const { applicationId } = parse(businessParamsSchema, req.params);
    const { priceListId, note } = parse(approveSchema, req.body);
    res.json({ data: await this.applications.approve(getMembership(req), applicationId, priceListId, note ?? null) });
  };

  reject = async (req: Request, res: Response) => {
    const { applicationId } = parse(businessParamsSchema, req.params);
    const { reason } = parse(rejectSchema, req.body);
    res.json({ data: await this.applications.reject(getMembership(req), applicationId, reason) });
  };
}
