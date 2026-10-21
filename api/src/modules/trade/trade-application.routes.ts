import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { TradeApplicationController } from "./trade-application.controller.js";

/** Mounted at /shops: apply for a trade account (signed in, verified email). */
export function applyRoutes(
  controller: TradeApplicationController,
  guards: { authenticate: RequestHandler; requireVerifiedEmail: RequestHandler; sensitiveLimit: RequestHandler },
): Router {
  const router = Router();
  router.post(
    "/:shopSlug/trade-applications",
    guards.sensitiveLimit,
    guards.authenticate,
    guards.requireVerifiedEmail,
    controller.apply,
  );
  return router;
}

/** Mounted at /me/trade-applications. */
export function myApplicationRoutes(controller: TradeApplicationController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);
  router.get("/", controller.listMine);
  router.post("/:applicationId/withdraw", controller.withdraw);
  return router;
}

/** Mounted at /businesses/:businessId/trade-applications. Managers decide. */
export function businessApplicationRoutes(controller: TradeApplicationController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));
  router.get("/", controller.list);
  router.post("/:applicationId/approve", controller.approve);
  router.post("/:applicationId/reject", controller.reject);
  return router;
}
