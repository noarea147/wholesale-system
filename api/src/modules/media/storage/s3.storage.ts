import { DeleteObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { MediaStorage, StoredObject, UploadInstructions } from "./media-storage.js";

export interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** For R2, MinIO, Backblaze…; omit for AWS. */
  endpoint?: string;
  forcePathStyle: boolean;
  /** Public base URL of the bucket or its CDN, e.g. https://media.example.com */
  publicBaseUrl: string;
}

/**
 * Any S3-compatible store. Clients PUT the file to a presigned URL bound to the key and
 * Content-Type; size and type are verified afterwards with HeadObject (S3 presigned PUTs
 * cannot cap the size). No image transformations: resized URLs are the original
 * (put an image CDN in front if needed).
 */
export class S3Storage implements MediaStorage {
  readonly provider = "S3" as const;
  readonly canDelete = true;

  storedKey(baseKey: string): string {
    return baseKey;
  }
  private readonly client: S3Client;

  constructor(private readonly config: S3Config) {
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  async prepareUpload({ key, contentType, expiresInSeconds }: { key: string; contentType: string; expiresInSeconds: number }): Promise<UploadInstructions> {
    const command = new PutObjectCommand({ Bucket: this.config.bucket, Key: key, ContentType: contentType });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    return { method: "PUT", url, headers: { "Content-Type": contentType } };
  }

  async inspect(key: string): Promise<StoredObject | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }));
      return { bytes: head.ContentLength ?? 0, contentType: head.ContentType ?? "", width: null, height: null };
    } catch (error) {
      if (error instanceof S3ServiceException && (error.$metadata.httpStatusCode === 404 || error.name === "NotFound")) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }

  publicUrl(key: string): string {
    return `${this.config.publicBaseUrl.replace(/\/+$/, "")}/${key}`;
  }

  resizedUrl(url: string): string {
    return url;
  }
}
