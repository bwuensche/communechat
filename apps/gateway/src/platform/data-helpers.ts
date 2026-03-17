// Shared data-fetching and permission-check helpers
// Replaces per-module getMessageWithChannel, getChannelWithServer, checkChannelPerm

import { db, messages, channels } from "@commune/db";
import type { MessageRecord } from "@commune/db";
import { eq } from "drizzle-orm";
import { checkChannelPermission, checkMembership } from "./permissions";
import type { Result } from "./result";
import { ok, err } from "./result";

/**
 * Fetch a message with its channel and server info.
 * Does NOT check deletedAt — callers handle that per their own semantics.
 */
export async function getMessageWithChannel(
  messageId: string,
): Promise<
  Result<
    { message: MessageRecord; channelId: string; serverId: string },
    "MESSAGE_NOT_FOUND"
  >
> {
  const rows = await db
    .select({ message: messages, channel: channels })
    .from(messages)
    .innerJoin(channels, eq(messages.channelId, channels.id))
    .where(eq(messages.id, messageId))
    .limit(1);

  const record = rows[0];
  if (!record) {
    return err("MESSAGE_NOT_FOUND", "Message not found");
  }

  return ok({
    message: record.message,
    channelId: record.channel.id,
    serverId: record.channel.serverId,
  });
}

// ARCH-008: LRU cache for channel-to-server mapping.
// This mapping is effectively immutable (channels don't change servers).
// 5-minute TTL, max 10,000 entries.
const CHANNEL_SERVER_CACHE_TTL_MS = 5 * 60 * 1000;
const CHANNEL_SERVER_CACHE_MAX = 10_000;

interface ChannelServerCacheEntry {
  serverId: string;
  expiresAt: number;
}

const channelServerCache = new Map<string, ChannelServerCacheEntry>();

/**
 * Evict oldest entries when cache exceeds max size.
 */
function evictChannelServerCache(): void {
  if (channelServerCache.size <= CHANNEL_SERVER_CACHE_MAX) return;
  // Delete the first (oldest inserted) entry
  const firstKey = channelServerCache.keys().next().value;
  if (firstKey) channelServerCache.delete(firstKey);
}

/**
 * Invalidate channel-server cache entry. Call on channel delete.
 */
export function invalidateChannelServerCache(channelId?: string): void {
  if (channelId) {
    channelServerCache.delete(channelId);
  } else {
    channelServerCache.clear();
  }
}

/**
 * Fetch a channel with its server ID.
 * ARCH-008: Results are cached for 5 minutes since channel-server
 * mapping is immutable during a channel's lifetime.
 */
export async function getChannelWithServer(
  channelId: string,
): Promise<
  Result<{ channelId: string; serverId: string }, "CHANNEL_NOT_FOUND">
> {
  const now = Date.now();
  const cached = channelServerCache.get(channelId);
  if (cached && cached.expiresAt > now) {
    return ok({ channelId, serverId: cached.serverId });
  }

  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  channelServerCache.set(channelId, {
    serverId: channel.serverId,
    expiresAt: now + CHANNEL_SERVER_CACHE_TTL_MS,
  });
  evictChannelServerCache();

  return ok({ channelId: channel.id, serverId: channel.serverId });
}

/**
 * Check channel-level permission, returning a generic Result.
 * Replaces per-module checkChannelPerm wrappers that just converted PermissionResult → ModuleResult.
 */
export async function checkChannelPerm(
  userId: string,
  channelId: string,
  required: bigint,
  errorMessage: string,
): Promise<Result<true, "NOT_MEMBER" | "PERMISSION_DENIED">> {
  const result = await checkChannelPermission(
    userId,
    channelId,
    required,
    errorMessage,
  );
  if (!result.ok) {
    return err(result.error.code, result.error.message);
  }
  return ok(true);
}

/**
 * Check server membership, returning a generic Result.
 * Replaces per-module checkMemberAccess wrappers.
 */
export async function checkMemberAccess(
  userId: string,
  serverId: string,
): Promise<Result<true, "NOT_MEMBER" | "PERMISSION_DENIED">> {
  const result = await checkMembership(userId, serverId);
  if (!result.ok) {
    return err(result.error.code, result.error.message);
  }
  return ok(true);
}
