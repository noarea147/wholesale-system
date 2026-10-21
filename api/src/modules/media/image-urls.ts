import type { MediaProvider } from "@prisma/client";

/**
 * A resized variant of a stored image URL. Pure (no credentials), so DTOs can use it:
 * Cloudinary resizes on the fly; S3-compatible stores serve the original.
 */
export function resizedImageUrl(provider: MediaProvider, url: string, width: number): string {
  if (provider === "CLOUDINARY") {
    return url.replace("/image/upload/f_auto,q_auto/", `/image/upload/f_auto,q_auto,c_limit,w_${width}/`);
  }
  return url;
}

export interface ImageDto {
  url: string;
  thumbnailUrl: string;
  alt: string;
  width: number | null;
  height: number | null;
}

export function toImageDto(image: {
  alt: string;
  upload: { provider: MediaProvider; url: string | null; width: number | null; height: number | null };
}): ImageDto {
  const url = image.upload.url ?? "";
  return {
    url,
    thumbnailUrl: resizedImageUrl(image.upload.provider, url, 400),
    alt: image.alt,
    width: image.upload.width,
    height: image.upload.height,
  };
}
