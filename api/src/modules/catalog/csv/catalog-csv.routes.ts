import express, { Router } from "express";
import type { TenantGuards } from "../../../http/tenant-guards.js";
import type { CatalogCsvController } from "./catalog-csv.controller.js";

/** Mounted at /businesses/:businessId/catalog. */
export function catalogCsvRoutes(controller: CatalogCsvController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/export.csv", requireBusinessRole("STAFF"), controller.export);
  router.post(
    "/import",
    requireBusinessRole("MANAGER"),
    express.text({ type: ["text/csv", "text/plain"], limit: "2mb" }),
    controller.import,
  );
  return router;
}
