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

/**
 * Fetch a channel with its server ID.
 */
export async function getChannelWithServer(
  channelId: string,
): Promise<
  Result<{ channelId: string; serverId: string }, "CHANNEL_NOT_FOUND">
> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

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
