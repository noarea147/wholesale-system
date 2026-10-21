import { Router } from "express";
import type { TenantGuards } from "../../../http/tenant-guards.js";
import type { CategoryController } from "./category.controller.js";

/** Mounted at /businesses/:businessId/categories */
export function categoryRoutes(controller: CategoryController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/", requireBusinessRole("STAFF"), controller.list);
  router.post("/", requireBusinessRole("MANAGER"), controller.create);
  router.patch("/:categoryId", requireBusinessRole("MANAGER"), controller.update);
  router.delete("/:categoryId", requireBusinessRole("MANAGER"), controller.delete);

  return router;
}
