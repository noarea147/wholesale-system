import type { RequestHandler } from "express";
import type { MemberRole } from "@prisma/client";
import { z } from "zod";
import { ForbiddenError, NotFoundError } from "../lib/errors.js";
import { getAuth } from "../http/request-context.js";
import { parse } from "../http/validate.js";
import { hasAtLeastRole } from "../modules/businesses/member-roles.js";
import type { BusinessRepository } from "../modules/businesses/business.repository.js";
import type { MembershipRepository } from "../modules/businesses/membership.repository.js";

const paramsSchema = z.object({ businessId: z.uuid() });

/**
 * Guards every `/businesses/:businessId/...` route.
 * Non-members get 404 (not 403) so business IDs cannot be probed.
 * Platform admins who are not members get support access: owner rights, in active and suspended
 * businesses alike (the admin's status and role are re-read from the database on every request).
 */
export function createRequireBusinessRole(memberships: MembershipRepository, businesses: Pick<BusinessRepository, "findById">) {
  return (minimumRole: MemberRole): RequestHandler =>
    async (req, _res, next) => {
      const { businessId } = parse(paramsSchema, req.params);
      const { userId, platformRole } = getAuth(req);

      const membership = await memberships.findActive(businessId, userId);
      if (!membership && platformRole === "ADMIN") {
        const business = await businesses.findById(businessId);
        if (!business) throw new NotFoundError("Business");
        req.membership = { businessId, userId, role: "OWNER", currency: business.currency, support: true };
        return next();
      }
      if (!membership) throw new NotFoundError("Business");
      if (!hasAtLeastRole(membership.role, minimumRole)) throw new ForbiddenError();

      req.membership = { businessId, userId, role: membership.role, currency: membership.business.currency };
      next();
    };
}
