import type { MediaProvider } from "@prisma/client";

/**
 * What the client needs to send the file straight to the provider.
 *  - POST: multipart form with `fields` plus the file under `fileField` (Cloudinary).
 *  - PUT:  the raw file as the body, with `headers` (S3 presigned URL).
 */
export type UploadInstructions =
  | { method: "POST"; url: string; fields: Record<string, string>; fileField: string }
  | { method: "PUT"; url: string; headers: Record<string, string> };

/** What the provider reports about a stored file. */
export interface StoredObject {
  bytes: number;
  /** MIME type, e.g. "image/webp". */
  contentType: string;
  width: number | null;
  height: number | null;
}

/**
 * One media provider. Implementations hold no business logic: they sign, inspect, delete
 * and build URLs. Validation and bookkeeping live in UploadService, identical for every provider.
 */
export interface MediaStorage {
  readonly provider: MediaProvider;
  /** False when this storage has no credentials to delete (test-only unsigned mode). */
  readonly canDelete: boolean;
  /**
   * The path the file will really have at the provider for our `baseKey` (identity unless the
   * provider forces a prefix, e.g. a Cloudinary preset folder). This is what gets stored.
   */
  storedKey(baseKey: string): string;
  /** Permission to upload one file to exactly `key` (a storedKey), valid for `expiresInSeconds`. */
  prepareUpload(input: { key: string; contentType: string; expiresInSeconds: number }): Promise<UploadInstructions>;
  /** null when nothing is stored at `key`. */
  inspect(key: string): Promise<StoredObject | null>;
  /** Idempotent: deleting a missing file is not an error. */
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
  /** A resized variant when the provider can transform images, otherwise the original. */
  resizedUrl(url: string, width: number): string;
}

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
