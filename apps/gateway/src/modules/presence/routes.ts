// Presence API routes (F008)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { updatePresenceSchema, batchPresenceSchema } from "@commune/utils";
import type { PresenceStatus } from "@commune/types";

import {
  getPresence,
  getUsersPresence,
  updateStatus,
  getUserServerIds,
  getAllowedPresenceViewerIds,
  getUsersPresenceVisibility,
  getSharedServerUserIdsForRequester,
  getDirectDmUserIdsForRequester,
} from "./service";
import { publishPresenceEvent } from "../../platform/pubsub";
import { authMiddleware } from "../../platform/auth-middleware";
import { serviceError } from "../../platform/route-helpers";

function offlinePresenceResponse() {
  return {
    status: "offline" as PresenceStatus,
    customStatus: null,
    lastSeen: null,
  };
}

const presenceRoutes = new Hono()
  // All presence routes require authentication
  .use("*", authMiddleware)

  /**
   * Get the authenticated user's own presence status from Redis.
   * Returns offline status if no presence data exists.
   * @returns {200} PresenceData { status, customStatus, lastSeen, connectedAt, activity }
   */
  .get("/users/@me/presence", async (c) => {
    const userId = c.get("userId");

    const presence = await getPresence(userId);

    if (!presence) {
      // User is offline / no presence data
      return c.json(offlinePresenceResponse());
    }

    return c.json(presence);
  })

  /**
   * Update the authenticated user's presence status and/or custom status text.
   * Persists custom status to the database and updates Redis. Broadcasts a
   * presence:update event to all servers the user belongs to, respecting
   * the user's privacy visibility settings.
   * @param {string} body.status - Presence status: online | idle | dnd | offline
   * @param {string|null} body.customStatus - Custom status text (max 128 chars), or null to clear
   * @returns {200} Updated PresenceData
   * @throws {400} INVALID_REQUEST (no fields provided) | CUSTOM_STATUS_TOO_LONG
   */
  .patch(
    "/users/@me/presence",
    zValidator("json", updatePresenceSchema),
    async (c) => {
      const userId = c.get("userId");
      const { status, customStatus } = c.req.valid("json");

      // At least one field must be provided
      if (status === undefined && customStatus === undefined) {
        return c.json(
          {
            code: "INVALID_REQUEST",
            message:
              "At least one field (status or customStatus) must be provided",
          },
          400,
        );
      }

      // Update presence
      const result = await updateStatus(
        userId,
        status ?? "online", // Default to online if not specified
        customStatus,
      );

      if (!result.ok) {
        return serviceError(c, result.error);
      }

      // Broadcast presence update to all servers user belongs to
      const serverIds = await getUserServerIds(userId);
      if (serverIds.length > 0) {
        const allowedUserIds = await getAllowedPresenceViewerIds(userId);
        await publishPresenceEvent(serverIds, {
          type: "presence:update",
          userId,
          status: result.value.status,
          allowedUserIds,
          customStatus: result.value.customStatus,
          activity: result.value.activity,
        });
      }

      return c.json(result.value);
    },
  )

  /**
   * Get another user's presence status. Respects the target user's privacy
   * visibility settings: "everyone" requires a shared server, "friends" requires
   * a direct DM, "nobody" always returns offline. Always allows viewing own presence.
   * @param {string} params.userId - The target user's ID
   * @returns {200} PresenceData (returns offline if not visible)
   */
  .get("/users/:userId/presence", async (c) => {
    const requestingUserId = c.get("userId");
    const targetUserId = c.req.param("userId");

    // Always allow viewing own presence.
    if (requestingUserId === targetUserId) {
      const ownPresence = await getPresence(targetUserId);
      return c.json(ownPresence ?? offlinePresenceResponse());
    }

    const visibilityMap = await getUsersPresenceVisibility([targetUserId]);
    const visibility = visibilityMap.get(targetUserId) ?? "everyone";
    const sharedUsers = await getSharedServerUserIdsForRequester(
      requestingUserId,
      [targetUserId],
    );

    let canView: boolean;
    if (visibility === "everyone") {
      canView = sharedUsers.has(targetUserId);
    } else if (visibility === "friends") {
      const directDmUsers = await getDirectDmUserIdsForRequester(
        requestingUserId,
        [targetUserId],
      );
      canView = directDmUsers.has(targetUserId);
    } else {
      canView = false;
    }

    if (!canView) {
      return c.json(offlinePresenceResponse());
    }

    const presence = await getPresence(targetUserId);

    if (!presence) {
      return c.json(offlinePresenceResponse());
    }

    return c.json(presence);
  })

  /**
   * Get presence for multiple users in a single batch request. Respects each
   * target user's privacy visibility settings. Uses pipeline Redis fetching
   * for efficiency. Returns offline for users who are not visible.
   * @param {string[]} body.userIds - Array of user IDs to query
   * @returns {200} Record<userId, PresenceData> - Map of user IDs to presence data
   */
  .post(
    "/users/presence/batch",
    zValidator("json", batchPresenceSchema),
    async (c) => {
      const requestingUserId = c.get("userId");
      const { userIds } = c.req.valid("json");
      const uniqueUserIds = Array.from(new Set(userIds));

      // Preload user visibility for all targets.
      const visibilityByUserId =
        await getUsersPresenceVisibility(uniqueUserIds);

      // Shared-server visibility scope for "everyone".
      const sharedServerUserIds = await getSharedServerUserIdsForRequester(
        requestingUserId,
        uniqueUserIds,
      );

      // Only check DM relations for users that require "friends" visibility.
      const friendOnlyTargets = uniqueUserIds.filter(
        (id) => visibilityByUserId.get(id) === "friends",
      );
      const directDmUserIds =
        friendOnlyTargets.length > 0
          ? await getDirectDmUserIdsForRequester(
              requestingUserId,
              friendOnlyTargets,
            )
          : new Set<string>();

      const allowedUserIds: string[] = [];
      for (const targetUserId of uniqueUserIds) {
        if (targetUserId === requestingUserId) {
          allowedUserIds.push(targetUserId);
          continue;
        }

        const visibility = visibilityByUserId.get(targetUserId) ?? "everyone";
        if (visibility === "nobody") {
          continue;
        }
        if (visibility === "friends") {
          if (directDmUserIds.has(targetUserId)) {
            allowedUserIds.push(targetUserId);
          }
          continue;
        }
        if (sharedServerUserIds.has(targetUserId)) {
          allowedUserIds.push(targetUserId);
        }
      }

      // Get presence only for allowed users.
      const presenceMap = await getUsersPresence(allowedUserIds);

      // Convert Map to object for JSON response
      const result: Record<string, unknown> = {};
      for (const userId of userIds) {
        const presence = presenceMap.get(userId);
        // eslint-disable-next-line security/detect-object-injection -- fresh Record built by iteration over validated userId strings
        result[userId] = presence ?? offlinePresenceResponse();
      }

      return c.json(result);
    },
  );

export { presenceRoutes };
