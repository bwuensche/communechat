// File upload business logic (F009)

import { db, files } from "@commune/db";
import type { FileRecord } from "@commune/db";
import type { Attachment } from "@commune/types";
import { eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import { getChannelWithServer } from "../../platform/data-helpers";
import {
  checkAttachFilesPermission,
  checkMembership,
  checkManageMessagesPermission,
  checkChannelPermission,
} from "../../platform/permissions";
import { Permissions } from "@commune/types";
import {
  uploadFile as uploadToS3,
  deleteFile as deleteFromS3,
  MAX_FILE_SIZE,
  ALLOWED_FILE_TYPES,
  UploadError,
} from "../../platform/s3";
import {
  isImage,
  getImageDimensions,
  generateThumbnail,
} from "../../platform/image";
import { getServerSettings } from "../servers/settings-service";
import { getPlatformSettings } from "../admin/settings-service";

import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";

const log = getLogger(["commune", "gateway", "files"]);

let fileCounter: MetricsCounter | null = null;
let fileSizeHistogram: MetricsHistogram | null = null;
export function setFileMetrics(c: MetricsCounter, h: MetricsHistogram) {
  fileCounter = c;
  fileSizeHistogram = h;
}

/**
 * Derive a bounded content type category from a MIME type.
 */
function getContentTypeCategory(mimeType: string): string {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "document";
}

// Extension-to-MIME map for resolving types when browser sends application/octet-stream
const EXTENSION_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  json: "application/json",
  jsonl: "application/x-ndjson",
  yaml: "text/yaml",
  yml: "text/yaml",
  xml: "text/xml",
  zip: "application/zip",
};

/**
 * Resolve MIME type from file, falling back to extension-based lookup
 * when the parser reports empty/generic/unsupported types.
 */
function getEffectiveMimeType(file: File): string {
  const rawType = file.type?.trim().toLowerCase();
  const normalizedType = rawType ? (rawType.split(";")[0] ?? "") : "";
  const hasAllowedReportedType = ALLOWED_FILE_TYPES.includes(normalizedType);

  if (hasAllowedReportedType) return normalizedType;

  const ext = file.name.split(".").pop()?.toLowerCase();
  // eslint-disable-next-line security/detect-object-injection -- const lookup table with string-literal keys; ext is lowercased file extension
  if (ext && EXTENSION_TO_MIME[ext]) {
    // eslint-disable-next-line security/detect-object-injection -- same const lookup table read
    return EXTENSION_TO_MIME[ext];
  }

  return normalizedType || "application/octet-stream";
}

// Error types
export type FileErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "FILE_NOT_FOUND"
  | "FILE_TOO_LARGE"
  | "INVALID_TYPE"
  | "UPLOAD_FAILED"
  | "NOT_OWNER";

export type FileResult<T> = Result<T, FileErrorCode>;

function getFileContentUrl(fileId: string): string {
  return `/api/v1/files/${fileId}/content`;
}

function getFileThumbnailUrl(fileId: string): string {
  return `/api/v1/files/${fileId}/thumbnail`;
}

/**
 * Convert file record to public attachment type
 */
async function fileToAttachment(file: FileRecord): Promise<Attachment> {
  return {
    id: file.id,
    filename: file.filename,
    size: file.size,
    url: getFileContentUrl(file.id),
    contentType: file.contentType,
    width: file.width ?? undefined,
    height: file.height ?? undefined,
    thumbnailUrl: file.thumbnailKey ? getFileThumbnailUrl(file.id) : undefined,
  };
}

/**
 * Validate file type and size
 */
function validateFile(file: File): FileResult<true> {
  // Check file size
  if (file.size > MAX_FILE_SIZE) {
    return err(
      "FILE_TOO_LARGE",
      `File must be under ${MAX_FILE_SIZE / (1024 * 1024)}MB`,
    );
  }

  // Check file type (fall back to extension for parser-reported generic/unsupported types)
  const mimeType = getEffectiveMimeType(file);
  if (!ALLOWED_FILE_TYPES.includes(mimeType)) {
    return err(
      "INVALID_TYPE",
      "Unsupported file type. Allowed: images (png, jpg, gif, webp), documents (pdf, txt, md, json, jsonl, yaml, xml), archives (zip)",
    );
  }

  return ok(true);
}

/**
 * Get file extension from filename or content type
 */
function getExtension(filename: string, contentType: string): string {
  const fromFilename = filename.split(".").pop()?.toLowerCase();
  if (fromFilename && fromFilename.length <= 5) {
    return fromFilename;
  }

  // Fallback to content type
  const typeMap: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "application/pdf": "pdf",
    "text/plain": "txt",
    "text/markdown": "md",
    "application/json": "json",
    "application/x-ndjson": "jsonl",
    "application/zip": "zip",
    "application/x-zip-compressed": "zip",
    "text/yaml": "yaml",
    "application/xml": "xml",
    "text/xml": "xml",
  };

  // eslint-disable-next-line security/detect-object-injection -- fresh Record with string-literal keys; contentType is validated MIME string
  return typeMap[contentType] || "bin";
}

// ============ File Operations ============

/**
 * Upload a file to a channel
 */
export async function uploadFileToChannel(
  channelId: string,
  uploaderId: string,
  file: File,
): Promise<FileResult<Attachment>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check ATTACH_FILES permission
    const permCheck = await checkAttachFilesPermission(uploaderId, serverId);
    if (!permCheck.ok) {
      return err(
        permCheck.error.code as FileErrorCode,
        permCheck.error.message,
      );
    }

    // Check server and platform settings for file upload (F053)
    // Fail-closed: if settings can't be read, deny the upload
    const [settingsResult, platformSettingsValue] = await Promise.all([
      getServerSettings(serverId),
      getPlatformSettings(),
    ]);

    if (!settingsResult.ok) {
      return err(
        "PERMISSION_DENIED",
        "Could not verify file upload permissions",
      );
    }
    const settings = settingsResult.value;

    if (!settings.fileUploadEnabled) {
      return err(
        "PERMISSION_DENIED",
        "File uploads are disabled for this server",
      );
    }

    // Use the lower of server and platform limits
    const serverLimit = settings.fileUploadMaxSizeMb;
    const platformLimit = platformSettingsValue.fileUploadMaxSizeMb;
    const effectiveLimit = Math.min(
      serverLimit ?? Infinity,
      platformLimit ?? Infinity,
    );

    if (
      effectiveLimit !== Infinity &&
      file.size > effectiveLimit * 1024 * 1024
    ) {
      return err("FILE_TOO_LARGE", `File must be under ${effectiveLimit}MB`);
    }

    // Validate file
    const validationResult = validateFile(file);
    if (!validationResult.ok) return validationResult;

    // Resolve MIME type with parser-safe extension fallback
    const contentType = getEffectiveMimeType(file);

    // Read file buffer
    const buffer = Buffer.from(await file.arrayBuffer());

    // Generate S3 key
    const extension = getExtension(file.name, contentType);
    const fileId = nanoid();
    const s3Key = `files/${channelId}/${fileId}.${extension}`;

    // Upload main file to S3
    await uploadToS3(buffer, s3Key, contentType);

    // Process image: get dimensions and generate thumbnail
    let width: number | null = null;
    let height: number | null = null;
    let thumbnailKey: string | null = null;

    if (isImage(contentType)) {
      // Get dimensions
      const dimensions = await getImageDimensions(buffer);
      if (dimensions) {
        width = dimensions.width;
        height = dimensions.height;
      }

      // Generate thumbnail
      const thumbnail = await generateThumbnail(buffer);
      if (thumbnail) {
        thumbnailKey = `thumbnails/${channelId}/${fileId}.jpg`;
        await uploadToS3(thumbnail.buffer, thumbnailKey, "image/jpeg");
      }
    }

    // Create database record
    const [fileRecord] = await db
      .insert(files)
      .values({
        uploaderId,
        channelId,
        filename: file.name,
        size: file.size,
        contentType,
        s3Key,
        width,
        height,
        thumbnailKey,
      })
      .returning();

    if (!fileRecord) {
      return err("UPLOAD_FAILED", "Failed to create file record");
    }

    const category = getContentTypeCategory(contentType);
    fileCounter?.inc({ type: category });
    fileSizeHistogram?.observe({ type: category }, file.size);

    return ok(await fileToAttachment(fileRecord));
  } catch (error) {
    log.error("Failed to upload file", { error });
    if (error instanceof UploadError) {
      return err(error.code as FileErrorCode, error.message);
    }
    return err("UPLOAD_FAILED", "Failed to upload file");
  }
}

/**
 * Get a file by ID
 */
export async function getFile(
  fileId: string,
  userId: string,
): Promise<FileResult<Attachment>> {
  try {
    // Find file
    const file = await db.query.files.findFirst({
      where: eq(files.id, fileId),
    });

    if (!file) {
      return err("FILE_NOT_FOUND", "File not found");
    }

    // If file has a channel, check membership and channel-level VIEW_CHANNELS
    if (file.channelId) {
      const channelResult = await getChannelWithServer(file.channelId);
      if (!channelResult.ok) return channelResult;

      const memberCheck = await checkMembership(
        userId,
        channelResult.value.serverId,
      );
      if (!memberCheck.ok) {
        return err(
          memberCheck.error.code as FileErrorCode,
          memberCheck.error.message,
        );
      }

      const viewCheck = await checkChannelPermission(
        userId,
        file.channelId,
        Permissions.VIEW_CHANNELS,
        "You do not have permission to view files in this channel",
      );
      if (!viewCheck.ok) {
        return err("PERMISSION_DENIED", viewCheck.error.message);
      }
    }

    return ok(await fileToAttachment(file));
  } catch (error) {
    log.error("Failed to get file", { error });
    return err("FILE_NOT_FOUND", "Failed to fetch file");
  }
}

/**
 * Get raw file record with s3Key (for content proxy)
 */
export async function getFileWithKey(
  fileId: string,
  userId: string,
): Promise<
  FileResult<{
    s3Key: string;
    thumbnailKey: string | null;
    contentType: string;
    filename: string;
  }>
> {
  try {
    const file = await db.query.files.findFirst({
      where: eq(files.id, fileId),
    });

    if (!file) {
      return err("FILE_NOT_FOUND", "File not found");
    }

    // If file has a channel, check membership and channel-level VIEW_CHANNELS
    if (file.channelId) {
      const channelResult = await getChannelWithServer(file.channelId);
      if (!channelResult.ok) return channelResult;

      const memberCheck = await checkMembership(
        userId,
        channelResult.value.serverId,
      );
      if (!memberCheck.ok) {
        return err(
          memberCheck.error.code as FileErrorCode,
          memberCheck.error.message,
        );
      }

      const viewCheck = await checkChannelPermission(
        userId,
        file.channelId,
        Permissions.VIEW_CHANNELS,
        "You do not have permission to view files in this channel",
      );
      if (!viewCheck.ok) {
        return err("PERMISSION_DENIED", viewCheck.error.message);
      }
    }

    return ok({
      s3Key: file.s3Key,
      thumbnailKey: file.thumbnailKey,
      contentType: file.contentType,
      filename: file.filename,
    });
  } catch (error) {
    log.error("Failed to get file", { error });
    return err("FILE_NOT_FOUND", "Failed to fetch file");
  }
}

/**
 * Delete a file (owner only, or MANAGE_MESSAGES permission)
 */
export async function deleteFileRecord(
  fileId: string,
  userId: string,
): Promise<FileResult<true>> {
  try {
    // Find file
    const file = await db.query.files.findFirst({
      where: eq(files.id, fileId),
    });

    if (!file) {
      return err("FILE_NOT_FOUND", "File not found");
    }

    // Check if user is owner
    const isOwner = file.uploaderId === userId;

    if (!isOwner) {
      // Check if user has MANAGE_MESSAGES permission
      if (file.channelId) {
        const channelResult = await getChannelWithServer(file.channelId);
        if (!channelResult.ok) return channelResult;

        const permCheck = await checkManageMessagesPermission(
          userId,
          channelResult.value.serverId,
        );
        if (!permCheck.ok) {
          return err(
            "PERMISSION_DENIED",
            "You can only delete your own files or need MANAGE_MESSAGES permission",
          );
        }
      } else {
        return err("NOT_OWNER", "You can only delete your own files");
      }
    }

    // Delete from S3
    await deleteFromS3(file.s3Key);
    if (file.thumbnailKey) {
      await deleteFromS3(file.thumbnailKey);
    }

    // Delete database record
    await db.delete(files).where(eq(files.id, fileId));

    return ok(true);
  } catch (error) {
    log.error("Failed to delete file", { error });
    return err("FILE_NOT_FOUND", "Failed to delete file");
  }
}

/**
 * Link files to a message (called after message creation)
 */
export async function linkFilesToMessage(
  fileIds: string[],
  messageId: string,
): Promise<FileResult<Attachment[]>> {
  if (fileIds.length === 0) {
    return ok([]);
  }

  try {
    // Update files with message ID
    await db.update(files).set({ messageId }).where(inArray(files.id, fileIds));

    // Fetch updated files
    const updatedFiles = await db.query.files.findMany({
      where: inArray(files.id, fileIds),
    });

    return ok(await Promise.all(updatedFiles.map(fileToAttachment)));
  } catch (error) {
    log.error("Failed to link files to message", { error });
    return err("UPLOAD_FAILED", "Failed to link files to message");
  }
}

/**
 * Get attachments for a message
 */
export async function getMessageAttachments(
  messageId: string,
): Promise<Attachment[]> {
  try {
    const messageFiles = await db.query.files.findMany({
      where: eq(files.messageId, messageId),
    });

    return Promise.all(messageFiles.map(fileToAttachment));
  } catch (error) {
    log.error("Failed to get message attachments", { error });
    return [];
  }
}

/**
 * Get attachments for multiple messages (batch operation to avoid N+1)
 */
export async function getAttachmentsForMessages(
  messageIds: string[],
): Promise<Map<string, Attachment[]>> {
  const result = new Map<string, Attachment[]>();

  if (messageIds.length === 0) {
    return result;
  }

  try {
    const messageFiles = await db.query.files.findMany({
      where: inArray(files.messageId, messageIds),
    });

    // Convert all files to attachments with authenticated proxy URLs
    const attachments = await Promise.all(messageFiles.map(fileToAttachment));

    // Group by message ID
    for (let i = 0; i < messageFiles.length; i++) {
      // eslint-disable-next-line security/detect-object-injection -- batch result array indexed by loop counter
      const file = messageFiles[i]!;
      if (!file.messageId) continue;
      const existing = result.get(file.messageId) || [];
      // eslint-disable-next-line security/detect-object-injection -- parallel array indexed by same loop counter
      existing.push(attachments[i]!);
      result.set(file.messageId, existing);
    }

    return result;
  } catch (error) {
    log.error("Failed to get attachments for messages", { error });
    return result;
  }
}

/**
 * Delete all file attachments for a message (S3 objects + DB records).
 * Called fire-and-forget when a message is deleted.
 */
export async function deleteMessageAttachments(
  messageId: string,
): Promise<void> {
  try {
    const messageFiles = await db.query.files.findMany({
      where: eq(files.messageId, messageId),
    });

    if (messageFiles.length === 0) return;

    // Delete S3 objects (main file + thumbnail)
    for (const file of messageFiles) {
      await deleteFromS3(file.s3Key);
      if (file.thumbnailKey) {
        await deleteFromS3(file.thumbnailKey);
      }
    }

    // Hard-delete DB records
    const fileIds = messageFiles.map((f) => f.id);
    await db.delete(files).where(inArray(files.id, fileIds));

    log.info("Deleted files for message", {
      count: messageFiles.length,
      messageId,
    });
  } catch (error) {
    log.error("File cleanup failed for message", { messageId, error });
  }
}
