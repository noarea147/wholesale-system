import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { CustomerController } from "./customer.controller.js";

/** Mounted at /businesses/:businessId/customers */
export function customerRoutes(controller: CustomerController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/", requireBusinessRole("STAFF"), controller.list);
  router.post("/", requireBusinessRole("MANAGER"), controller.add);
  router.patch("/:customerId", requireBusinessRole("MANAGER"), controller.update);
  router.delete("/:customerId", requireBusinessRole("MANAGER"), controller.remove);

  return router;
}
