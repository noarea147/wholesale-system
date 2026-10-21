import { randomUUID } from "node:crypto";
import type { Upload, UploadPurpose } from "@prisma/client";
import type { MembershipContext } from "../../http/types.js";
import { AppError, BusinessRuleError, ConflictError, NotFoundError } from "../../lib/errors.js";
import type { Logger } from "../../lib/logger.js";
import type { TransactionRunner } from "../../lib/transaction.js";
import { resizedImageUrl } from "./image-urls.js";
import type { MediaRegistry } from "./storage/media-registry.js";
import { ALLOWED_IMAGE_TYPES, type MediaStorage, type UploadInstructions } from "./storage/media-storage.js";
import type { UploadRepository } from "./upload.repository.js";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const UPLOAD_WINDOW_SECONDS = 15 * 60;
/** How long a verified but unused upload is kept before cleanup deletes it. */
const UNUSED_GRACE_MS = 24 * 3_600_000;

export interface UploadRepos {
  uploads: UploadRepository;
}

export function toUploadDto(upload: Upload) {
  return {
    id: upload.id,
    status: upload.status,
    contentType: upload.contentType,
    maxBytes: upload.maxBytes,
    bytes: upload.bytes,
    width: upload.width,
    height: upload.height,
    url: upload.url,
    thumbnailUrl: upload.url ? resizedImageUrl(upload.provider, upload.url, 400) : null,
    expiresAt: upload.expiresAt.toISOString(),
  };
}

/**
 * Direct-to-provider uploads, the same for every provider:
 *   1. request  → we record a PENDING upload and return signed instructions (15 minutes);
 *   2. the client sends the file straight to the provider (our servers never see the bytes);
 *   3. complete → we ask the provider what actually arrived; too big or not an image → deleted
 *                 and REJECTED; otherwise READY with its public URL.
 * The worker expires abandoned uploads and deletes images nothing uses after 24 hours.
 */
export class UploadService {
  constructor(
    private readonly repos: UploadRepos,
    private readonly transaction: TransactionRunner<UploadRepos>,
    private readonly media: MediaRegistry,
    private readonly logger: Logger,
  ) {}

  async request(
    tenant: MembershipContext,
    purpose: UploadPurpose,
    contentType: string,
  ): Promise<{ upload: ReturnType<typeof toUploadDto>; instructions: UploadInstructions }> {
    const storage = this.media.active();
    if (!storage) throw new AppError(503, "MEDIA_NOT_CONFIGURED", "Image uploads are not configured on this server");

    const extension = ALLOWED_IMAGE_TYPES[contentType];
    if (!extension) {
      throw new BusinessRuleError("Only JPEG, PNG, WebP and AVIF images are accepted", "UNSUPPORTED_MEDIA_TYPE", {
        allowed: Object.keys(ALLOWED_IMAGE_TYPES),
      });
    }

    const id = randomUUID();
    // Cloudinary keys carry no extension (it detects the format); object stores need one.
    const key = storage.storedKey(`${tenant.businessId}/products/${id}${storage.provider === "S3" ? `.${extension}` : ""}`);
    const upload = await this.repos.uploads.create({
      id,
      businessId: tenant.businessId,
      provider: storage.provider,
      key,
      purpose,
      contentType,
      maxBytes: MAX_IMAGE_BYTES,
      createdById: tenant.userId,
      expiresAt: new Date(Date.now() + UPLOAD_WINDOW_SECONDS * 1000),
    });
    const instructions = await storage.prepareUpload({ key, contentType, expiresInSeconds: UPLOAD_WINDOW_SECONDS });
    return { upload: toUploadDto(upload), instructions };
  }

  async complete(tenant: MembershipContext, uploadId: string) {
    const upload = await this.repos.uploads.findById(tenant.businessId, uploadId);
    if (!upload) throw new NotFoundError("Upload");
    if (upload.status === "READY") return toUploadDto(upload); // idempotent retry
    if (upload.status !== "PENDING") throw new ConflictError(`This upload is ${upload.status.toLowerCase()}`, "UPLOAD_CLOSED");
    if (upload.expiresAt < new Date()) throw new BusinessRuleError("This upload expired; request a new one", "UPLOAD_EXPIRED");

    const storage = this.storageFor(upload);
    const stored = await storage.inspect(upload.key);
    if (!stored) throw new BusinessRuleError("The file has not arrived at the storage provider yet", "UPLOAD_NOT_FOUND");

    const problems: string[] = [];
    if (stored.bytes > upload.maxBytes) problems.push(`file is ${stored.bytes} bytes; the limit is ${upload.maxBytes}`);
    if (!ALLOWED_IMAGE_TYPES[stored.contentType]) problems.push(`stored type ${stored.contentType} is not an accepted image`);
    if (problems.length > 0) {
      if (storage.canDelete) await storage.delete(upload.key);
      else this.logger.warn({ uploadId: upload.id, key: upload.key }, "Rejected file left at the provider (no delete credentials)");
      await this.repos.uploads.setStatus(upload.id, "REJECTED", { bytes: stored.bytes });
      throw new BusinessRuleError("The uploaded file was rejected", "UPLOAD_REJECTED", { problems });
    }

    await this.repos.uploads.markReady(upload.id, {
      url: storage.publicUrl(upload.key),
      bytes: stored.bytes,
      width: stored.width,
      height: stored.height,
    });
    return toUploadDto((await this.repos.uploads.findById(tenant.businessId, uploadId))!);
  }

  /**
   * Worker job. Each file is handled in its own short transaction holding the upload's row lock,
   * so an image can never be deleted while a product is attaching it (attach takes FOR SHARE).
   */
  async cleanup(now = new Date(), limit = 50): Promise<{ expired: number; deleted: number }> {
    const result = { expired: 0, deleted: 0 };
    const providers = this.media.deletableProviders();
    if (providers.length === 0) return result;

    for (let i = 0; i < limit; i++) {
      const done = await this.cleanupOne("expired", (uploads) => uploads.claimExpired(now, providers));
      if (!done) break;
      result.expired++;
    }
    for (let i = 0; i < limit; i++) {
      const done = await this.cleanupOne("unused", (uploads) => uploads.claimUnused(new Date(now.getTime() - UNUSED_GRACE_MS), providers));
      if (!done) break;
      result.deleted++;
    }
    return result;
  }

  private async cleanupOne(
    kind: "expired" | "unused",
    claim: (uploads: UploadRepository) => Promise<Upload | null>,
  ): Promise<boolean> {
    try {
      return await this.transaction(async ({ uploads }) => {
        const upload = await claim(uploads);
        if (!upload) return false;
        const storage = this.media.get(upload.provider);
        if (storage) await storage.delete(upload.key);
        else this.logger.warn({ uploadId: upload.id, provider: upload.provider }, "Provider not configured; file left in place");
        await uploads.setStatus(upload.id, kind === "expired" ? "EXPIRED" : "DELETED");
        return true;
      });
    } catch (error) {
      this.logger.warn({ err: error, kind }, "Media cleanup failed; will retry next round");
      return false;
    }
  }

  private storageFor(upload: Upload): MediaStorage {
    const storage = this.media.get(upload.provider);
    if (!storage) throw new AppError(503, "MEDIA_NOT_CONFIGURED", `The ${upload.provider} provider is not configured`);
    return storage;
  }
}
