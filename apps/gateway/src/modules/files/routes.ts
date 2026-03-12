// File upload API routes (F009)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "@commune/utils";

import { uploadFileToChannel, getFile, deleteFileRecord } from "./service";
import { authMiddleware } from "../../platform/auth-middleware";

// Schema for upload request params
const uploadParamsSchema = z.object({
  channelId: z.string().uuid(),
});

// Note: Internal file endpoints are in internal-routes.ts (no auth)

const fileRoutes = new Hono()
  // ============ Public endpoints (require authentication) ============
  .use("/channels/*", authMiddleware)
  .use("/files/:fileId", authMiddleware)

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

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : code === "CHANNEL_NOT_FOUND"
                ? 404
                : code === "FILE_TOO_LARGE"
                  ? 413
                  : code === "INVALID_TYPE"
                    ? 400
                    : 500;
        return c.json({ code, message }, status);
      }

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

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER" ? 403 : code === "FILE_NOT_FOUND" ? 404 : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ file: result.value });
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

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_MEMBER"
          ? 403
          : code === "PERMISSION_DENIED"
            ? 403
            : code === "NOT_OWNER"
              ? 403
              : code === "FILE_NOT_FOUND"
                ? 404
                : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  });

export { fileRoutes };
