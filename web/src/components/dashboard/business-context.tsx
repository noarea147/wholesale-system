"use client";

import type { Business } from "@commerce/sdk";
import { createContext, use, type ReactNode } from "react";
import { useApi } from "@/lib/api/client";

export type Role = "OWNER" | "MANAGER" | "STAFF";
const rank: Record<Role, number> = { STAFF: 1, MANAGER: 2, OWNER: 3 };

export function atLeast(role: Role | undefined, minimum: Role): boolean {
  return role !== undefined && rank[role] >= rank[minimum];
}

const BusinessContext = createContext<Business | null>(null);

export function BusinessProvider({ business, children }: { business: Business; children: ReactNode }) {
  return <BusinessContext value={business}>{children}</BusinessContext>;
}

/** The business being managed, with the signed-in user's role and its API. */
export function useBusiness() {
  const business = use(BusinessContext);
  if (!business) throw new Error("useBusiness outside BusinessProvider");
  const api = useApi();
  const role = business.myRole as Role | undefined;
  return { business, role, can: (minimum: Role) => atLeast(role, minimum), manage: api.business(business.id), base: `/dashboard/${business.id}` };
}
