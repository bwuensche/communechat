// S3 upload utilities for server icons and file attachments
// Storage backend: SeaweedFS (S3-compatible)

import { s3Log } from "./logger";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { nanoid } from "nanoid";

// Security: Validate S3 credentials
function getS3Credentials(): { accessKeyId: string; secretAccessKey: string } {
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
// Internal client: used for uploads, deletes, and other server-side operations
const s3Client = new S3Client({
  endpoint: process.env.S3_ENDPOINT || "http://127.0.0.1:8333",
  region: process.env.S3_REGION || "us-east-1",
  credentials: s3Credentials,
  forcePathStyle: true, // Required for SeaweedFS
});

// Public client: used ONLY for generating presigned URLs that browsers can reach.
// Uses S3_PUBLIC_ENDPOINT (e.g. https://s3.communechat.space) instead of the
// internal Docker hostname which is unreachable from the browser.
const s3PublicClient = new S3Client({
  endpoint:
    process.env.S3_PUBLIC_ENDPOINT ||
    process.env.S3_ENDPOINT ||
    "http://127.0.0.1:8333",
  region: process.env.S3_REGION || "us-east-1",
  credentials: s3Credentials,
  forcePathStyle: true,
});

const FILES_BUCKET = process.env.S3_BUCKET_FILES || "commune-files";
const AVATARS_BUCKET = process.env.S3_BUCKET_AVATARS || "commune-avatars";

// Presigned URL expiry (1 hour)
const PRESIGNED_URL_EXPIRY = 3600;

// ARCH-003: Presigned URL cache to avoid repeated HMAC-SHA256 operations.
// URLs are valid for 1 hour; we cache for 50 minutes (10-minute safety margin).
const PRESIGNED_URL_CACHE_TTL_MS = 50 * 60 * 1000;

interface PresignedUrlCacheEntry {
  url: string;
  expiresAt: number;
}

const presignedUrlCache = new Map<string, PresignedUrlCacheEntry>();

/**
 * Clear the presigned URL cache. Exported for testing and credential rotation.
 */
export function clearPresignedUrlCache(): void {
  presignedUrlCache.clear();
}

/**
 * Get presigned URL cache statistics for health/debug endpoints.
 */
export function getPresignedUrlCacheStats(): { size: number } {
  return { size: presignedUrlCache.size };
}

// Server icon limits
const MAX_ICON_SIZE = 8 * 1024 * 1024; // 8MB
const ALLOWED_ICON_TYPES = ["image/png", "image/jpeg", "image/gif"];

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
 * Upload server icon to S3
 * Returns the S3 key (not a URL — use proxy route to serve)
 */
export async function uploadServerIcon(file: File): Promise<UploadResult> {
  // Validate file size
  if (file.size > MAX_ICON_SIZE) {
    throw new UploadError("FILE_TOO_LARGE", "Icon must be under 8MB");
  }

  // Validate file type
  if (!ALLOWED_ICON_TYPES.includes(file.type)) {
    throw new UploadError("INVALID_TYPE", "Icon must be PNG, JPG, or GIF");
  }

  // Generate unique key
  const extension = file.name.split(".").pop() || "png";
  const key = `server-icons/${nanoid()}.${extension}`;

  try {
    // Convert File to Buffer for S3
    const buffer = Buffer.from(await file.arrayBuffer());

    const command = new PutObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: file.type,
    });

    await s3Client.send(command);

    return { key };
  } catch (error) {
    s3Log.error({ err: error }, "S3 icon upload failed");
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
    s3Log.error({ err: error }, "S3 file upload failed");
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
    s3Log.error({ err: error, key }, "S3 file delete failed");
    // Don't throw - deletion is not critical
  }
}

/**
 * Get a presigned URL for a file in the FILES_BUCKET (1 hour expiry).
 * ARCH-003: Results are cached for 50 minutes to avoid repeated HMAC-SHA256
 * signature computations. A page of 50 messages with 2 attachments each
 * would otherwise require 150+ signature operations per request.
 */
export async function getFileUrl(key: string): Promise<string> {
  const now = Date.now();
  const cached = presignedUrlCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.url;
  }

  const command = new GetObjectCommand({
    Bucket: FILES_BUCKET,
    Key: key,
  });

  // Use public client so presigned URLs are reachable from the browser
  const url = await getSignedUrl(s3PublicClient as any, command as any, {
    expiresIn: PRESIGNED_URL_EXPIRY,
  });

  presignedUrlCache.set(key, {
    url,
    expiresAt: now + PRESIGNED_URL_CACHE_TTL_MS,
  });

  return url;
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
    s3Log.error({ err: error, key }, "S3 icon delete failed");
    // Don't throw - deletion is not critical
  }
}

// User avatar limits (F034)
const MAX_USER_AVATAR_SIZE = 8 * 1024 * 1024; // 8MB
const ALLOWED_USER_AVATAR_TYPES = ["image/png", "image/jpeg", "image/gif"];

/**
 * Upload user avatar to S3 (F034)
 * Returns the S3 key (not a URL — use proxy route to serve)
 */
export async function uploadUserAvatar(
  buffer: Buffer,
  userId: string,
  contentType: string = "image/jpeg",
): Promise<UploadResult> {
  // Key pattern: user-avatars/{userId}.jpg
  const key = `user-avatars/${userId}.jpg`;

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
    s3Log.error({ err: error }, "S3 avatar upload failed");
    throw new UploadError("UPLOAD_FAILED", "Failed to upload avatar");
  }
}

/**
 * Delete user avatar from S3 (F034)
 */
export async function deleteUserAvatar(userId: string): Promise<void> {
  const key = `user-avatars/${userId}.jpg`;

  try {
    const command = new DeleteObjectCommand({
      Bucket: AVATARS_BUCKET,
      Key: key,
    });

    await s3Client.send(command);
  } catch (error) {
    s3Log.error({ err: error, userId }, "S3 avatar delete failed");
    // Don't throw - deletion is not critical
  }
}

/**
 * Validate user avatar file (F034)
 */
export function validateUserAvatar(file: File): void {
  if (file.size > MAX_USER_AVATAR_SIZE) {
    throw new UploadError("FILE_TOO_LARGE", "Avatar must be under 8MB");
  }

  if (!ALLOWED_USER_AVATAR_TYPES.includes(file.type)) {
    throw new UploadError("INVALID_TYPE", "Avatar must be PNG, JPG, or GIF");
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
