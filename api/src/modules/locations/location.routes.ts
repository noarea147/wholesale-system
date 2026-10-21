import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { LocationController } from "./location.controller.js";

/** Mounted at /businesses/:businessId/locations */
export function locationRoutes(controller: LocationController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/", requireBusinessRole("STAFF"), controller.list); // staff: only assigned locations
  router.post("/", requireBusinessRole("MANAGER"), controller.create);
  router.get("/:locationId", requireBusinessRole("STAFF"), controller.get);
  router.patch("/:locationId", requireBusinessRole("MANAGER"), controller.update);
  router.get("/:locationId/members", requireBusinessRole("MANAGER"), controller.listMembers);
  router.put("/:locationId/members", requireBusinessRole("MANAGER"), controller.setMembers);

  return router;
}
