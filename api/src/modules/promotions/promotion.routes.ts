import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { PromotionController } from "./promotion.controller.js";

/** Mounted at /businesses/:businessId/promotions. Managers only. */
export function promotionRoutes(controller: PromotionController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));
  router.get("/", controller.list);
  router.post("/", controller.create);
  router.patch("/:promotionId", controller.update);
  return router;
}
