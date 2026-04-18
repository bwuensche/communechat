// S3 upload utilities for server icons and file attachments
// Storage backend: SeaweedFS (S3-compatible)

import { s3Log } from "./logger";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { nanoid } from "nanoid";
import { resizeSquareImage } from "./image";

// Security: Validate S3 credentials
export function getS3Credentials(): {
  accessKeyId: string;
  secretAccessKey: string;
} {
  const accessKeyId = process.env.S3_ACCESS_KEY;
  const secretAccessKey = process.env.S3_SECRET_KEY;

  if (!accessKeyId || !secretAccessKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "FATAL: S3_ACCESS_KEY and S3_SECRET_KEY must be set in production",
      );
    }
    // Allow development defaults only in non-production
    s3Log.warn(
      "Using development S3 credentials. Set S3_ACCESS_KEY and S3_SECRET_KEY in production.",
    );
    return {
      accessKeyId: "commune",
      secretAccessKey: "commune123",
    };
  }

  return { accessKeyId, secretAccessKey };
}

const s3Credentials = getS3Credentials();

// Configuration for SeaweedFS (S3-compatible storage)
// Single internal client: browsers never talk to S3 directly in production.
export const s3Client = new S3Client({
  endpoint: process.env.S3_ENDPOINT || "http://127.0.0.1:8333",
  region: process.env.S3_REGION || "us-east-1",
  credentials: s3Credentials,
  forcePathStyle: true, // Required for SeaweedFS
});

const FILES_BUCKET = process.env.S3_BUCKET_FILES || "commune-files";
const AVATARS_BUCKET = process.env.S3_BUCKET_AVATARS || "commune-avatars";

// Shared image-upload limits (server icons + actor avatars).
// Output is always a sharp-resized PNG/JPEG, so input can be generous.
export const MAX_IMAGE_INPUT_SIZE = 15 * 1024 * 1024; // 15MB
export const ALLOWED_ACTOR_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
];

const SERVER_ICON_SIZE = 512;
export const ACTOR_AVATAR_SIZE = 256;

// File upload limits (F009)
export const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB
export const ALLOWED_FILE_TYPES = [
  // Images
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  // Documents
  "application/pdf",
  "text/plain",
  "text/markdown",
  "application/json",
  "application/x-ndjson",
  "text/yaml",
  "application/xml",
  "text/xml",
  // Archives
  "application/zip",
  "application/x-zip-compressed",
];

export interface UploadResult {
  key: string;
}

export class UploadError extends Error {
  constructor(
    public code: "FILE_TOO_LARGE" | "INVALID_TYPE" | "UPLOAD_FAILED",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Upload server icon to S3.
 *
 * Center-crops and resizes the input to a 512×512 image. Sources with a
 * usable alpha channel are stored as PNG; opaque sources become JPEG.
 * Returns the S3 key (not a URL — use proxy route to serve).
 */
export async function uploadServerIcon(file: File): Promise<UploadResult> {
  validateActorImage(file);

  const buffer = Buffer.from(await file.arrayBuffer());
  const resized = await resizeSquareImage(buffer, SERVER_ICON_SIZE);
  if (!resized) {
    throw new UploadError("INVALID_TYPE", "Icon is not a valid image");
  }

  const ext = resized.contentType === "image/png" ? "png" : "jpg";
  const key = `server-icons/${nanoid()}.${ext}`;

  try {
    const command = new PutObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
      Body: resized.buffer,
      ContentType: resized.contentType,
    });

    await s3Client.send(command);

    return { key };
  } catch (error) {
    s3Log.error("S3 icon upload failed", { error });
    throw new UploadError("UPLOAD_FAILED", "Failed to upload icon");
  }
}

/**
 * Upload a file to S3 (F009)
 * Returns the S3 key
 */
export async function uploadFile(
  buffer: Buffer,
  key: string,
  contentType: string,
): Promise<UploadResult> {
  try {
    const command = new PutObjectCommand({
      Bucket: FILES_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    });

    await s3Client.send(command);

    return { key };
  } catch (error) {
    s3Log.error("S3 file upload failed", { error });
    throw new UploadError("UPLOAD_FAILED", "Failed to upload file");
  }
}

/**
 * Delete a file from S3 (F009)
 */
export async function deleteFile(key: string): Promise<void> {
  try {
    const command = new DeleteObjectCommand({
      Bucket: FILES_BUCKET,
      Key: key,
    });

    await s3Client.send(command);
  } catch (error) {
    s3Log.error("S3 file delete failed", { error, key });
    // Don't throw - deletion is not critical
  }
}

/**
 * Delete server icon from S3
 */
export async function deleteServerIcon(key: string): Promise<void> {
  try {
    const command = new DeleteObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
    });

    await s3Client.send(command);
  } catch (error) {
    s3Log.error("S3 icon delete failed", { error, key });
    // Don't throw - deletion is not critical
  }
}

/**
 * Upload an actor (user or agent) avatar to S3.
 *
 * Users and agents share the `actors` table and the same `/api/v1/avatars/:id`
 * proxy, so the S3 key pattern is the same — the key's `.jpg` suffix is
 * historical; the actual content-type is honored via the S3 object metadata.
 * Returns the S3 key (not a URL — use proxy route to serve).
 */
export async function uploadActorAvatar(
  buffer: Buffer,
  actorId: string,
  contentType: string = "image/jpeg",
): Promise<UploadResult> {
  const key = `user-avatars/${actorId}.jpg`;

  try {
    const command = new PutObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    });

    await s3Client.send(command);

    return { key };
  } catch (error) {
    s3Log.error("S3 avatar upload failed", { error });
    throw new UploadError("UPLOAD_FAILED", "Failed to upload avatar");
  }
}

/**
 * Delete an actor (user or agent) avatar from S3.
 */
export async function deleteActorAvatar(actorId: string): Promise<void> {
  const key = `user-avatars/${actorId}.jpg`;

  try {
    const command = new DeleteObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
    });

    await s3Client.send(command);
  } catch (error) {
    s3Log.error("S3 avatar delete failed", { error, actorId });
    // Don't throw - deletion is not critical
  }
}

/**
 * Validate an uploaded actor image (server icon or avatar) before resizing.
 *
 * The post-resize output is always a small PNG/JPEG, so the input ceiling
 * (15 MB) is larger than the stored file to avoid forcing users to
 * downsize phone-camera images by hand.
 */
export function validateActorImage(file: File): void {
  if (file.size > MAX_IMAGE_INPUT_SIZE) {
    throw new UploadError("FILE_TOO_LARGE", "Image must be under 15MB");
  }

  if (!ALLOWED_ACTOR_IMAGE_TYPES.includes(file.type)) {
    throw new UploadError(
      "INVALID_TYPE",
      "Image must be PNG, JPG, GIF, or WebP",
    );
  }
}

/**
 * Get file content from S3 as a readable stream
 * Returns the body stream and content type, or null if not found
 */
export async function getFileContent(
  key: string,
): Promise<{ body: ReadableStream; contentType: string } | null> {
  try {
    const command = new GetObjectCommand({
      Bucket: FILES_BUCKET,
      Key: key,
    });

    const response = await s3Client.send(command);
    if (!response.Body) return null;

    return {
      body: response.Body.transformToWebStream() as ReadableStream,
      contentType: response.ContentType || "application/octet-stream",
    };
  } catch {
    return null;
  }
}

/**
 * Get avatar/icon content from the AVATARS_BUCKET
 * Returns the body stream and content type, or null if not found
 */
export async function getAvatarContent(
  key: string,
): Promise<{ body: ReadableStream; contentType: string } | null> {
  try {
    const command = new GetObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
    });

    const response = await s3Client.send(command);
    if (!response.Body) return null;

    return {
      body: response.Body.transformToWebStream() as ReadableStream,
      contentType: response.ContentType || "image/jpeg",
    };
  } catch {
    return null;
  }
}
