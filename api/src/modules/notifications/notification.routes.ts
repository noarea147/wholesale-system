import { Router, type RequestHandler } from "express";
import type { NotificationController } from "./notification.controller.js";

/** Mounted at /me. */
export function notificationRoutes(controller: NotificationController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);

  router.get("/notifications", controller.list);
  router.post("/notifications/read-all", controller.markAllRead);
  router.post("/notifications/:notificationId/read", controller.markRead);
  router.post("/push-devices", controller.registerDevice);
  router.delete("/push-devices", controller.removeDevice);

  return router;
}
