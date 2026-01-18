// Stream WebSocket handlers (F014)

import {
  startStream,
  endStream,
  joinStream,
  leaveStream,
  sendStreamChat,
  type StreamQuality,
} from '../services/stream-service';
import { db, users } from '@commune/db';
import { eq } from 'drizzle-orm';
import { checkRateLimitGeneric, RATE_LIMITS } from '../lib/redis';

// Payload types for stream events
export interface StreamStartPayload {
  channelId: string;
  title?: string;
  quality?: StreamQuality;
}

export interface StreamEndPayload {
  channelId: string;
}

export interface StreamJoinPayload {
  channelId: string;
}

export interface StreamLeavePayload {
  channelId: string;
}

export interface StreamChatPayload {
  channelId: string;
  content: string;
}

// Response type
export interface WSResponse {
  type: string;
  [key: string]: unknown;
}

/**
 * Handle stream:start event
 */
export async function handleStreamStart(
  userId: string,
  payload: StreamStartPayload
): Promise<WSResponse> {
  // Rate limit check
  const rateLimit = await checkRateLimitGeneric(userId, 'streamStart', RATE_LIMITS.streamStart);
  if (!rateLimit.allowed) {
    return {
      type: 'stream:error',
      code: 'RATE_LIMITED',
      message: `Too many stream start attempts. Try again in ${rateLimit.resetIn} seconds.`,
    };
  }

  const { channelId, title, quality } = payload;

  // Get user info for username
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return {
      type: 'stream:error',
      code: 'USER_NOT_FOUND',
      message: 'User not found',
    };
  }

  const result = await startStream(
    channelId,
    userId,
    user.displayName || user.username,
    title,
    quality
  );

  if (!result.ok) {
    return {
      type: 'stream:error',
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: 'stream:started',
    stream: result.value,
  };
}

/**
 * Handle stream:end event
 */
export async function handleStreamEnd(
  userId: string,
  payload: StreamEndPayload
): Promise<WSResponse> {
  const { channelId } = payload;

  const result = await endStream(channelId, userId);

  if (!result.ok) {
    return {
      type: 'stream:error',
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: 'stream:ended',
    channelId,
  };
}

/**
 * Handle stream:join event
 */
export async function handleStreamJoin(
  userId: string,
  payload: StreamJoinPayload
): Promise<WSResponse> {
  // Rate limit check
  const rateLimit = await checkRateLimitGeneric(userId, 'streamJoin', RATE_LIMITS.streamJoin);
  if (!rateLimit.allowed) {
    return {
      type: 'stream:error',
      code: 'RATE_LIMITED',
      message: `Too many join attempts. Try again in ${rateLimit.resetIn} seconds.`,
    };
  }

  const { channelId } = payload;

  // Get user info
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return {
      type: 'stream:error',
      code: 'USER_NOT_FOUND',
      message: 'User not found',
    };
  }

  const result = await joinStream(
    channelId,
    userId,
    user.displayName || user.username,
    user.avatarUrl
  );

  if (!result.ok) {
    return {
      type: 'stream:error',
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: 'stream:joined',
    ...result.value,
  };
}

/**
 * Handle stream:leave event
 */
export async function handleStreamLeave(
  userId: string,
  payload: StreamLeavePayload
): Promise<WSResponse> {
  const { channelId } = payload;

  const result = await leaveStream(channelId, userId);

  if (!result.ok) {
    return {
      type: 'stream:error',
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: 'stream:left',
    channelId,
  };
}

/**
 * Handle stream:chat event
 */
export async function handleStreamChat(
  userId: string,
  payload: StreamChatPayload
): Promise<WSResponse> {
  // Rate limit check
  const rateLimit = await checkRateLimitGeneric(userId, 'streamChat', RATE_LIMITS.streamChat);
  if (!rateLimit.allowed) {
    return {
      type: 'stream:error',
      code: 'RATE_LIMITED',
      message: `Too many messages. Try again in ${rateLimit.resetIn} seconds.`,
    };
  }

  const { channelId, content } = payload;

  // Get user info
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
  });

  if (!user) {
    return {
      type: 'stream:error',
      code: 'USER_NOT_FOUND',
      message: 'User not found',
    };
  }

  const result = await sendStreamChat(
    channelId,
    userId,
    user.displayName || user.username,
    user.avatarUrl,
    content
  );

  if (!result.ok) {
    return {
      type: 'stream:error',
      code: result.error.code,
      message: result.error.message,
    };
  }

  return {
    type: 'stream:chat_sent',
    message: result.value,
  };
}
