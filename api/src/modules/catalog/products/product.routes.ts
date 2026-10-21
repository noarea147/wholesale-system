import { Router } from "express";
import type { TenantGuards } from "../../../http/tenant-guards.js";
import type { ProductController } from "./product.controller.js";

/** Mounted at /businesses/:businessId/products */
export function productRoutes(controller: ProductController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  router.get("/", requireBusinessRole("STAFF"), controller.list);
  router.post("/", requireBusinessRole("MANAGER"), controller.create);
  router.get("/:productId", requireBusinessRole("STAFF"), controller.get);
  router.patch("/:productId", requireBusinessRole("MANAGER"), controller.update);
  router.delete("/:productId", requireBusinessRole("MANAGER"), controller.delete);
  router.put("/:productId/images", requireBusinessRole("MANAGER"), controller.replaceImages);

  router.post("/:productId/variants", requireBusinessRole("MANAGER"), controller.addVariant);
  router.patch("/:productId/variants/:variantId", requireBusinessRole("MANAGER"), controller.updateVariant);

  return router;
}
