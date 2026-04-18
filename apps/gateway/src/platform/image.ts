// Image processing utilities for file uploads (F009)

import sharp from "sharp";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "image"]);

const THUMBNAIL_MAX_SIZE = 400;

export interface ImageMetadata {
  width: number;
  height: number;
}

export interface ThumbnailResult {
  buffer: Buffer;
  width: number;
  height: number;
}

export interface ResizeResult {
  buffer: Buffer;
  contentType: "image/png" | "image/jpeg";
}

export interface ResizeOptions {
  format?: "auto" | "jpeg";
  quality?: number;
}

/**
 * Check if content type is an image
 */
export function isImage(contentType: string): boolean {
  return contentType.startsWith("image/");
}

/**
 * Get image dimensions from buffer
 */
export async function getImageDimensions(
  buffer: Buffer,
): Promise<ImageMetadata | null> {
  try {
    const metadata = await sharp(buffer).metadata();
    if (metadata.width && metadata.height) {
      return {
        width: metadata.width,
        height: metadata.height,
      };
    }
    return null;
  } catch (error) {
    log.error("Failed to get image dimensions", { error });
    return null;
  }
}

/**
 * Center-crop and resize a square image.
 *
 * With `format: "auto"` (default) sources with a usable alpha channel are
 * emitted as PNG so transparency survives; opaque sources are emitted as
 * JPEG for size. Pass `format: "jpeg"` to force the old avatar behavior.
 */
export async function resizeSquareImage(
  buffer: Buffer,
  size: number,
  opts: ResizeOptions = {},
): Promise<ResizeResult | null> {
  const { format = "auto", quality = 85 } = opts;
  try {
    const image = sharp(buffer);
    const metadata = await image.metadata();

    if (!metadata.width || !metadata.height) {
      return null;
    }

    const pipeline = image.resize(size, size, {
      fit: "cover",
      position: "center",
    });

    const preserveAlpha =
      format === "auto" &&
      Boolean(metadata.hasAlpha) &&
      metadata.channels === 4;

    if (preserveAlpha) {
      const out = await pipeline.png({ compressionLevel: 9 }).toBuffer();
      return { buffer: out, contentType: "image/png" };
    }

    const out = await pipeline.flatten().jpeg({ quality }).toBuffer();
    return { buffer: out, contentType: "image/jpeg" };
  } catch (error) {
    log.error("Failed to resize square image", { error });
    return null;
  }
}

/**
 * Generate thumbnail from image buffer
 * Resizes image to fit within maxSize while maintaining aspect ratio
 */
export async function generateThumbnail(
  buffer: Buffer,
  maxSize: number = THUMBNAIL_MAX_SIZE,
): Promise<ThumbnailResult | null> {
  try {
    const image = sharp(buffer);
    const metadata = await image.metadata();

    if (!metadata.width || !metadata.height) {
      return null;
    }

    // Skip if image is already smaller than max size
    if (metadata.width <= maxSize && metadata.height <= maxSize) {
      return {
        buffer,
        width: metadata.width,
        height: metadata.height,
      };
    }

    // Calculate new dimensions maintaining aspect ratio
    const aspectRatio = metadata.width / metadata.height;
    let newWidth: number;
    let newHeight: number;

    if (metadata.width > metadata.height) {
      newWidth = maxSize;
      newHeight = Math.round(maxSize / aspectRatio);
    } else {
      newHeight = maxSize;
      newWidth = Math.round(maxSize * aspectRatio);
    }

    // Generate thumbnail
    const thumbnailBuffer = await image
      .resize(newWidth, newHeight, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80 })
      .toBuffer();

    return {
      buffer: thumbnailBuffer,
      width: newWidth,
      height: newHeight,
    };
  } catch (error) {
    log.error("Failed to generate thumbnail", { error });
    return null;
  }
}
