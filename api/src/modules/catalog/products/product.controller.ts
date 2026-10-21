import type { Request, Response } from "express";
import { getMembership } from "../../../http/request-context.js";
import { parse } from "../../../http/validate.js";
import type { ProductService } from "./product.service.js";
import {
  createProductSchema,
  createVariantSchema,
  listProductsQuerySchema,
  productParamsSchema,
  replaceImagesSchema,
  updateProductSchema,
  updateVariantSchema,
  variantParamsSchema,
} from "./product.schemas.js";

export class ProductController {
  constructor(private readonly products: ProductService) {}

  list = async (req: Request, res: Response) => {
    const query = parse(listProductsQuerySchema, req.query);
    const page = await this.products.list(getMembership(req), query);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  get = async (req: Request, res: Response) => {
    const { productId } = parse(productParamsSchema, req.params);
    res.json({ data: await this.products.get(getMembership(req), productId) });
  };

  create = async (req: Request, res: Response) => {
    const input = parse(createProductSchema, req.body);
    res.status(201).json({ data: await this.products.create(getMembership(req), input) });
  };

  update = async (req: Request, res: Response) => {
    const { productId } = parse(productParamsSchema, req.params);
    const input = parse(updateProductSchema, req.body);
    res.json({ data: await this.products.update(getMembership(req), productId, input) });
  };

  delete = async (req: Request, res: Response) => {
    const { productId } = parse(productParamsSchema, req.params);
    await this.products.delete(getMembership(req), productId);
    res.status(204).end();
  };

  replaceImages = async (req: Request, res: Response) => {
    const { productId } = parse(productParamsSchema, req.params);
    const { images } = parse(replaceImagesSchema, req.body);
    res.json({ data: await this.products.replaceImages(getMembership(req), productId, images) });
  };

  addVariant = async (req: Request, res: Response) => {
    const { productId } = parse(productParamsSchema, req.params);
    const input = parse(createVariantSchema, req.body);
    res.status(201).json({ data: await this.products.addVariant(getMembership(req), productId, input) });
  };

  updateVariant = async (req: Request, res: Response) => {
    const { productId, variantId } = parse(variantParamsSchema, req.params);
    const input = parse(updateVariantSchema, req.body);
    res.json({ data: await this.products.updateVariant(getMembership(req), productId, variantId, input) });
  };
}
