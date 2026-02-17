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
} from "../services/presence-service";
import { publishPresenceEvent } from "../lib/pubsub";
import { authMiddleware } from "../middleware/auth-middleware";

const presenceRoutes = new Hono();

// All presence routes require authentication
presenceRoutes.use("*", authMiddleware);

function offlinePresenceResponse() {
  return {
    status: "offline" as PresenceStatus,
    customStatus: null,
    lastSeen: null,
  };
}

// GET /api/v1/users/@me/presence - Get current user's presence
presenceRoutes.get("/users/@me/presence", async (c) => {
  const userId = c.get("userId");

  const presence = await getPresence(userId);

  if (!presence) {
    // User is offline / no presence data
    return c.json(offlinePresenceResponse());
  }

  return c.json(presence);
});

// PATCH /api/v1/users/@me/presence - Update current user's presence
presenceRoutes.patch(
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
      const { code, message } = result.error;
      return c.json({ code, message }, 400);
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
);

// GET /api/v1/users/:userId/presence - Get another user's presence
presenceRoutes.get("/users/:userId/presence", async (c) => {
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

  let canView = false;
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
});

// POST /api/v1/users/presence/batch - Get presence for multiple users
presenceRoutes.post(
  "/users/presence/batch",
  zValidator("json", batchPresenceSchema),
  async (c) => {
    const requestingUserId = c.get("userId");
    const { userIds } = c.req.valid("json");
    const uniqueUserIds = Array.from(new Set(userIds));

    // Preload user visibility for all targets.
    const visibilityByUserId = await getUsersPresenceVisibility(uniqueUserIds);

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
      result[userId] = presence ?? offlinePresenceResponse();
    }

    return c.json(result);
  },
);

export { presenceRoutes };
