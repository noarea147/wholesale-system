import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { ReturnController } from "./return.controller.js";

/**
 * Mounted at /businesses/:businessId — refunds are money decisions: managers. The guards sit on
 * each route, not router.use(): this router shares its mount with others, and a router-wide guard
 * would also run for requests that pass through it to routers mounted after it.
 */
export function businessReturnRoutes(controller: ReturnController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  const manager = [authenticate, requireBusinessRole("MANAGER")];
  router.post("/orders/:orderId/returns", ...manager, controller.create);
  router.get("/credit-notes", ...manager, controller.list);
  router.get("/credit-notes/:creditNoteId/pdf", ...manager, controller.pdf);
  return router;
}

/** Mounted at / — the customer's own copy, signed in or with the order link. */
export function customerReturnRoutes(
  controller: ReturnController,
  guards: { authenticate: RequestHandler; checkoutLimit: RequestHandler },
): Router {
  const router = Router();
  router.get("/me/orders/:orderId/credit-notes/:creditNoteId/pdf", guards.authenticate, controller.myPdf);
  router.get("/shops/:shopSlug/orders/:orderId/credit-notes/:creditNoteId/pdf", guards.checkoutLimit, controller.guestPdf);
  return router;
}
