import { Router, type RequestHandler } from "express";
import type { StorefrontController } from "./storefront.controller.js";

/** Public shop, mounted at /shops. Signed-in viewers may get personalised (wholesale) prices. */
export function storefrontRoutes(controller: StorefrontController, optionalAuthenticate: RequestHandler): Router {
  const router = Router();

  router.get("/", controller.shops);
  router.get("/:shopSlug", controller.shop);
  router.get("/:shopSlug/categories", controller.categories);
  router.get("/:shopSlug/pickup-locations", controller.pickupLocations);
  router.get("/:shopSlug/vehicles", controller.vehicles);
  router.get("/:shopSlug/products", optionalAuthenticate, controller.products);
  router.get("/:shopSlug/products/:productSlug", optionalAuthenticate, controller.product);

  return router;
}
