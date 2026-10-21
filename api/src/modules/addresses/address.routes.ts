import { Router, type RequestHandler } from "express";
import type { AddressController } from "./address.controller.js";

/** Mounted at /me/addresses. */
export function addressRoutes(controller: AddressController, authenticate: RequestHandler): Router {
  const router = Router();
  router.get("/", authenticate, controller.list);
  router.post("/", authenticate, controller.create);
  router.patch("/:addressId", authenticate, controller.update);
  router.delete("/:addressId", authenticate, controller.delete);
  return router;
}
