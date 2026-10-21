import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { PriceListController } from "./price-list.controller.js";

/** Mounted at /businesses/:businessId/price-lists. Negotiated prices are manager-only, including reads. */
export function priceListRoutes(controller: PriceListController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));

  router.get("/", controller.list);
  router.post("/", controller.create);
  router.get("/:priceListId", controller.get);
  router.patch("/:priceListId", controller.update);
  router.put("/:priceListId/variants/:variantId", controller.setTiers);

  return router;
}
