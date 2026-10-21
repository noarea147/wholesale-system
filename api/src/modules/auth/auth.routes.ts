import { Router, type RequestHandler } from "express";
import type { AuthController } from "./auth.controller.js";

interface Guards {
  authenticate: RequestHandler;
  /** Strict limit for credential and email-sending endpoints. */
  sensitiveLimit: RequestHandler;
  /** Failed logins per account (across all IPs). */
  loginPerAccountLimit: RequestHandler;
  /** Reset emails per account (no mailbox bombing). */
  resetPerAccountLimit: RequestHandler;
}

export function authRoutes(
  controller: AuthController,
  { authenticate, sensitiveLimit, loginPerAccountLimit, resetPerAccountLimit }: Guards,
): Router {
  const router = Router();

  router.post("/register", sensitiveLimit, controller.register);
  router.post("/login", sensitiveLimit, loginPerAccountLimit, controller.login);
  router.post("/refresh", controller.refresh);
  router.post("/logout", controller.logout);
  router.post("/logout-all", authenticate, controller.logoutEverywhere);

  router.post("/email/verification", authenticate, sensitiveLimit, controller.resendVerification);
  router.post("/email/verify", sensitiveLimit, controller.verifyEmail);
  router.post("/email/change", authenticate, sensitiveLimit, controller.requestEmailChange);
  router.post("/email/change/confirm", sensitiveLimit, controller.confirmEmailChange);

  router.post("/password/forgot", sensitiveLimit, resetPerAccountLimit, controller.forgotPassword);
  router.post("/password/reset", sensitiveLimit, controller.resetPassword);
  router.post("/password/change", authenticate, sensitiveLimit, controller.changePassword);

  return router;
}
