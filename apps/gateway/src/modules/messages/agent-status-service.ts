// Agent status update service for message module
// Stores agent status in Redis with TTL, publishes via pub/sub

import { getRedis } from "@commune/utils/redis";
import { db, actors } from "@commune/db";
import { eq } from "drizzle-orm";
import type { AgentStatusColor } from "@commune/types";
import * as messageService from "./service";
import { publishMessageEvent } from "../../platform/pubsub";
import { checkMembership } from "../../platform/permissions";

const STATUS_TTL_SECONDS = 120;
const MAX_STATUS_TEXT_LENGTH = 200;
const VALID_COLORS: AgentStatusColor[] = [
  "primary",
  "success",
  "warning",
  "info",
  "error",
];

type StatusResult =
  | { ok: true }
  | { ok: false; error: { code: string; message: string } };

/**
 * Set an agent's status for a channel.
 * Empty text clears the status.
 */
export async function setStatus(
  channelId: string,
  userId: string,
  text: string,
  color: AgentStatusColor = "primary",
): Promise<StatusResult> {
  // Validate color
  if (!VALID_COLORS.includes(color)) {
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: `Invalid color. Must be one of: ${VALID_COLORS.join(", ")}`,
      },
    };
  }

  // Validate text length
  if (text.length > MAX_STATUS_TEXT_LENGTH) {
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: `Status text exceeds maximum length (${MAX_STATUS_TEXT_LENGTH} chars)`,
      },
    };
  }

  // Look up username
  const user = await db.query.users.findFirst({
    where: eq(actors.id, userId),
    columns: { username: true },
  });
  if (!user) {
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "User not found" },
    };
  }

  // Resolve serverId from channelId
  const channelInfo = await messageService.getChannelInfo(channelId);
  if (!channelInfo.ok) {
    return { ok: false, error: channelInfo.error };
  }
  const { serverId } = channelInfo.value;

  // Check membership
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return { ok: false, error: memberCheck.error };
  }

  const redis = getRedis();
  const key = `agent:status:${channelId}:${userId}`;

  if (text === "") {
    // Clear status
    await redis.del(key);
  } else {
    // Store status with TTL
    await redis.set(
      key,
      JSON.stringify({ text, color, updatedAt: Date.now() }),
      "EX",
      STATUS_TTL_SECONDS,
    );
  }

  // Publish event to all server clients
  await publishMessageEvent(serverId, {
    type: "agent:status:update",
    channelId,
    userId,
    username: user.username,
    text,
    color,
  });

  return { ok: true };
}

/**
 * Clear an agent's status for a channel.
 */
export async function clearStatus(
  channelId: string,
  userId: string,
): Promise<StatusResult> {
  return setStatus(channelId, userId, "", "primary");
}
