import type { Request, Response } from "express";
import { getMembership } from "../../http/request-context.js";
import { parse } from "../../http/validate.js";
import type { PriceListService } from "./price-list.service.js";
import {
  createPriceListSchema,
  priceListParamsSchema,
  setTiersSchema,
  tierParamsSchema,
  updatePriceListSchema,
} from "./price-list.schemas.js";

export class PriceListController {
  constructor(private readonly priceLists: PriceListService) {}

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.priceLists.list(getMembership(req).businessId) });
  };

  create = async (req: Request, res: Response) => {
    const { name, minOrderAmount } = parse(createPriceListSchema, req.body);
    res.status(201).json({ data: await this.priceLists.create(getMembership(req).businessId, name, minOrderAmount ?? null) });
  };

  get = async (req: Request, res: Response) => {
    const { priceListId } = parse(priceListParamsSchema, req.params);
    res.json({ data: await this.priceLists.get(getMembership(req), priceListId) });
  };

  update = async (req: Request, res: Response) => {
    const { priceListId } = parse(priceListParamsSchema, req.params);
    const input = parse(updatePriceListSchema, req.body);
    res.json({ data: await this.priceLists.update(getMembership(req), priceListId, input) });
  };

  setTiers = async (req: Request, res: Response) => {
    const { priceListId, variantId } = parse(tierParamsSchema, req.params);
    const { tiers } = parse(setTiersSchema, req.body);
    res.json({ data: await this.priceLists.setTiers(getMembership(req), priceListId, variantId, tiers) });
  };
}
