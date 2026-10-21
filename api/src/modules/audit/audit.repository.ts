import type { AuditEvent, Prisma } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { pageArgs, toPage, type Page, type PageQuery } from "../../lib/pagination.js";
import type { Tx } from "../../lib/transaction.js";

export interface AuditEntry {
  businessId?: string | null;
  actorUserId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  data?: Prisma.InputJsonObject;
}

/**
 * Append-only record of sensitive actions. Bind it to the same transaction as the change it
 * describes, so a change and its audit entry always exist together.
 */
export class AuditRepository {
  constructor(private readonly db: Db | Tx) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.db.auditEvent.create({
      data: {
        businessId: entry.businessId ?? null,
        actorUserId: entry.actorUserId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        data: entry.data ?? {},
      },
    });
  }

  async list(filters: { businessId?: string; actorUserId?: string; targetId?: string; action?: string }, page: PageQuery): Promise<Page<AuditEvent>> {
    const rows = await this.db.auditEvent.findMany({
      where: {
        ...(filters.businessId ? { businessId: filters.businessId } : {}),
        ...(filters.actorUserId ? { actorUserId: filters.actorUserId } : {}),
        ...(filters.targetId ? { targetId: filters.targetId } : {}),
        ...(filters.action ? { action: { startsWith: filters.action } } : {}),
      },
      ...pageArgs(page),
    });
    return toPage(rows, page.limit);
  }
}

export function toAuditDto(event: AuditEvent) {
  return {
    id: event.id,
    businessId: event.businessId,
    actorUserId: event.actorUserId,
    action: event.action,
    target: { type: event.targetType, id: event.targetId },
    /** Facts recorded with the action; fields vary by action. Always written as an object (AuditEntry). */
    data: event.data as Record<string, unknown>,
    at: event.createdAt.toISOString(),
  };
}
