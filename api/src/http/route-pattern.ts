import type { Express, Request, Response, Router } from "express";

/**
 * Mounts a router and remembers the mount PATTERN for metrics and error reports.
 * Express only keeps the matched path (`req.baseUrl` = "/businesses/3f2a…/products"), and labels
 * holding IDs would create one time series per business.
 */
export function mount(app: Express, pattern: string, router: Router): void {
  app.use(
    pattern,
    (_req, res, next) => {
      res.locals.mountPattern = pattern === "/" ? "" : pattern;
      next();
    },
    router,
  );
}

/** "/businesses/:businessId/products/:productId", or null when no route matched (404s, scanners). */
export function routePattern(req: Request, res: Response): string | null {
  if (!req.route?.path) return null;
  const base: string = res.locals.mountPattern ?? "";
  const path: string = req.route.path;
  return path === "/" ? base || "/" : `${base}${path}`;
}
