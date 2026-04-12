// File upload API routes (F009)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "@commune/utils";

import {
  uploadFileToChannel,
  getFile,
  getFileWithKey,
  deleteFileRecord,
} from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import { getFileContent } from "../../platform/s3";

// Schema for upload request params
const uploadParamsSchema = z.object({
  channelId: z.string().uuid(),
});

// Note: Internal file endpoints are in internal-routes.ts (no auth)

const fileRoutes = new Hono()
  // ============ Public endpoints (require authentication) ============
  .use("/channels/*", authMiddleware)
  .use("/files/:fileId", authMiddleware)
  .use("/files/:fileId/*", authMiddleware)

  // ============ File routes ============

  /**
   * Upload a file to a channel. Requires ATTACH_FILES permission in the channel's server.
   * Validates file type and size, uploads to S3, generates thumbnails for images,
   * and creates a database record. Returns the file as an Attachment.
   * @param {string} params.channelId - The channel to upload to
   * @param {File} body.file - Multipart file upload
   * @returns {201} { file: Attachment } with URL, dimensions, and thumbnail for images
   * @throws {400} INVALID_INPUT (no file) | INVALID_TYPE (unsupported type)
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED (no ATTACH_FILES)
   * @throws {404} CHANNEL_NOT_FOUND
   * @throws {413} FILE_TOO_LARGE
   * @throws {500} UPLOAD_FAILED
   */
  .post(
    "/channels/:channelId/files",
    zValidator("param", uploadParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { channelId } = c.req.valid("param");

      // Rate limit file uploads
      const rl = await checkRateLimitGeneric(
        userId,
        "fileUpload",
        RATE_LIMITS.fileUpload,
      );
      if (!rl.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message: "Too many uploads. Try again shortly.",
          },
          429,
        );
      }

      // Parse multipart form data
      const formData = await c.req.formData();
      const file = formData.get("file");

      if (!file || !(file instanceof File)) {
        return c.json(
          { code: "INVALID_INPUT", message: "No file provided" },
          400,
        );
      }

      const result = await uploadFileToChannel(channelId, userId, file);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ file: result.value }, 201);
    },
  )

  /**
   * Get file metadata and URL by ID. Checks server membership for channel-linked files.
   * @param {string} params.fileId - The file ID
   * @returns {200} { file: Attachment } with URL, dimensions, and optional thumbnail
   * @throws {403} NOT_MEMBER - User is not a member of the file's server
   * @throws {404} FILE_NOT_FOUND
   */
  .get("/files/:fileId", async (c) => {
    const userId = c.get("userId");
    const fileId = c.req.param("fileId");

    const result = await getFile(fileId, userId);

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ file: result.value });
  })

  /**
   * Stream file content from S3. Used for in-app previews (e.g., markdown files).
   * Proxies the S3 object through the gateway to avoid CORS issues.
   * @param {string} params.fileId - The file ID
   * @returns {200} File content with appropriate Content-Type
   * @throws {403} NOT_MEMBER
   * @throws {404} FILE_NOT_FOUND
   */
  .get("/files/:fileId/content", async (c) => {
    const userId = c.get("userId");
    const fileId = c.req.param("fileId");

    const result = await getFileWithKey(fileId, userId);
    if (!result.ok) return serviceError(c, result.error);

    const { s3Key, contentType, filename } = result.value;
    const content = await getFileContent(s3Key);
    if (!content) {
      return c.json(
        { code: "FILE_NOT_FOUND", message: "File content not found" },
        404,
      );
    }

    c.header("Content-Type", contentType);
    c.header(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    c.header("Cache-Control", "private, max-age=3600");
    return c.body(content.body);
  })

  /**
   * Stream thumbnail content from S3 through the gateway.
   * Used for private image previews while keeping S3 internal-only.
   * @param {string} params.fileId - The file ID
   * @returns {200} Thumbnail content with appropriate Content-Type
   * @throws {403} NOT_MEMBER
   * @throws {404} FILE_NOT_FOUND
   */
  .get("/files/:fileId/thumbnail", async (c) => {
    const userId = c.get("userId");
    const fileId = c.req.param("fileId");

    const result = await getFileWithKey(fileId, userId);
    if (!result.ok) return serviceError(c, result.error);

    const { thumbnailKey, filename } = result.value;
    if (!thumbnailKey) {
      return c.json(
        { code: "FILE_NOT_FOUND", message: "Thumbnail not found" },
        404,
      );
    }

    const content = await getFileContent(thumbnailKey);
    if (!content) {
      return c.json(
        { code: "FILE_NOT_FOUND", message: "Thumbnail content not found" },
        404,
      );
    }

    c.header("Content-Type", content.contentType || "image/jpeg");
    c.header(
      "Content-Disposition",
      `inline; filename*=UTF-8''thumb-${encodeURIComponent(filename)}`,
    );
    c.header("Cache-Control", "private, max-age=3600");
    return c.body(content.body);
  })

  /**
   * Delete a file. Only the file owner can delete, or a user with MANAGE_MESSAGES
   * permission in the file's server. Deletes S3 objects (file + thumbnail) and DB record.
   * @param {string} params.fileId - The file ID
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED | NOT_OWNER
   * @throws {404} FILE_NOT_FOUND
   */
  .delete("/files/:fileId", async (c) => {
    const userId = c.get("userId");
    const fileId = c.req.param("fileId");

    const result = await deleteFileRecord(fileId, userId);

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ success: true });
  });

export { fileRoutes };
