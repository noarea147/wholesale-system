import { Router, type RequestHandler } from "express";
import type { ContactController } from "./contact.controller.js";

/** Mounted at /shops. Public, rate limited per IP. */
export function contactRoutes(controller: ContactController, guards: { sensitiveLimit: RequestHandler }): Router {
  const router = Router();
  router.post("/:shopSlug/contact", guards.sensitiveLimit, controller.send);
  return router;
}
