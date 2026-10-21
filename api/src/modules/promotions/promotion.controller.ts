import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { PromotionService } from "./promotion.service.js";
import { createPromotionSchema, promotionParamsSchema, updatePromotionSchema } from "./promotion.schemas.js";

export class PromotionController {
  constructor(private readonly promotions: PromotionService) {}

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.promotions.list(getMembership(req)) });
  };

  create = async (req: Request, res: Response) => {
    const input = parse(createPromotionSchema, req.body);
    res.status(201).json({ data: await this.promotions.create(getMembership(req), input) });
  };

  update = async (req: Request, res: Response) => {
    const { promotionId } = parse(promotionParamsSchema, req.params);
    const input = parse(updatePromotionSchema, req.body);
    res.json({ data: await this.promotions.update(getMembership(req), promotionId, input) });
  };
}
