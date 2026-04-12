// Soundboard API routes (F027)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "@commune/utils";
import { SOUNDBOARD_LIMITS } from "@commune/types";

import {
  uploadSound,
  getSounds,
  getSound,
  getSoundContent,
  deleteSound,
  updateSound,
  recordPlayback,
  addFavorite,
  removeFavorite,
  getFavorites,
} from "./service";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";
import { getFileContent } from "../../platform/s3";

// Schema validators
const serverParamsSchema = z.object({
  serverId: z.string().uuid(),
});

const soundParamsSchema = z.object({
  soundId: z.string().uuid(),
});

const uploadBodySchema = z.object({
  name: z.string().min(1).max(SOUNDBOARD_LIMITS.MAX_NAME_LENGTH),
});

const updateBodySchema = z.object({
  name: z.string().min(1).max(SOUNDBOARD_LIMITS.MAX_NAME_LENGTH).optional(),
  volume: z.number().min(0).max(100).optional(),
});

const soundboardRoutes = new Hono()
  // All soundboard endpoints require authentication
  .use("/*", authMiddleware)

  // ============ Sound Management Routes ============

  /**
   * Upload a new sound to a server's soundboard.
   * Accepts multipart form data with an audio file and name.
   * Requires MANAGE_SOUNDBOARD permission. Validates audio format and duration.
   * @param {string} param.serverId - Server ID
   * @param {File} formData.file - Audio file (mp3, ogg, wav, etc.)
   * @param {string} formData.name - Display name for the sound
   * @returns {201} { sound: ServerSoundWithUrl }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SERVER_NOT_FOUND
   * @throws {400} INVALID_INPUT | INVALID_AUDIO | DURATION_TOO_LONG | INVALID_TYPE | NAME_EXISTS
   * @throws {413} FILE_TOO_LARGE
   */
  .post(
    "/servers/:serverId/sounds",
    zValidator("param", serverParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { serverId } = c.req.valid("param");

      // Parse multipart form data
      const formData = await c.req.formData();
      const file = formData.get("file");
      const name = formData.get("name");

      if (!file || !(file instanceof File)) {
        return c.json(
          { code: "INVALID_INPUT", message: "No audio file provided" },
          400,
        );
      }

      if (!name || typeof name !== "string") {
        return c.json(
          { code: "INVALID_INPUT", message: "Sound name is required" },
          400,
        );
      }

      // Validate name length
      if (name.length > SOUNDBOARD_LIMITS.MAX_NAME_LENGTH) {
        return c.json(
          {
            code: "INVALID_INPUT",
            message: `Sound name must be at most ${SOUNDBOARD_LIMITS.MAX_NAME_LENGTH} characters`,
          },
          400,
        );
      }

      const result = await uploadSound(serverId, userId, file, name);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ sound: result.value }, 201);
    },
  )

  /**
   * List all sounds in a server's soundboard, ordered by play count then creation date.
   * Requires USE_SOUNDBOARD permission.
   * @param {string} param.serverId - Server ID
   * @returns {200} { sounds: ServerSoundWithUrl[] }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   */
  .get(
    "/servers/:serverId/sounds",
    zValidator("param", serverParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { serverId } = c.req.valid("param");

      const result = await getSounds(serverId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ sounds: result.value });
    },
  )

  /**
   * Get a single sound by ID, including its playback URL.
   * Requires USE_SOUNDBOARD permission on the sound's server.
   * @param {string} param.soundId - Sound ID
   * @returns {200} { sound: ServerSoundWithUrl }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SOUND_NOT_FOUND
   */
  .get(
    "/sounds/:soundId",
    zValidator("param", soundParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");

      const result = await getSound(soundId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ sound: result.value });
    },
  )

  /**
   * Stream sound content from S3 through the gateway.
   * Requires USE_SOUNDBOARD permission on the sound's server.
   * @param {string} param.soundId - Sound ID
   * @returns {200} Sound content with appropriate Content-Type
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SOUND_NOT_FOUND
   */
  .get(
    "/sounds/:soundId/content",
    zValidator("param", soundParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");

      const result = await getSoundContent(soundId, userId);
      if (!result.ok) return serviceError(c, result.error);

      const { s3Key, contentType, filename } = result.value;
      const content = await getFileContent(s3Key);
      if (!content) {
        return c.json(
          { code: "SOUND_NOT_FOUND", message: "Sound content not found" },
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
    },
  )

  /**
   * Update sound metadata (name and/or volume).
   * Requires MANAGE_SOUNDBOARD permission. Name must be unique within the server.
   * @param {string} param.soundId - Sound ID
   * @param {string} [body.name] - New display name
   * @param {number} [body.volume] - Playback volume (0-100)
   * @returns {200} { sound: ServerSoundWithUrl }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SOUND_NOT_FOUND
   * @throws {400} NAME_EXISTS | INVALID_AUDIO (invalid volume)
   */
  .patch(
    "/sounds/:soundId",
    zValidator("param", soundParamsSchema),
    zValidator("json", updateBodySchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");
      const updates = c.req.valid("json");

      const result = await updateSound(soundId, userId, updates);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ sound: result.value });
    },
  )

  /**
   * Delete a sound from the soundboard. Removes from S3 and database.
   * The uploader can delete their own sounds; otherwise MANAGE_SOUNDBOARD is required.
   * @param {string} param.soundId - Sound ID
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SOUND_NOT_FOUND
   */
  .delete(
    "/sounds/:soundId",
    zValidator("param", soundParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");

      const result = await deleteSound(soundId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ success: true });
    },
  )

  /**
   * Record a sound playback, incrementing its play count.
   * Call this when the client plays a sound. Requires USE_SOUNDBOARD permission.
   * @param {string} param.soundId - Sound ID
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SOUND_NOT_FOUND
   */
  .post(
    "/sounds/:soundId/play",
    zValidator("param", soundParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");

      const result = await recordPlayback(soundId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ success: true });
    },
  )

  // ============ Favorites Routes ============

  /**
   * Get the authenticated user's favorite sound IDs for a server.
   * Requires USE_SOUNDBOARD permission.
   * @param {string} param.serverId - Server ID
   * @returns {200} { favoriteIds: string[] }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   */
  .get(
    "/servers/:serverId/sounds/favorites",
    zValidator("param", serverParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { serverId } = c.req.valid("param");

      const result = await getFavorites(serverId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ favoriteIds: result.value });
    },
  )

  /**
   * Add a sound to the authenticated user's favorites.
   * Idempotent -- adding the same sound twice is a no-op.
   * Requires USE_SOUNDBOARD permission on the sound's server.
   * @param {string} param.soundId - Sound ID
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER | PERMISSION_DENIED
   * @throws {404} SOUND_NOT_FOUND
   */
  .post(
    "/sounds/:soundId/favorite",
    zValidator("param", soundParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");

      const result = await addFavorite(soundId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ success: true });
    },
  )

  /**
   * Remove a sound from the authenticated user's favorites.
   * Idempotent -- removing a non-favorited sound is a no-op.
   * @param {string} param.soundId - Sound ID
   * @returns {200} { success: true }
   */
  .delete(
    "/sounds/:soundId/favorite",
    zValidator("param", soundParamsSchema),
    async (c) => {
      const userId = c.get("userId");
      const { soundId } = c.req.valid("param");

      const result = await removeFavorite(soundId, userId);

      if (!result.ok) return serviceError(c, result.error);

      return c.json({ success: true });
    },
  );

export { soundboardRoutes };
