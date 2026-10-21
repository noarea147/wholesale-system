import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { NotFoundError, UnauthorizedError } from "../../lib/errors.js";
import type { Metrics } from "./metrics.js";

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Mounted at /metrics. Disabled (404) unless METRICS_TOKEN is set; then the scraper must send
 * `Authorization: Bearer <METRICS_TOKEN>`. Metrics reveal traffic and backlog sizes, not data.
 */
export function metricsRoutes(metrics: Metrics, token: string | undefined): Router {
  const router = Router();
  router.get("/", async (req, res) => {
    if (!token) throw new NotFoundError(`Route GET ${req.baseUrl}`);
    const header = req.get("authorization") ?? "";
    if (!header.startsWith("Bearer ") || !sameSecret(header.slice(7), token)) throw new UnauthorizedError();
    res.setHeader("Content-Type", metrics.registry.contentType);
    res.setHeader("Cache-Control", "no-store");
    res.send(await metrics.render());
  });
  return router;
}
