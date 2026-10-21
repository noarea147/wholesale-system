import { createHash } from "node:crypto";
import { resizedImageUrl } from "../image-urls.js";
import { ALLOWED_IMAGE_TYPES, type FetchLike, type MediaStorage, type StoredObject, type UploadInstructions } from "./media-storage.js";

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * Cloudinary signature: SHA-1 of the parameters sorted by name, joined as `k=v&k=v`,
 * immediately followed by the API secret. (file, api_key, resource_type and cloud_name are
 * never signed.) https://cloudinary.com/documentation/authentication_signatures
 */
export function cloudinarySignature(params: Record<string, string | number>, apiSecret: string): string {
  const toSign = Object.keys(params)
    .filter((key) => params[key] !== "" && params[key] !== undefined)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

const FORMAT_TO_TYPE: Record<string, string> = Object.fromEntries(
  Object.entries(ALLOWED_IMAGE_TYPES).map(([type, extension]) => [extension === "jpg" ? "jpg" : extension, type]),
);
FORMAT_TO_TYPE.jpeg = "image/jpeg";

/**
 * Signed direct uploads to Cloudinary. The signature pins the public_id (so a client cannot
 * write elsewhere), forbids overwriting, and limits formats to the image types we accept.
 * Delivery URLs use f_auto/q_auto, so browsers get the best format and size automatically.
 */
export class CloudinaryStorage implements MediaStorage {
  readonly provider = "CLOUDINARY" as const;
  readonly canDelete = true;

  storedKey(baseKey: string): string {
    return baseKey;
  }

  constructor(
    private readonly config: CloudinaryConfig,
    private readonly fetch: FetchLike = globalThis.fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async prepareUpload({ key }: { key: string; contentType: string; expiresInSeconds: number }): Promise<UploadInstructions> {
    // Cloudinary accepts a signed request for one hour after its timestamp.
    const params = {
      allowed_formats: "jpg,png,webp,avif",
      overwrite: "false",
      public_id: key,
      timestamp: Math.floor(this.now() / 1000),
    };
    return {
      method: "POST",
      url: `https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/upload`,
      fileField: "file",
      fields: {
        ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
        api_key: this.config.apiKey,
        signature: cloudinarySignature(params, this.config.apiSecret),
      },
    };
  }

  async inspect(key: string): Promise<StoredObject | null> {
    const response = await this.fetch(
      `https://api.cloudinary.com/v1_1/${this.config.cloudName}/resources/image/upload/${encodeURIComponent(key).replaceAll("%2F", "/")}`,
      { headers: { Authorization: this.basicAuth() }, signal: AbortSignal.timeout(10_000) },
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Cloudinary inspect failed: ${response.status}`);

    const body = (await response.json()) as { bytes: number; format: string; width?: number; height?: number };
    return {
      bytes: body.bytes,
      contentType: FORMAT_TO_TYPE[body.format] ?? `application/x-${body.format}`,
      width: body.width ?? null,
      height: body.height ?? null,
    };
  }

  async delete(key: string): Promise<void> {
    const params = { invalidate: "true", public_id: key, timestamp: Math.floor(this.now() / 1000) };
    const form = new URLSearchParams({
      ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
      api_key: this.config.apiKey,
      signature: cloudinarySignature(params, this.config.apiSecret),
    });
    const response = await this.fetch(`https://api.cloudinary.com/v1_1/${this.config.cloudName}/image/destroy`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Cloudinary delete failed: ${response.status}`);
    const { result } = (await response.json()) as { result: string };
    if (result !== "ok" && result !== "not found") throw new Error(`Cloudinary delete failed: ${result}`);
  }

  publicUrl(key: string): string {
    return `https://res.cloudinary.com/${this.config.cloudName}/image/upload/f_auto,q_auto/${key}`;
  }

  resizedUrl(url: string, width: number): string {
    return resizedImageUrl("CLOUDINARY", url, width);
  }

  private basicAuth(): string {
    return `Basic ${Buffer.from(`${this.config.apiKey}:${this.config.apiSecret}`).toString("base64")}`;
  }
}
