import express, { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { FitmentController } from "./fitment.controller.js";

/** Mounted at /businesses/:businessId/fitments. */
export function fitmentRoutes(controller: FitmentController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/export.csv", requireBusinessRole("STAFF"), controller.export);
  router.post("/import", requireBusinessRole("MANAGER"), express.text({ type: ["text/csv", "text/plain"], limit: "4mb" }), controller.import);
  return router;
}
