// Message business logic (F004a)

import {
  db,
  messages,
  channels,
  members,
  memberRoles,
  roles,
  users,
} from '@commune/db';
import type { MessageRecord } from '@commune/db';
import { eq, and, lt, gt, desc, isNull } from 'drizzle-orm';
import { Permissions } from '@commune/types';

// Error types
export type MessageErrorCode =
  | 'NOT_MEMBER'
  | 'PERMISSION_DENIED'
  | 'CHANNEL_NOT_FOUND'
  | 'MESSAGE_NOT_FOUND'
  | 'NOT_AUTHOR'
  | 'MESSAGE_DELETED'
  | 'INVALID_INPUT';

export interface MessageError {
  code: MessageErrorCode;
  message: string;
}

export type MessageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: MessageError };

// Public message type with author info
export interface MessageWithAuthor {
  id: string;
  channelId: string;
  content: string;
  editedAt: Date | null;
  createdAt: Date;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

/**
 * Get channel with server info
 */
async function getChannelWithServer(
  channelId: string
): Promise<MessageResult<{ channelId: string; serverId: string }>> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return {
      ok: false,
      error: { code: 'CHANNEL_NOT_FOUND', message: 'Channel not found' },
    };
  }

  return { ok: true, value: { channelId: channel.id, serverId: channel.serverId } };
}

/**
 * Get user's combined permissions for a server
 */
async function getUserPermissions(
  userId: string,
  serverId: string
): Promise<MessageResult<{ isMember: boolean; permissions: bigint }>> {
  // Check membership
  const membership = await db.query.members.findFirst({
    where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
  });

  if (!membership) {
    return {
      ok: false,
      error: { code: 'NOT_MEMBER', message: 'You are not a member of this server' },
    };
  }

  // Get user's roles and their permissions
  const userRoles = await db
    .select({ permissions: roles.permissions })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId))
    );

  // Also get the @everyone role permissions
  const everyoneRole = await db.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });

  // Compute combined permissions
  let combinedPermissions = everyoneRole?.permissions ?? 0n;
  for (const role of userRoles) {
    combinedPermissions |= role.permissions;
  }

  return { ok: true, value: { isMember: true, permissions: combinedPermissions } };
}

/**
 * Check if user has SEND_MESSAGES or ADMINISTRATOR permission
 */
async function checkSendPermission(
  userId: string,
  serverId: string
): Promise<MessageResult<true>> {
  const permResult = await getUserPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  const { permissions } = permResult.value;
  const hasAdmin = (permissions & Permissions.ADMINISTRATOR) !== 0n;
  const hasSendMessages = (permissions & Permissions.SEND_MESSAGES) !== 0n;

  if (!hasAdmin && !hasSendMessages) {
    return {
      ok: false,
      error: {
        code: 'PERMISSION_DENIED',
        message: 'You do not have permission to send messages in this channel',
      },
    };
  }

  return { ok: true, value: true };
}

/**
 * Check if user has MANAGE_MESSAGES or ADMINISTRATOR permission
 */
async function checkManageMessagesPermission(
  userId: string,
  serverId: string
): Promise<MessageResult<true>> {
  const permResult = await getUserPermissions(userId, serverId);
  if (!permResult.ok) return permResult;

  const { permissions } = permResult.value;
  const hasAdmin = (permissions & Permissions.ADMINISTRATOR) !== 0n;
  const hasManageMessages = (permissions & Permissions.MANAGE_MESSAGES) !== 0n;

  if (!hasAdmin && !hasManageMessages) {
    return {
      ok: false,
      error: {
        code: 'PERMISSION_DENIED',
        message: 'You do not have permission to manage messages',
      },
    };
  }

  return { ok: true, value: true };
}

/**
 * Check if user is a member of the server
 */
async function checkMembership(
  userId: string,
  serverId: string
): Promise<MessageResult<true>> {
  const membership = await db.query.members.findFirst({
    where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
  });

  if (!membership) {
    return {
      ok: false,
      error: { code: 'NOT_MEMBER', message: 'You are not a member of this server' },
    };
  }

  return { ok: true, value: true };
}

/**
 * Transform database record to public type with author
 */
function messageToPublic(
  record: MessageRecord,
  author: { id: string; username: string; displayName: string | null; avatarUrl: string | null }
): MessageWithAuthor {
  return {
    id: record.id,
    channelId: record.channelId,
    content: record.deletedAt ? '[deleted]' : record.content,
    editedAt: record.editedAt,
    createdAt: record.createdAt,
    author: {
      id: author.id,
      username: author.username,
      displayName: author.displayName || author.username,
      avatarUrl: author.avatarUrl,
    },
  };
}

// ============ Message Operations ============

/**
 * Create a new message
 */
export async function createMessage(
  channelId: string,
  authorId: string,
  content: string
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check SEND_MESSAGES permission
    const permCheck = await checkSendPermission(authorId, serverId);
    if (!permCheck.ok) return permCheck;

    // Get author info
    const author = await db.query.users.findFirst({
      where: eq(users.id, authorId),
    });

    if (!author) {
      return {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'Author not found' },
      };
    }

    // Create message
    const [newMessage] = await db
      .insert(messages)
      .values({
        channelId,
        authorId,
        content,
      })
      .returning();

    if (!newMessage) {
      return {
        ok: false,
        error: { code: 'INVALID_INPUT', message: 'Failed to create message' },
      };
    }

    return { ok: true, value: messageToPublic(newMessage, author) };
  } catch (error) {
    console.error('Failed to create message:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to create message' },
    };
  }
}

/**
 * Get messages for a channel with cursor-based pagination
 */
export async function getMessages(
  channelId: string,
  userId: string,
  options: { limit?: number; before?: string; after?: string } = {}
): Promise<MessageResult<{ messages: MessageWithAuthor[]; hasMore: boolean }>> {
  const { limit = 50, before, after } = options;

  try {
    // Get channel info
    const channelResult = await getChannelWithServer(channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check membership
    const memberCheck = await checkMembership(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    // Build query conditions
    const conditions = [eq(messages.channelId, channelId)];

    // Cursor-based pagination
    if (before) {
      const beforeMessage = await db.query.messages.findFirst({
        where: eq(messages.id, before),
      });
      if (beforeMessage) {
        conditions.push(lt(messages.createdAt, beforeMessage.createdAt));
      }
    }

    if (after) {
      const afterMessage = await db.query.messages.findFirst({
        where: eq(messages.id, after),
      });
      if (afterMessage) {
        conditions.push(gt(messages.createdAt, afterMessage.createdAt));
      }
    }

    // Fetch messages with author info (limit + 1 to check hasMore)
    const fetchLimit = limit + 1;
    const messageRecords = await db
      .select({
        message: messages,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(and(...conditions))
      .orderBy(desc(messages.createdAt))
      .limit(fetchLimit);

    // Check if there are more messages
    const hasMore = messageRecords.length > limit;
    const resultMessages = hasMore ? messageRecords.slice(0, limit) : messageRecords;

    // Transform to public type (reverse to get oldest first)
    const publicMessages = resultMessages
      .map((record) => messageToPublic(record.message, record.author))
      .reverse();

    return {
      ok: true,
      value: { messages: publicMessages, hasMore },
    };
  } catch (error) {
    console.error('Failed to get messages:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to fetch messages' },
    };
  }
}

/**
 * Update a message (author only)
 */
export async function updateMessage(
  messageId: string,
  userId: string,
  content: string
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Find message with author
    const messageRecord = await db
      .select({
        message: messages,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(eq(messages.id, messageId))
      .limit(1);

    const record = messageRecord[0];
    if (!record) {
      return {
        ok: false,
        error: { code: 'MESSAGE_NOT_FOUND', message: 'Message not found' },
      };
    }

    const { message, author } = record;

    // Check if message is deleted
    if (message.deletedAt) {
      return {
        ok: false,
        error: { code: 'MESSAGE_DELETED', message: 'Cannot edit a deleted message' },
      };
    }

    // Check if user is the author
    if (message.authorId !== userId) {
      return {
        ok: false,
        error: { code: 'NOT_AUTHOR', message: 'You can only edit your own messages' },
      };
    }

    // Update message
    const [updated] = await db
      .update(messages)
      .set({
        content,
        editedAt: new Date(),
      })
      .where(eq(messages.id, messageId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: 'MESSAGE_NOT_FOUND', message: 'Message not found' },
      };
    }

    return { ok: true, value: messageToPublic(updated, author) };
  } catch (error) {
    console.error('Failed to update message:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to update message' },
    };
  }
}

/**
 * Delete a message (soft delete - author or MANAGE_MESSAGES)
 */
export async function deleteMessage(
  messageId: string,
  userId: string
): Promise<MessageResult<{ channelId: string; serverId: string }>> {
  try {
    // Find message
    const message = await db.query.messages.findFirst({
      where: eq(messages.id, messageId),
    });

    if (!message) {
      return {
        ok: false,
        error: { code: 'MESSAGE_NOT_FOUND', message: 'Message not found' },
      };
    }

    // Check if already deleted
    if (message.deletedAt) {
      return {
        ok: false,
        error: { code: 'MESSAGE_DELETED', message: 'Message is already deleted' },
      };
    }

    // Get channel info
    const channelResult = await getChannelWithServer(message.channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check if user is author or has MANAGE_MESSAGES permission
    const isAuthor = message.authorId === userId;

    if (!isAuthor) {
      const permCheck = await checkManageMessagesPermission(userId, serverId);
      if (!permCheck.ok) {
        return {
          ok: false,
          error: {
            code: 'PERMISSION_DENIED',
            message: 'You can only delete your own messages or need MANAGE_MESSAGES permission',
          },
        };
      }
    }

    // Soft delete message
    await db
      .update(messages)
      .set({ deletedAt: new Date() })
      .where(eq(messages.id, messageId));

    return {
      ok: true,
      value: { channelId: message.channelId, serverId },
    };
  } catch (error) {
    console.error('Failed to delete message:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to delete message' },
    };
  }
}

/**
 * Get a single message by ID
 */
export async function getMessage(
  messageId: string,
  userId: string
): Promise<MessageResult<MessageWithAuthor>> {
  try {
    // Find message with author
    const messageRecord = await db
      .select({
        message: messages,
        author: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(eq(messages.id, messageId))
      .limit(1);

    const record = messageRecord[0];
    if (!record) {
      return {
        ok: false,
        error: { code: 'MESSAGE_NOT_FOUND', message: 'Message not found' },
      };
    }

    const { message, author } = record;

    // Get channel info to check membership
    const channelResult = await getChannelWithServer(message.channelId);
    if (!channelResult.ok) return channelResult;

    const { serverId } = channelResult.value;

    // Check membership
    const memberCheck = await checkMembership(userId, serverId);
    if (!memberCheck.ok) return memberCheck;

    return { ok: true, value: messageToPublic(message, author) };
  } catch (error) {
    console.error('Failed to get message:', error);
    return {
      ok: false,
      error: { code: 'INVALID_INPUT', message: 'Failed to fetch message' },
    };
  }
}

/**
 * Get channel info including serverId (for WebSocket handlers)
 */
export async function getChannelInfo(
  channelId: string
): Promise<MessageResult<{ channelId: string; serverId: string }>> {
  return getChannelWithServer(channelId);
}
