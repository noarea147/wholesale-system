import { Router } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { InventoryController } from "./inventory.controller.js";

/**
 * Mounted at /businesses/:businessId. STAFF routes additionally check, in the service,
 * that the staff member is assigned to the location involved.
 */
export function inventoryRoutes(controller: InventoryController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate);

  const staff = requireBusinessRole("STAFF");
  const manager = requireBusinessRole("MANAGER");

  router.get("/locations/:locationId/stock", staff, controller.stockAtLocation);
  router.post("/locations/:locationId/stock/receipts", staff, controller.receive);
  router.post("/locations/:locationId/stock/adjustments", manager, controller.adjust);
  router.get("/inventory/variants/:variantId", staff, controller.stockForVariant);
  router.get("/stock-movements", staff, controller.movements);

  router.get("/transfers", staff, controller.listTransfers);
  router.post("/transfers", manager, controller.createTransfer);
  router.get("/transfers/:transferId", staff, controller.getTransfer);
  router.post("/transfers/:transferId/receive", staff, controller.receiveTransfer);
  router.post("/transfers/:transferId/cancel", manager, controller.cancelTransfer);

  return router;
}
