import type { MediaProvider, Prisma, Upload, UploadStatus } from "@prisma/client";
import type { Db } from "../../lib/db.js";
import { utc } from "../../lib/sql.js";
import type { Tx } from "../../lib/transaction.js";

export class UploadRepository {
  constructor(private readonly db: Db | Tx) {}

  create(data: Prisma.UploadUncheckedCreateInput): Promise<Upload> {
    return this.db.upload.create({ data });
  }

  findByKey(provider: MediaProvider, key: string): Promise<Upload | null> {
    return this.db.upload.findUnique({ where: { provider_key: { provider, key } } });
  }

  findById(businessId: string, id: string): Promise<Upload | null> {
    return this.db.upload.findUnique({ where: { businessId_id: { businessId, id } } });
  }

  /** PENDING → READY, once. Returns false if the upload was not pending any more. */
  async markReady(id: string, data: { url: string; bytes: number; width: number | null; height: number | null }): Promise<boolean> {
    const { count } = await this.db.upload.updateMany({
      where: { id, status: "PENDING" },
      data: { ...data, status: "READY", readyAt: new Date() },
    });
    return count === 1;
  }

  async setStatus(id: string, status: UploadStatus, extra: { bytes?: number } = {}): Promise<void> {
    await this.db.upload.update({ where: { id }, data: { status, ...extra } });
  }

  /**
   * Locks READY uploads of this business that are about to be attached (FOR SHARE), so the
   * cleanup job cannot delete them in the meantime. Returns the IDs that qualified.
   */
  async lockReadyForAttach(businessId: string, ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM uploads
      WHERE business_id = ${businessId}::uuid AND id = ANY(${ids}::uuid[]) AND status = 'READY'
      FOR SHARE`;
    return rows.map((row) => row.id);
  }

  /** One pending upload past its deadline, locked for this transaction (other workers skip it). */
  async claimExpired(now: Date, providers: MediaProvider[]): Promise<Upload | null> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM uploads WHERE status = 'PENDING' AND expires_at < ${utc(now)}
        AND provider::text = ANY(${providers}::text[])
      ORDER BY expires_at LIMIT 1 FOR UPDATE SKIP LOCKED`;
    return rows[0] ? this.db.upload.findUnique({ where: { id: rows[0].id } }) : null;
  }

  /** One ready upload no product uses, older than `readyBefore`, locked for this transaction. */
  async claimUnused(readyBefore: Date, providers: MediaProvider[]): Promise<Upload | null> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT u.id FROM uploads u
      WHERE u.status = 'READY' AND u.ready_at < ${utc(readyBefore)}
        AND u.provider::text = ANY(${providers}::text[])
        AND NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.upload_id = u.id)
      ORDER BY u.ready_at LIMIT 1 FOR UPDATE OF u SKIP LOCKED`;
    return rows[0] ? this.db.upload.findUnique({ where: { id: rows[0].id } }) : null;
  }
}
