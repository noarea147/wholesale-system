import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { InvitationController } from "./invitation.controller.js";

/** Mounted at /businesses/:businessId/invitations. Who may invite whom is checked by the service. */
export function businessInvitationRoutes(controller: InvitationController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));

  router.get("/", controller.list);
  router.post("/", controller.invite);
  router.delete("/:invitationId", controller.revoke);

  return router;
}

/** Mounted at /invitations: the invitee's side. */
export function invitationRoutes(
  controller: InvitationController,
  guards: { authenticate: RequestHandler; sensitiveLimit: RequestHandler },
): Router {
  const router = Router();

  router.get("/preview", guards.sensitiveLimit, controller.preview);
  router.post("/accept", guards.authenticate, guards.sensitiveLimit, controller.accept);

  return router;
}
