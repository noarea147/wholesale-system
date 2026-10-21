import type { Request, Response } from "express";
import { parse } from "../../http/validate.js";
import type { StorefrontService } from "./storefront.service.js";
import { toCheckoutSettings } from "../businesses/business.dto.js";
import { listQuerySchema, productParamsSchema, shopParamsSchema, shopsQuerySchema, vehiclesQuerySchema } from "./storefront.schemas.js";

export class StorefrontController {
  constructor(private readonly storefront: StorefrontService) {}

  /** Public directory of active shops. */
  shops = async (req: Request, res: Response) => {
    const page = await this.storefront.listShops(parse(shopsQuerySchema, req.query));
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor } });
  };

  shop = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    const shop = await this.storefront.getShop(shopSlug);
    res.json({ data: { name: shop.name, slug: shop.slug, currency: shop.currency, checkout: toCheckoutSettings(shop) } });
  };

  vehicles = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    const data = await this.storefront.vehicles(shopSlug, parse(vehiclesQuerySchema, req.query));
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({ data });
  };

  pickupLocations = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    res.json({ data: await this.storefront.pickupLocations(shopSlug) });
  };

  categories = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    res.json({ data: await this.storefront.categories(shopSlug) });
  };

  products = async (req: Request, res: Response) => {
    const { shopSlug } = parse(shopParamsSchema, req.params);
    const query = parse(listQuerySchema, req.query);
    const page = await this.storefront.products(shopSlug, query, req.auth?.userId ?? null);
    this.noSharedCache(req, res);
    res.json({ data: page.items, meta: { nextCursor: page.nextCursor, pricing: page.pricing } });
  };

  product = async (req: Request, res: Response) => {
    const { shopSlug, productSlug } = parse(productParamsSchema, req.params);
    const { product, pricing } = await this.storefront.product(shopSlug, productSlug, req.auth?.userId ?? null);
    this.noSharedCache(req, res);
    res.json({ data: product, meta: { pricing } });
  };

  /** Prices depend on who is asking: a CDN must never serve one customer's prices to another. */
  private noSharedCache(req: Request, res: Response) {
    res.setHeader("Cache-Control", req.auth ? "private, no-store" : "public, max-age=60");
    res.setHeader("Vary", "Authorization");
  }
}
