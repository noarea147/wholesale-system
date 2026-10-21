import { resizedImageUrl } from "../image-urls.js";
import type { FetchLike, MediaStorage, StoredObject, UploadInstructions } from "./media-storage.js";

export interface CloudinaryUnsignedConfig {
  cloudName: string;
  uploadPreset: string;
  /** Folder the preset forces, if any (the old "gazprom" preset uses "gazprom"). */
  presetFolder?: string;
}

/**
 * TEST-ONLY Cloudinary mode using an unsigned upload preset (no API secret).
 * Refused in production by env validation, because an unsigned preset lets anyone who knows
 * its name upload to the account.
 *
 * Differences from the signed driver:
 *  - verification uses the public delivery URL (HEAD): size and type, no dimensions;
 *  - files cannot be deleted (canDelete = false), so cleanup leaves them alone;
 *  - a preset may force a folder: set it as `presetFolder` so the stored key is the real path
 *    (if it is wrong, completing fails with UPLOAD_NOT_FOUND rather than accepting a dead URL).
 */
export class CloudinaryUnsignedStorage implements MediaStorage {
  readonly provider = "CLOUDINARY" as const;
  readonly canDelete = false;

  constructor(
    private readonly config: CloudinaryUnsignedConfig,
    private readonly fetch: FetchLike = globalThis.fetch,
  ) {}

  storedKey(baseKey: string): string {
    return this.config.presetFolder ? `${this.config.presetFolder}/${baseKey}` : baseKey;
  }

  /** The preset adds its folder itself, so the requested public_id is the key without it. */
  async prepareUpload({ key }: { key: string }): Promise<UploadInstructions> {
    const prefix = this.config.presetFolder ? `${this.config.presetFolder}/` : "";
    return {
      method: "POST",
      url: `https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/upload`,
      fileField: "file",
      fields: { upload_preset: this.config.uploadPreset, public_id: key.startsWith(prefix) ? key.slice(prefix.length) : key },
    };
  }

  async inspect(key: string): Promise<StoredObject | null> {
    const response = await this.fetch(`https://res.cloudinary.com/${this.config.cloudName}/image/upload/${key}`, {
      method: "HEAD",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Cloudinary delivery check failed: ${response.status}`);
    return {
      bytes: Number(response.headers.get("content-length") ?? 0),
      contentType: (response.headers.get("content-type") ?? "").split(";")[0]!.trim(),
      width: null,
      height: null,
    };
  }

  async delete(): Promise<void> {
    throw new Error("Unsigned Cloudinary mode cannot delete files (no API secret)");
  }

  publicUrl(key: string): string {
    return `https://res.cloudinary.com/${this.config.cloudName}/image/upload/f_auto,q_auto/${key}`;
  }

  resizedUrl(url: string, width: number): string {
    return resizedImageUrl("CLOUDINARY", url, width);
  }
}
