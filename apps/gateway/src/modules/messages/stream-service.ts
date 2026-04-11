// Message streaming service
// Manages streaming lifecycle: start -> append -> end
// Uses Redis for stream state and in-memory timers for throttling

import { getRedis } from "@commune/utils/redis";
import { randomUUID } from "crypto";
import { db, messages } from "@commune/db";
import { eq } from "drizzle-orm";
import * as messageService from "./service";
import { publishMessageEvent } from "../../platform/pubsub";
import type { ComponentMessage } from "@commune/types";
import { validateComponents } from "./component-validation";

// Constants
const STREAM_TTL_SECONDS = 120;
const MAX_CONTENT_LENGTH = 16_000;
const MAX_STREAM_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const THROTTLE_INTERVAL_MS = 50;

// In-memory throttle timers (per stream)
const throttleTimers = new Map<string, NodeJS.Timeout>();
const pendingPublish = new Map<
  string,
  { serverId: string; channelId: string; messageId: string; content: string }
>();

// Lua script for atomic content append
// Returns: [newLength, newContent] or [-1] if key doesn't exist
const APPEND_CONTENT_LUA = `
local key = KEYS[1]
local chunk = ARGV[1]
local maxLen = tonumber(ARGV[2])
local now = ARGV[3]
local ttl = tonumber(ARGV[4])

local exists = redis.call('EXISTS', key)
if exists == 0 then
  return {-1, ''}
end

local current = redis.call('HGET', key, 'accumulatedContent') or ''
local newContent = current .. chunk
local newLen = #newContent

if newLen > maxLen then
  return {-2, ''}
end

redis.call('HSET', key, 'accumulatedContent', newContent, 'lastAppendAt', now)
redis.call('EXPIRE', key, ttl)

return {newLen, newContent}
`;

// Result types (match existing pattern)
export type StreamResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

/**
 * Start a new message stream.
 * Creates a real message in DB with empty content, stores stream state in Redis.
 */
export async function startStream(
  channelId: string,
  userId: string,
): Promise<StreamResult<{ streamId: string; messageId: string }>> {
  const redis = getRedis();

  // Check for existing active stream in this channel by this user
  const activeKey = `stream:active:${userId}:${channelId}`;
  const existingStreamId = await redis.get(activeKey);
  if (existingStreamId) {
    return {
      ok: false,
      error: {
        code: "STREAM_CONFLICT",
        message: "Already streaming in this channel",
      },
    };
  }

  // Create message in DB with empty content (reuses existing permission checks)
  const messageResult = await messageService.createMessage(
    channelId,
    userId,
    "",
  );
  if (!messageResult.ok) {
    return {
      ok: false,
      error: {
        code: messageResult.error.code,
        message: messageResult.error.message,
      },
    };
  }

  const message = messageResult.value;
  const streamId = randomUUID();

  // Get channel info for serverId
  const channelInfo = await messageService.getChannelInfo(channelId);
  if (!channelInfo.ok) {
    return { ok: false, error: channelInfo.error };
  }
  const { serverId } = channelInfo.value;

  // Store stream state in Redis hash
  const streamKey = `stream:${streamId}`;
  const now = Date.now();
  await redis.hset(streamKey, {
    userId,
    channelId,
    messageId: message.id,
    serverId,
    accumulatedContent: "",
    createdAt: String(now),
    lastAppendAt: String(now),
  });
  await redis.expire(streamKey, STREAM_TTL_SECONDS);

  // Set concurrent stream guard
  await redis.set(activeKey, streamId, "EX", STREAM_TTL_SECONDS);

  // Publish message:new with streaming flag
  await publishMessageEvent(serverId, {
    type: "message:new",
    channelId: message.channelId,
    message: {
      id: message.id,
      channelId: message.channelId,
      content: "",
      editedAt: null,
      createdAt: message.createdAt,
      author: message.author,
    },
    streaming: true,
  });

  return {
    ok: true,
    value: { streamId, messageId: message.id },
  };
}

/**
 * Append content to an active stream.
 * Validates ownership, atomically appends to Redis buffer, publishes throttled update.
 */
export async function appendToStream(
  streamId: string,
  userId: string,
  content: string,
): Promise<StreamResult<{ totalLength: number }>> {
  // Runtime type guard -- content comes from HTTP so could be anything at runtime
  if (typeof content !== "string") {
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "content must be a string" },
    };
  }

  const redis = getRedis();
  const streamKey = `stream:${streamId}`;

  // Get stream state for ownership and duration checks
  const streamData = await redis.hgetall(streamKey);
  if (!streamData || !streamData.userId) {
    return {
      ok: false,
      error: {
        code: "STREAM_NOT_FOUND",
        message: "Stream not found or expired",
      },
    };
  }

  // Validate ownership
  if (streamData.userId !== userId) {
    return {
      ok: false,
      error: { code: "STREAM_FORBIDDEN", message: "Not the stream owner" },
    };
  }

  // Check if the message was deleted during streaming
  if (streamData.messageId) {
    const msg = await db.query.messages.findFirst({
      where: eq(messages.id, streamData.messageId),
      columns: { deletedAt: true },
    });
    if (msg?.deletedAt) {
      // Clean up stream state
      const activeKey = `stream:active:${userId}:${streamData.channelId}`;
      await redis.del(streamKey, activeKey);
      return {
        ok: false,
        error: {
          code: "MESSAGE_DELETED",
          message: "Message was deleted during streaming",
        },
      };
    }
  }

  // Check stream duration
  const createdAt = parseInt(streamData.createdAt || "0", 10);
  if (Date.now() - createdAt > MAX_STREAM_DURATION_MS) {
    return {
      ok: false,
      error: {
        code: "STREAM_TIMEOUT",
        message: "Stream exceeded maximum duration (5 min)",
      },
    };
  }

  // Atomic content append via Lua script (prevents race condition between concurrent appends)
  const result = (await redis.eval(
    APPEND_CONTENT_LUA,
    1,
    streamKey,
    content,
    String(MAX_CONTENT_LENGTH),
    String(Date.now()),
    String(STREAM_TTL_SECONDS),
  )) as [number, string];

  const newLength = result[0];
  const newContent = result[1];

  if (newLength === -1) {
    return {
      ok: false,
      error: {
        code: "STREAM_NOT_FOUND",
        message: "Stream not found or expired",
      },
    };
  }

  if (newLength === -2) {
    return {
      ok: false,
      error: {
        code: "CONTENT_TOO_LONG",
        message: "Content exceeds maximum length (16,000 chars)",
      },
    };
  }

  // Refresh concurrent stream guard TTL
  const activeKey = `stream:active:${userId}:${streamData.channelId}`;
  await redis.expire(activeKey, STREAM_TTL_SECONDS);

  // Throttled pub/sub publish
  scheduleStreamingUpdate(streamId, {
    serverId: streamData.serverId!,
    channelId: streamData.channelId!,
    messageId: streamData.messageId!,
    content: newContent,
  });

  return {
    ok: true,
    value: { totalLength: newLength },
  };
}

/**
 * End a stream. Updates message in DB with final content, cleans up Redis.
 */
export async function endStream(
  streamId: string,
  userId: string,
  components?: ComponentMessage,
): Promise<StreamResult<{ messageId: string }>> {
  const redis = getRedis();
  const streamKey = `stream:${streamId}`;

  // Get stream state
  const streamData = await redis.hgetall(streamKey);
  if (!streamData || !streamData.userId) {
    return {
      ok: false,
      error: {
        code: "STREAM_NOT_FOUND",
        message: "Stream not found or expired",
      },
    };
  }

  // Validate ownership
  if (streamData.userId !== userId) {
    return {
      ok: false,
      error: { code: "STREAM_FORBIDDEN", message: "Not the stream owner" },
    };
  }

  const messageId = streamData.messageId!;
  const channelId = streamData.channelId!;

  // Check if the message was deleted during streaming
  const msg = await db.query.messages.findFirst({
    where: eq(messages.id, messageId),
    columns: { deletedAt: true },
  });
  if (msg?.deletedAt) {
    // Clean up stream state
    const activeKey = `stream:active:${userId}:${channelId}`;
    await redis.del(streamKey, activeKey);
    return {
      ok: false,
      error: {
        code: "MESSAGE_DELETED",
        message: "Message was deleted during streaming",
      },
    };
  }

  const finalContent = streamData.accumulatedContent || "";
  const serverId = streamData.serverId!;

  // GenUI: Validate components if present
  if (components) {
    const validation = validateComponents(components);
    if (!validation.ok) {
      return {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: `Invalid components: ${validation.errors[0]?.message}`,
        },
      };
    }
  }

  // Flush any pending throttled update immediately
  flushPendingUpdate(streamId);

  // Update message content directly in DB (no editedAt -- content was streamed, not edited)
  await db
    .update(messages)
    .set({
      content: finalContent || " ",
      ...(components ? { components } : {}),
    })
    .where(eq(messages.id, messageId));

  // Publish streaming end event
  await publishMessageEvent(serverId, {
    type: "message:streaming:end",
    channelId,
    messageId,
    finalContent,
    ...(components ? { components } : {}),
  });

  // Cleanup Redis
  const activeKey = `stream:active:${userId}:${channelId}`;
  await redis.del(streamKey);
  await redis.del(activeKey);

  return {
    ok: true,
    value: { messageId },
  };
}

/**
 * Schedule a throttled streaming update publish.
 * At most one publish per THROTTLE_INTERVAL_MS per stream.
 */
function scheduleStreamingUpdate(
  streamId: string,
  data: {
    serverId: string;
    channelId: string;
    messageId: string;
    content: string;
  },
): void {
  // Always store latest data
  pendingPublish.set(streamId, data);

  // If no timer running, start one
  if (!throttleTimers.has(streamId)) {
    // Publish immediately for the first append
    flushPendingUpdate(streamId);

    // Then set up throttle timer for subsequent appends
    const timer = setInterval(() => {
      const pending = pendingPublish.get(streamId);
      if (pending) {
        publishMessageEvent(pending.serverId, {
          type: "message:streaming:update",
          channelId: pending.channelId,
          messageId: pending.messageId,
          content: pending.content,
        });
        pendingPublish.delete(streamId);
      } else {
        // No more pending updates, clear timer
        clearInterval(timer);
        throttleTimers.delete(streamId);
      }
    }, THROTTLE_INTERVAL_MS);

    throttleTimers.set(streamId, timer);
  }
}

/**
 * Flush any pending throttled update immediately (used on stream end).
 */
function flushPendingUpdate(streamId: string): void {
  const pending = pendingPublish.get(streamId);
  if (pending) {
    publishMessageEvent(pending.serverId, {
      type: "message:streaming:update",
      channelId: pending.channelId,
      messageId: pending.messageId,
      content: pending.content,
    });
    pendingPublish.delete(streamId);
  }

  // Clear the throttle timer
  const timer = throttleTimers.get(streamId);
  if (timer) {
    clearInterval(timer);
    throttleTimers.delete(streamId);
  }
}
