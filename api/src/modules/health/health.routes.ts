import { Router, type RequestHandler } from "express";
import type { HealthService } from "./health.service.js";

/** Mounted at /health. Unauthenticated by design; reveals no data. */
export function healthRoutes(health: HealthService): Router {
  const router = Router();

  router.get("/live", (_req, res) => {
    res.json({ data: { status: "ok" } });
  });

  const ready: RequestHandler = async (_req, res) => {
    const readiness = await health.readiness();
    res.status(readiness.ready ? 200 : 503).json({ data: { status: readiness.ready ? "ok" : "unavailable", ...readiness } });
  };
  router.get("/ready", ready);
  router.get("/", ready); // backwards compatible: /health = readiness

  return router;
}
