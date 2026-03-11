// File upload business logic (F009)

import { db, files, channels, messages, isNotNull } from "@commune/db";
import type { FileRecord } from "@commune/db";
import type { Attachment } from "@commune/types";
import { eq, and, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  checkAttachFilesPermission,
  checkMembership,
  checkManageMessagesPermission,
} from "../../platform/permissions";
import {
  uploadFile as uploadToS3,
  deleteFile as deleteFromS3,
  getFileUrl,
  MAX_FILE_SIZE,
  ALLOWED_FILE_TYPES,
  UploadError,
} from "../../platform/s3";
import {
  isImage,
  getImageDimensions,
  generateThumbnail,
} from "../../platform/image";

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
  if (ext && EXTENSION_TO_MIME[ext]) {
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

export interface FileError {
  code: FileErrorCode;
  message: string;
}

export type FileResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: FileError };

/**
 * Get channel with server info
 */
async function getChannelWithServer(
  channelId: string,
): Promise<FileResult<{ channelId: string; serverId: string }>> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  return {
    ok: true,
    value: { channelId: channel.id, serverId: channel.serverId },
  };
}

/**
 * Convert file record to public attachment type
 */
function fileToAttachment(file: FileRecord): Attachment {
  return {
    id: file.id,
    filename: file.filename,
    size: file.size,
    url: getFileUrl(file.s3Key),
    contentType: file.contentType,
    width: file.width ?? undefined,
    height: file.height ?? undefined,
    thumbnailUrl: file.thumbnailKey ? getFileUrl(file.thumbnailKey) : undefined,
  };
}

/**
 * Validate file type and size
 */
function validateFile(file: File): FileResult<true> {
  // Check file size
  if (file.size > MAX_FILE_SIZE) {
    return {
      ok: false,
      error: {
        code: "FILE_TOO_LARGE",
        message: `File must be under ${MAX_FILE_SIZE / (1024 * 1024)}MB`,
      },
    };
  }

  // Check file type (fall back to extension for parser-reported generic/unsupported types)
  const mimeType = getEffectiveMimeType(file);
  if (!ALLOWED_FILE_TYPES.includes(mimeType)) {
    return {
      ok: false,
      error: {
        code: "INVALID_TYPE",
        message:
          "Unsupported file type. Allowed: images (png, jpg, gif, webp), documents (pdf, txt, md, json, jsonl, yaml, xml), archives (zip)",
      },
    };
  }

  return { ok: true, value: true };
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
      return {
        ok: false,
        error: { code: permCheck.error.code, message: permCheck.error.message },
      };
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
      return {
        ok: false,
        error: {
          code: "UPLOAD_FAILED",
          message: "Failed to create file record",
        },
      };
    }

    return { ok: true, value: fileToAttachment(fileRecord) };
  } catch (error) {
    console.error("Failed to upload file:", error);
    if (error instanceof UploadError) {
      return {
        ok: false,
        error: { code: error.code as FileErrorCode, message: error.message },
      };
    }
    return {
      ok: false,
      error: { code: "UPLOAD_FAILED", message: "Failed to upload file" },
    };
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
      return {
        ok: false,
        error: { code: "FILE_NOT_FOUND", message: "File not found" },
      };
    }

    // If file has a channel, check membership
    if (file.channelId) {
      const channelResult = await getChannelWithServer(file.channelId);
      if (!channelResult.ok) return channelResult;

      const memberCheck = await checkMembership(
        userId,
        channelResult.value.serverId,
      );
      if (!memberCheck.ok) {
        return {
          ok: false,
          error: {
            code: memberCheck.error.code,
            message: memberCheck.error.message,
          },
        };
      }
    }

    return { ok: true, value: fileToAttachment(file) };
  } catch (error) {
    console.error("Failed to get file:", error);
    return {
      ok: false,
      error: { code: "FILE_NOT_FOUND", message: "Failed to fetch file" },
    };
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
      return {
        ok: false,
        error: { code: "FILE_NOT_FOUND", message: "File not found" },
      };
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
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              message:
                "You can only delete your own files or need MANAGE_MESSAGES permission",
            },
          };
        }
      } else {
        return {
          ok: false,
          error: {
            code: "NOT_OWNER",
            message: "You can only delete your own files",
          },
        };
      }
    }

    // Delete from S3
    await deleteFromS3(file.s3Key);
    if (file.thumbnailKey) {
      await deleteFromS3(file.thumbnailKey);
    }

    // Delete database record
    await db.delete(files).where(eq(files.id, fileId));

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to delete file:", error);
    return {
      ok: false,
      error: { code: "FILE_NOT_FOUND", message: "Failed to delete file" },
    };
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
    return { ok: true, value: [] };
  }

  try {
    // Update files with message ID
    await db.update(files).set({ messageId }).where(inArray(files.id, fileIds));

    // Fetch updated files
    const updatedFiles = await db.query.files.findMany({
      where: inArray(files.id, fileIds),
    });

    return {
      ok: true,
      value: updatedFiles.map(fileToAttachment),
    };
  } catch (error) {
    console.error("Failed to link files to message:", error);
    return {
      ok: false,
      error: {
        code: "UPLOAD_FAILED",
        message: "Failed to link files to message",
      },
    };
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

    return messageFiles.map(fileToAttachment);
  } catch (error) {
    console.error("Failed to get message attachments:", error);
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

    // Group by message ID
    for (const file of messageFiles) {
      if (!file.messageId) continue;
      const existing = result.get(file.messageId) || [];
      existing.push(fileToAttachment(file));
      result.set(file.messageId, existing);
    }

    return result;
  } catch (error) {
    console.error("Failed to get attachments for messages:", error);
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

    console.log(
      `[FileCleanup] Deleted ${messageFiles.length} files for message ${messageId}`,
    );
  } catch (error) {
    console.error(`[FileCleanup] Failed for message ${messageId}:`, error);
  }
}
