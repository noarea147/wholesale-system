import type { MediaProvider } from "@prisma/client";
import type { Env } from "../../../config/env.js";
import { CloudinaryStorage } from "./cloudinary.storage.js";
import { CloudinaryUnsignedStorage } from "./cloudinary-unsigned.storage.js";
import type { MediaStorage } from "./media-storage.js";
import { S3Storage } from "./s3.storage.js";

/**
 * All configured providers, plus the one new uploads go to.
 * Switching providers = change MEDIA_DRIVER and keep the old provider's credentials configured:
 * existing images keep their URLs, and unused ones can still be cleaned up where they live.
 */
export class MediaRegistry {
  private readonly byProvider: Map<MediaProvider, MediaStorage>;

  constructor(
    storages: MediaStorage[],
    private readonly activeProvider: MediaProvider | null,
  ) {
    this.byProvider = new Map(storages.map((storage) => [storage.provider, storage]));
    if (activeProvider && !this.byProvider.has(activeProvider)) {
      throw new Error(`MEDIA_DRIVER is ${activeProvider} but that provider is not configured`);
    }
  }

  /** Where new uploads go; null when media is not configured (uploads are then refused). */
  active(): MediaStorage | null {
    return this.activeProvider ? this.byProvider.get(this.activeProvider)! : null;
  }

  get(provider: MediaProvider): MediaStorage | null {
    return this.byProvider.get(provider) ?? null;
  }

  /** Providers whose files the cleanup job may delete. */
  deletableProviders(): MediaProvider[] {
    return [...this.byProvider.values()].filter((storage) => storage.canDelete).map((storage) => storage.provider);
  }
}

export function createMediaRegistry(env: Env): MediaRegistry {
  const storages: MediaStorage[] = [];
  if (env.MEDIA_DRIVER === "cloudinary-unsigned" && env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_UPLOAD_PRESET) {
    // Test-only (env validation refuses it in production).
    storages.push(
      new CloudinaryUnsignedStorage({
        cloudName: env.CLOUDINARY_CLOUD_NAME,
        uploadPreset: env.CLOUDINARY_UPLOAD_PRESET,
        presetFolder: env.CLOUDINARY_UPLOAD_FOLDER,
      }),
    );
  } else if (env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET) {
    storages.push(
      new CloudinaryStorage({
        cloudName: env.CLOUDINARY_CLOUD_NAME,
        apiKey: env.CLOUDINARY_API_KEY,
        apiSecret: env.CLOUDINARY_API_SECRET,
      }),
    );
  }
  if (env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_PUBLIC_URL) {
    storages.push(
      new S3Storage({
        bucket: env.S3_BUCKET,
        region: env.S3_REGION,
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        endpoint: env.S3_ENDPOINT,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        publicBaseUrl: env.S3_PUBLIC_URL,
      }),
    );
  }
  const active = env.MEDIA_DRIVER.startsWith("cloudinary") ? "CLOUDINARY" : env.MEDIA_DRIVER === "s3" ? "S3" : null;
  return new MediaRegistry(storages, active);
}
