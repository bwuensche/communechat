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
 * Resize avatar image to a square
 * Center-crops and resizes to target size, outputs as JPEG
 */
export async function resizeAvatar(
  buffer: Buffer,
  size: number = 256,
): Promise<Buffer | null> {
  try {
    const image = sharp(buffer);
    const metadata = await image.metadata();

    if (!metadata.width || !metadata.height) {
      return null;
    }

    // Center-crop to square, then resize to target size
    // Output as JPEG with 85% quality
    const resizedBuffer = await image
      .resize(size, size, {
        fit: "cover",
        position: "center",
      })
      .jpeg({ quality: 85 })
      .toBuffer();

    return resizedBuffer;
  } catch (error) {
    log.error("Failed to resize avatar", { error });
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
