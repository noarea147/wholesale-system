import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { InvoiceController } from "./invoice.controller.js";

/** Mounted at /businesses/:businessId/invoices. Financial documents: managers and owners. */
export function businessInvoiceRoutes(controller: InvoiceController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));
  router.get("/", controller.list);
  router.get("/:invoiceId", controller.get);
  router.get("/:invoiceId/pdf", controller.pdf);
  return router;
}

/** Customer and guest downloads. */
export function customerInvoiceRoutes(
  controller: InvoiceController,
  guards: { authenticate: RequestHandler; checkoutLimit: RequestHandler },
): Router {
  const router = Router();
  router.get("/me/orders/:orderId/invoice.pdf", guards.authenticate, controller.myPdf);
  router.get("/shops/:shopSlug/orders/:orderId/invoice.pdf", guards.checkoutLimit, controller.guestPdf);
  return router;
}
