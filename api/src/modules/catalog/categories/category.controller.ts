import type { Request, Response } from "express";
import { getMembership } from "../../../http/request-context.js";
import { parse } from "../../../http/validate.js";
import type { CategoryService } from "./category.service.js";
import { categoryParamsSchema, createCategorySchema, updateCategorySchema } from "./category.schemas.js";

export class CategoryController {
  constructor(private readonly categories: CategoryService) {}

  list = async (req: Request, res: Response) => {
    res.json({ data: await this.categories.list(getMembership(req).businessId) });
  };

  create = async (req: Request, res: Response) => {
    const input = parse(createCategorySchema, req.body);
    res.status(201).json({ data: await this.categories.create(getMembership(req).businessId, input) });
  };

  update = async (req: Request, res: Response) => {
    const { categoryId } = parse(categoryParamsSchema, req.params);
    const input = parse(updateCategorySchema, req.body);
    res.json({ data: await this.categories.update(getMembership(req).businessId, categoryId, input) });
  };

  delete = async (req: Request, res: Response) => {
    const { categoryId } = parse(categoryParamsSchema, req.params);
    await this.categories.delete(getMembership(req).businessId, categoryId);
    res.status(204).end();
  };
}
