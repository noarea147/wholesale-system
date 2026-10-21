import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { ReportController } from "./report.controller.js";

/** Mounted at /businesses/:businessId/reports. Sales figures: managers; low stock: staff (their locations). */
export function reportRoutes(controller: ReportController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.get("/sales", authenticate, requireBusinessRole("MANAGER"), controller.sales);
  router.get("/low-stock", authenticate, requireBusinessRole("STAFF"), controller.lowStock);
  return router;
}
