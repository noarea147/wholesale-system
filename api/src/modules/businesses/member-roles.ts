import type { MemberRole } from "@prisma/client";

const RANK: Record<MemberRole, number> = { STAFF: 1, MANAGER: 2, OWNER: 3 };

export function hasAtLeastRole(actual: MemberRole, required: MemberRole): boolean {
  return RANK[actual] >= RANK[required];
}

/**
 * Who may manage whom. Pure functions: easy to read, easy to test.
 * - Owners manage everyone.
 * - Managers manage staff only.
 * - Anyone may remove themselves (leave).
 * The "a business always keeps one owner" rule is enforced in the service, under a lock.
 */
export const memberPolicy = {
  canAssign(actor: MemberRole, roleToGive: MemberRole): boolean {
    if (actor === "OWNER") return true;
    return actor === "MANAGER" && roleToGive === "STAFF";
  },

  canChangeRole(actor: MemberRole): boolean {
    return actor === "OWNER";
  },

  canRemove(actor: MemberRole, target: MemberRole, isSelf: boolean): boolean {
    if (isSelf) return true;
    if (actor === "OWNER") return true;
    return actor === "MANAGER" && target === "STAFF";
  },
};
