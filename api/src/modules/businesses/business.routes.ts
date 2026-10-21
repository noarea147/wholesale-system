import { Router, type RequestHandler } from "express";
import type { MemberRole } from "@prisma/client";
import type { BusinessController } from "./business.controller.js";

interface Guards {
  authenticate: RequestHandler;
  requireVerifiedEmail: RequestHandler;
  requireBusinessRole: (minimum: MemberRole) => RequestHandler;
}

export function businessRoutes(
  controller: BusinessController,
  { authenticate, requireVerifiedEmail, requireBusinessRole }: Guards,
): Router {
  const router = Router();
  router.use(authenticate);

  router.post("/", requireVerifiedEmail, controller.create);
  router.get("/", controller.listMine);

  router.get("/:businessId", requireBusinessRole("STAFF"), controller.get);
  router.patch("/:businessId", requireBusinessRole("OWNER"), controller.update);

  router.get("/:businessId/members", requireBusinessRole("STAFF"), controller.listMembers);
  // Members join only by accepting an invitation (/businesses/:businessId/invitations).
  router.patch("/:businessId/members/:userId", requireBusinessRole("OWNER"), controller.changeMemberRole);
  // STAFF may call this to leave; the service decides who can remove whom.
  router.delete("/:businessId/members/:userId", requireBusinessRole("STAFF"), controller.removeMember);

  return router;
}
