import { Router, type RequestHandler } from "express";
import type { TenantGuards } from "../../http/tenant-guards.js";
import type { ReferralController } from "./referral.controller.js";

/** Mounted at /businesses/:businessId/referrals. Commissions are money: managers only. */
export function businessReferralRoutes(controller: ReferralController, { authenticate, requireBusinessRole }: TenantGuards): Router {
  const router = Router({ mergeParams: true });
  router.use(authenticate, requireBusinessRole("MANAGER"));

  router.get("/", controller.list);
  router.post("/", controller.create);
  router.patch("/:referralId", controller.update);
  router.get("/:referralId/entries", controller.entries);
  router.post("/:referralId/payouts", controller.payout);

  return router;
}

/** Mounted at /me/referrals: a partner's own codes and earnings. */
export function myReferralRoutes(controller: ReferralController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);

  router.get("/", controller.listMine);
  router.get("/:referralId/entries", controller.myEntries);

  return router;
}
