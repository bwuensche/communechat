// WebSocket visual effects event handlers (F028)
// Handles effect:trigger events and broadcasts to channel members

import { db, channels } from "@commune/db";
import { eq } from "drizzle-orm";
import { checkUseVisualEffectsPermission } from "../platform/permissions";
import { broadcastToChannel } from "./connection-manager";
import { redis } from "../platform/redis";
import type { VisualEffectType, VisualEffect } from "@commune/types";

// Client -> Server event types
export interface EffectTriggerPayload {
  type: "effect:trigger";
  channelId: string;
  effectType: VisualEffectType;
}

// Server -> Client event types
export interface EffectTriggeredResponse {
  type: "effect:triggered";
  effect: VisualEffect;
}

// Error response
export interface ErrorResponse {
  type: "error";
  code: string;
  message: string;
  originalType?: string;
}

export type EffectWSResponse = ErrorResponse | EffectTriggeredResponse;

// Rate limit constants
const USER_COOLDOWN_MS = 5000; // 5 seconds between effects per user
const RATE_LIMIT_KEY_PREFIX = "effect:ratelimit:";

// Effect durations (milliseconds)
const EFFECT_DURATIONS: Record<VisualEffectType, number> = {
  fireworks: 4000,
  hearts: 3000,
  thumbsUp: 3000,
  confetti: 4000,
  spaghettiMonster: 5000,
  sparkles: 3000,
  whaleAndPetunias: 5000,
  timeToPause: 3000,
  sparta: 5000,
  neversleeps: 6000,
};

/**
 * Check if user is rate limited
 */
async function isRateLimited(userId: string): Promise<boolean> {
  const key = `${RATE_LIMIT_KEY_PREFIX}${userId}`;
  const exists = await redis.exists(key);
  return exists === 1;
}

/**
 * Set rate limit for user
 */
async function setRateLimit(userId: string): Promise<void> {
  const key = `${RATE_LIMIT_KEY_PREFIX}${userId}`;
  await redis.set(key, "1", "PX", USER_COOLDOWN_MS);
}

/**
 * Generate a unique effect ID
 */
function generateEffectId(): string {
  return `effect_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Handle effect:trigger event
 * Broadcasts the effect to all users in the channel
 */
export async function handleEffectTrigger(
  userId: string,
  username: string,
  payload: EffectTriggerPayload,
): Promise<EffectWSResponse> {
  const { channelId, effectType } = payload;

  // Validate payload
  if (!channelId || !effectType) {
    return {
      type: "error",
      code: "INVALID_PAYLOAD",
      message: "Missing channelId or effectType",
      originalType: "effect:trigger",
    };
  }

  // Get channel to find serverId
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      type: "error",
      code: "CHANNEL_NOT_FOUND",
      message: "Channel not found",
      originalType: "effect:trigger",
    };
  }

  // Check permission
  const permResult = await checkUseVisualEffectsPermission(
    userId,
    channel.serverId,
  );
  if (!permResult.ok) {
    return {
      type: "error",
      code: permResult.error.code,
      message: permResult.error.message,
      originalType: "effect:trigger",
    };
  }

  // Check rate limit
  if (await isRateLimited(userId)) {
    return {
      type: "error",
      code: "RATE_LIMITED",
      message: "Please wait before sending another effect",
      originalType: "effect:trigger",
    };
  }

  // Set rate limit
  await setRateLimit(userId);

  // Create the effect
  const effect: VisualEffect = {
    id: generateEffectId(),
    type: effectType,
    channelId,
    serverId: channel.serverId,
    triggeredBy: {
      userId,
      username,
    },
    startedAt: Date.now(),
    // eslint-disable-next-line security/detect-object-injection -- typed Record<VisualEffectType, number>; effectType is validated as VisualEffectType before reaching this point
    duration: EFFECT_DURATIONS[effectType],
  };

  // Broadcast to all channel members (including sender)
  const broadcastEvent: EffectTriggeredResponse = {
    type: "effect:triggered",
    effect,
  };

  broadcastToChannel(channelId, channel.serverId, broadcastEvent);

  // Return success to sender
  return broadcastEvent;
}
