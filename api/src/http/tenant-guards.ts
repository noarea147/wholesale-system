import type { RequestHandler } from "express";
import type { MemberRole } from "@prisma/client";

/** The guards every `/businesses/:businessId/...` router receives. */
export interface TenantGuards {
  authenticate: RequestHandler;
  requireBusinessRole: (minimum: MemberRole) => RequestHandler;
}
