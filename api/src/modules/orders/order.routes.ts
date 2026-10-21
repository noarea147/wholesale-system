import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { BusinessOrdersController, CheckoutController, MyOrdersController } from "./order.controller.js";

/** Mounted at /shops: public checkout and guest order links. */
export function checkoutRoutes(
  controller: CheckoutController,
  guards: { optionalAuthenticate: RequestHandler; checkoutLimit: RequestHandler },
): Router {
  const router = Router();
  const { optionalAuthenticate, checkoutLimit } = guards;

  router.post("/:shopSlug/checkout/quote", optionalAuthenticate, controller.quote);
  router.post("/:shopSlug/checkout", checkoutLimit, optionalAuthenticate, controller.place);
  router.get("/:shopSlug/orders/:orderId", checkoutLimit, controller.guestOrder);
  router.post("/:shopSlug/orders/:orderId/cancel", checkoutLimit, controller.guestCancel);

  return router;
}

/** Mounted at /me/orders. */
export function myOrderRoutes(controller: MyOrdersController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);

  router.get("/", controller.list);
  router.get("/:orderId", controller.get);
  router.post("/:orderId/cancel", controller.cancel);

  return router;
}

/** Mounted at /businesses/:businessId/orders. Staff are limited to their locations by the service. */
export function businessOrderRoutes(controller: BusinessOrdersController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("STAFF"));

  router.get("/", controller.list);
  router.get("/:orderId", controller.get);
  router.post("/:orderId/confirm", controller.confirm);
  router.post("/:orderId/ready", controller.markReady);
  router.post("/:orderId/dispatch", controller.dispatch);
  router.post("/:orderId/complete", controller.complete);
  router.post("/:orderId/cancel", controller.cancel);
  router.post("/:orderId/reject", controller.reject);
  router.post("/:orderId/reassign", requireBusinessRole("MANAGER"), controller.reassign);
  router.post("/:orderId/amend", controller.amend);

  return router;
}
