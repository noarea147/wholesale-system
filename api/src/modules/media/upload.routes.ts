import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { UploadController } from "./upload.controller.js";

/** Mounted at /businesses/:businessId/uploads. Whoever edits the catalog may upload. */
export function uploadRoutes(controller: UploadController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));
  router.post("/", controller.request);
  router.post("/:uploadId/complete", controller.complete);
  return router;
}
