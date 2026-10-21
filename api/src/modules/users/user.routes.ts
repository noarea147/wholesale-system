import { Router, type RequestHandler } from "express";
import type { UserController } from "./user.controller.js";

export function userRoutes(controller: UserController, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate);

  router.get("/me", controller.getMe);
  router.patch("/me", controller.updateMe);
  router.delete("/me", controller.deleteMe);

  return router;
}
