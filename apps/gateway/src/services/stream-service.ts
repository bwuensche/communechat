// Live streaming business logic (F014)

import { db, channels } from '@commune/db';
import { eq } from 'drizzle-orm';
import { Permissions, type LiveStream, type StreamViewer, type StreamChatMessage, type StreamQuality } from '@commune/types';

// Re-export StreamQuality for use in handlers
export type { StreamQuality } from '@commune/types';
import {
  getChannelPermissions,
  hasPermission,
} from '../lib/permissions';
import { publishStreamEvent } from '../lib/pubsub';
import { getUserCurrentChannel } from './voice-service';

// Media service URL
const MEDIA_SERVICE_URL = process.env.MEDIA_SERVICE_URL || 'http://127.0.0.1:3002';

// Media service error response type
interface MediaServiceError {
  code: string;
  message: string;
}

// Parse media service error response
async function parseMediaError(response: Response): Promise<MediaServiceError> {
  try {
    return await response.json() as MediaServiceError;
  } catch {
    return { code: 'UNKNOWN', message: 'Unknown error' };
  }
}

// Sanitize HTML entities to prevent XSS attacks
function sanitizeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Error types
export type StreamErrorCode =
  | 'NOT_MEMBER'
  | 'PERMISSION_DENIED'
  | 'CHANNEL_NOT_FOUND'
  | 'NOT_VOICE_CHANNEL'
  | 'NOT_IN_CHANNEL'
  | 'MEDIA_SERVICE_ERROR'
  | 'ALREADY_STREAMING'
  | 'NOT_STREAMING'
  | 'NOT_STREAMER'
  | 'NO_STREAM'
  | 'STREAM_EXISTS'
  | 'STREAM_FULL'
  | 'VIEWER_LIMIT'
  | 'ALREADY_VIEWING'
  | 'NOT_VIEWING'
  | 'NOT_VIEWER';

export interface StreamError {
  code: StreamErrorCode;
  message: string;
}

export type StreamResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StreamError };

/**
 * Start a live stream in a voice channel
 */
export async function startStream(
  channelId: string,
  userId: string,
  username: string,
  title?: string,
  quality: StreamQuality = '1080p30'
): Promise<StreamResult<LiveStream>> {
  // Verify user is in this voice channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: { code: 'NOT_IN_CHANNEL', message: 'You are not in this voice channel' },
    };
  }

  // Get channel info for permission check and broadcasting
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  if (channel.type !== 'voice') {
    return {
      ok: false,
      error: { code: 'NOT_VOICE_CHANNEL', message: 'Streaming is only available in voice channels' },
    };
  }

  // Check SPEAK permission (required for streaming)
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as StreamErrorCode,
        message: permResult.error.message,
      },
    };
  }

  if (!hasPermission(permResult.value, Permissions.SPEAK)) {
    return {
      ok: false,
      error: {
        code: 'PERMISSION_DENIED',
        message: 'You need SPEAK permission to start streaming',
      },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId,
        username,
        title,
        quality,
      }),
    });

    if (!response.ok) {
      const errorData = await parseMediaError(response);
      if (response.status === 409) {
        return {
          ok: false,
          error: { code: 'ALREADY_STREAMING', message: errorData.message || 'Another user is already streaming in this channel' },
        };
      }
      if (response.status === 400) {
        return {
          ok: false,
          error: { code: 'NOT_IN_CHANNEL', message: errorData.message || 'You are not in this voice channel' },
        };
      }
      return {
        ok: false,
        error: { code: 'MEDIA_SERVICE_ERROR', message: errorData.message || 'Failed to start stream' },
      };
    }

    const data = (await response.json()) as { stream: LiveStream };

    // Publish stream:started event
    await publishStreamEvent(channel.serverId, {
      type: 'stream:started',
      serverId: channel.serverId,
      channelId,
      stream: data.stream,
    });

    return { ok: true, value: data.stream };
  } catch (error) {
    console.error('Failed to call media service for stream start:', error);
    return {
      ok: false,
      error: { code: 'MEDIA_SERVICE_ERROR', message: 'Failed to start stream' },
    };
  }
}

/**
 * End a live stream
 */
export async function endStream(
  channelId: string,
  userId: string
): Promise<StreamResult<void>> {
  // Verify user is in this voice channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: { code: 'NOT_IN_CHANNEL', message: 'You are not in this voice channel' },
    };
  }

  // Get channel info for broadcasting
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/end`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });

    if (!response.ok) {
      const errorData = await parseMediaError(response);
      if (response.status === 404) {
        return {
          ok: false,
          error: {
            code: errorData.code === 'NO_STREAM' ? 'NO_STREAM' : 'NOT_STREAMING',
            message: errorData.message || 'You are not streaming',
          },
        };
      }
      return {
        ok: false,
        error: { code: 'MEDIA_SERVICE_ERROR', message: errorData.message || 'Failed to end stream' },
      };
    }

    // Only publish event on successful media service call
    await publishStreamEvent(channel.serverId, {
      type: 'stream:ended',
      serverId: channel.serverId,
      channelId,
      streamerId: userId,
    });

    return { ok: true, value: undefined };
  } catch (error) {
    console.error('Failed to call media service for stream end:', error);
    return {
      ok: false,
      error: { code: 'MEDIA_SERVICE_ERROR', message: 'Failed to communicate with media service' },
    };
  }
}

/**
 * Get current stream in a channel
 */
export async function getStream(
  channelId: string,
  userId: string
): Promise<StreamResult<LiveStream | null>> {
  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Check VIEW_CHANNELS permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as StreamErrorCode,
        message: permResult.error.message,
      },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream`);
    if (!response.ok) {
      return { ok: true, value: null };
    }

    const data = (await response.json()) as { stream: LiveStream | null };
    return { ok: true, value: data.stream };
  } catch {
    return { ok: true, value: null };
  }
}

/**
 * Join stream as viewer
 */
export async function joinStream(
  channelId: string,
  userId: string,
  username: string,
  avatarUrl: string | null
): Promise<StreamResult<{ stream: LiveStream; viewers: StreamViewer[]; chat: StreamChatMessage[] }>> {
  // Verify user is in this voice channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: { code: 'NOT_IN_CHANNEL', message: 'You must be in the voice channel to view the stream' },
    };
  }

  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, username, avatarUrl }),
    });

    if (!response.ok) {
      const errorData = await parseMediaError(response);
      if (response.status === 404) {
        return {
          ok: false,
          error: { code: 'NO_STREAM', message: errorData.message || 'No active stream in this channel' },
        };
      }
      if (response.status === 409) {
        return {
          ok: false,
          error: { code: 'STREAM_FULL', message: errorData.message || 'Stream is full' },
        };
      }
      return {
        ok: false,
        error: { code: 'MEDIA_SERVICE_ERROR', message: errorData.message || 'Failed to join stream' },
      };
    }

    const data = (await response.json()) as {
      stream: LiveStream;
      viewers: StreamViewer[];
      chat: StreamChatMessage[];
    };

    // Publish stream:viewer_joined event
    await publishStreamEvent(channel.serverId, {
      type: 'stream:viewer_joined',
      serverId: channel.serverId,
      channelId,
      viewer: {
        userId,
        username,
        avatarUrl,
        joinedAt: new Date(),
      },
      viewerCount: data.viewers.length,
    });

    return { ok: true, value: data };
  } catch (error) {
    console.error('Failed to call media service for stream join:', error);
    return {
      ok: false,
      error: { code: 'MEDIA_SERVICE_ERROR', message: 'Failed to join stream' },
    };
  }
}

/**
 * Leave stream as viewer
 */
export async function leaveStream(
  channelId: string,
  userId: string
): Promise<StreamResult<void>> {
  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/leave`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });

    if (!response.ok) {
      const errorData = await parseMediaError(response);
      if (response.status === 404) {
        return {
          ok: false,
          error: { code: 'NOT_VIEWER', message: errorData.message || 'You are not a viewer of this stream' },
        };
      }
      return {
        ok: false,
        error: { code: 'MEDIA_SERVICE_ERROR', message: errorData.message || 'Failed to leave stream' },
      };
    }

    // Get updated viewer count from media service
    const viewersResponse = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/viewers`);
    let viewerCount = 0;
    if (viewersResponse.ok) {
      const viewersData = (await viewersResponse.json()) as { count: number };
      viewerCount = viewersData.count;
    }

    // Publish stream:viewer_left event
    await publishStreamEvent(channel.serverId, {
      type: 'stream:viewer_left',
      serverId: channel.serverId,
      channelId,
      userId,
      viewerCount,
    });

    return { ok: true, value: undefined };
  } catch (error) {
    console.error('Failed to call media service for stream leave:', error);
    return {
      ok: false,
      error: { code: 'MEDIA_SERVICE_ERROR', message: 'Failed to leave stream' },
    };
  }
}

/**
 * Get stream viewers
 */
export async function getStreamViewers(
  channelId: string,
  userId: string
): Promise<StreamResult<{ viewers: StreamViewer[]; count: number }>> {
  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Check VIEW_CHANNELS permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as StreamErrorCode,
        message: permResult.error.message,
      },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/viewers`);
    if (!response.ok) {
      return { ok: true, value: { viewers: [], count: 0 } };
    }

    const data = (await response.json()) as { viewers: StreamViewer[]; count: number };
    return { ok: true, value: data };
  } catch {
    return { ok: true, value: { viewers: [], count: 0 } };
  }
}

/**
 * Send stream chat message
 */
export async function sendStreamChat(
  channelId: string,
  userId: string,
  username: string,
  avatarUrl: string | null,
  content: string
): Promise<StreamResult<StreamChatMessage>> {
  // Verify user is in this voice channel
  const currentChannel = await getUserCurrentChannel(userId);
  if (currentChannel !== channelId) {
    return {
      ok: false,
      error: { code: 'NOT_IN_CHANNEL', message: 'You must be in the voice channel to chat' },
    };
  }

  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Sanitize content to prevent XSS
  const sanitizedContent = sanitizeHtml(content);

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, username, avatarUrl, content: sanitizedContent }),
    });

    if (!response.ok) {
      const errorData = await parseMediaError(response);
      if (response.status === 404) {
        return {
          ok: false,
          error: { code: 'NO_STREAM', message: errorData.message || 'No active stream in this channel' },
        };
      }
      return {
        ok: false,
        error: { code: 'MEDIA_SERVICE_ERROR', message: errorData.message || 'Failed to send message' },
      };
    }

    const data = (await response.json()) as { message: StreamChatMessage };

    // Publish stream:chat event
    await publishStreamEvent(channel.serverId, {
      type: 'stream:chat',
      serverId: channel.serverId,
      channelId,
      message: data.message,
    });

    return { ok: true, value: data.message };
  } catch (error) {
    console.error('Failed to call media service for stream chat:', error);
    return {
      ok: false,
      error: { code: 'MEDIA_SERVICE_ERROR', message: 'Failed to send message' },
    };
  }
}

/**
 * Get recent stream chat messages
 */
export async function getStreamChat(
  channelId: string,
  userId: string,
  limit: number = 50
): Promise<StreamResult<StreamChatMessage[]>> {
  // Get channel info
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  // Check VIEW_CHANNELS permission
  const permResult = await getChannelPermissions(userId, channelId);
  if (!permResult.ok) {
    return {
      ok: false,
      error: {
        code: permResult.error.code as StreamErrorCode,
        message: permResult.error.message,
      },
    };
  }

  // Call media service
  try {
    const response = await fetch(`${MEDIA_SERVICE_URL}/rooms/${channelId}/stream/chat?limit=${limit}`);
    if (!response.ok) {
      return { ok: true, value: [] };
    }

    const data = (await response.json()) as { messages: StreamChatMessage[] };
    return { ok: true, value: data.messages };
  } catch {
    return { ok: true, value: [] };
  }
}
