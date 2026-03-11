// Presence WebSocket handlers (F008)

import type { PresenceStatus } from "@commune/types";
import {
  setOnline,
  setOffline,
  updateStatus,
  recordActivity,
  getUserServerIds,
  getAllowedPresenceViewerIds,
} from "../modules/presence/service";
import {
  publishPresenceEvent,
  type PresenceUpdateEvent,
} from "../platform/pubsub";

// Payload types
export interface PresenceUpdatePayload {
  type: "presence:update";
  status: PresenceStatus;
  customStatus?: string;
}

// Response types
interface PresenceUpdateResponse {
  type: "presence:updated";
  status: PresenceStatus;
  customStatus?: string;
}

interface PresenceErrorResponse {
  type: "error";
  code: string;
  message: string;
}

/**
 * Handle user going online (WebSocket connection opened)
 */
export async function handlePresenceOnline(userId: string): Promise<void> {
  // Set online in Redis
  await setOnline(userId);

  // Get user's servers and broadcast presence update
  const serverIds = await getUserServerIds(userId);
  if (serverIds.length > 0) {
    const allowedUserIds = await getAllowedPresenceViewerIds(userId);
    await publishPresenceEvent(serverIds, {
      type: "presence:update",
      userId,
      status: "online",
      allowedUserIds,
    });
  }
}

/**
 * Handle user going offline (WebSocket connection closed)
 */
export async function handlePresenceOffline(userId: string): Promise<void> {
  // Get user's servers for broadcasting (before setting offline)
  const serverIds = await getUserServerIds(userId);

  // Set offline in Redis
  await setOffline(userId);

  // Broadcast presence update
  if (serverIds.length > 0) {
    const allowedUserIds = await getAllowedPresenceViewerIds(userId);
    await publishPresenceEvent(serverIds, {
      type: "presence:update",
      userId,
      status: "offline",
      allowedUserIds,
    });
  }
}

/**
 * Handle presence:update WebSocket event (manual status change)
 */
export async function handlePresenceUpdate(
  userId: string,
  payload: PresenceUpdatePayload,
): Promise<PresenceUpdateResponse | PresenceErrorResponse> {
  const { status, customStatus } = payload;

  // Validate status
  if (!["online", "idle", "dnd", "offline"].includes(status)) {
    return {
      type: "error",
      code: "INVALID_STATUS",
      message: "Invalid status. Must be: online, idle, dnd, or offline",
    };
  }

  // Validate custom status length
  if (customStatus && customStatus.length > 128) {
    return {
      type: "error",
      code: "CUSTOM_STATUS_TOO_LONG",
      message: "Custom status must be at most 128 characters",
    };
  }

  // Update presence
  const result = await updateStatus(userId, status, customStatus);

  if (!result.ok) {
    return {
      type: "error",
      code: result.error.code,
      message: result.error.message,
    };
  }

  // Broadcast to all servers
  const serverIds = await getUserServerIds(userId);
  if (serverIds.length > 0) {
    const allowedUserIds = await getAllowedPresenceViewerIds(userId);
    const event: PresenceUpdateEvent = {
      type: "presence:update",
      userId,
      status: result.value.status,
      allowedUserIds,
    };

    if (result.value.customStatus) {
      event.customStatus = result.value.customStatus;
    }

    if (result.value.activity) {
      event.activity = result.value.activity;
    }

    await publishPresenceEvent(serverIds, event);
  }

  return {
    type: "presence:updated",
    status: result.value.status,
    customStatus: result.value.customStatus,
  };
}

/**
 * Record user activity (called on any WebSocket message)
 * This prevents idle transition
 */
export async function handleActivityRecord(userId: string): Promise<void> {
  const { becameOnline } = await recordActivity(userId);

  if (!becameOnline) {
    return;
  }

  const serverIds = await getUserServerIds(userId);
  if (serverIds.length > 0) {
    const allowedUserIds = await getAllowedPresenceViewerIds(userId);
    await publishPresenceEvent(serverIds, {
      type: "presence:update",
      userId,
      status: "online",
      allowedUserIds,
    });
  }
}
