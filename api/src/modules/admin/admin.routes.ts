import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { AdminController } from "./admin.controller.js";

/** Mounted at /admin. Platform admins only. */
export function adminRoutes(controller: AdminController, guards: { authenticate: RequestHandler; requireAdmin: RequestHandler }): Router {
  const router = Router();
  router.use(guards.authenticate, guards.requireAdmin);

  router.get("/stats", controller.stats);
  router.get("/businesses", controller.businesses);
  router.get("/businesses/:id", controller.business);
  router.patch("/businesses/:id/status", controller.setBusinessStatus);
  router.get("/users", controller.users);
  router.get("/users/:id", controller.user);
  router.patch("/users/:id/status", controller.setUserStatus);
  router.patch("/users/:id/platform-role", controller.setPlatformRole);
  router.post("/users/:id/sign-out", controller.signOutUser);
  router.post("/users/:id/verify-email", controller.verifyUserEmail);
  router.post("/users/:id/password-reset", controller.sendPasswordReset);
  router.get("/orders", controller.orders);
  router.get("/orders/:id", controller.order);
  router.get("/emails", controller.emails);
  router.post("/emails/:id/retry", controller.retryEmail);
  router.get("/audit-log", controller.auditLog);

  return router;
}

/** Mounted at /businesses/:businessId/audit-log. Owners only. */
export function businessAuditRoutes(controller: AdminController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.get("/", authenticate, requireBusinessRole("OWNER"), controller.businessAuditLog);
  return router;
}
