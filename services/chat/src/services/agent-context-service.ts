// Agent Context & Activity Service (F038)
// Provides compact, LLM-optimized channel context for agent session startup
// and channel activity polling for agents.

import { db, messages, channels, users, files } from "@commune/db";
import { sql, and, eq, gt, desc, isNull, inArray } from "drizzle-orm";
import { getViewableChannelIds } from "../lib/permissions";
import { getPinnedMessages } from "./pin-service";
import { getThreadSummariesForMessages } from "./thread-service";
import type {
  AgentContextOptions,
  AgentContextResponse,
  CompactMessage,
  CompactParticipant,
  CompactPin,
  CompactFile,
  ChannelActivityResponse,
} from "@commune/types";

// Error types
export type AgentErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "INVALID_INPUT";

export interface AgentError {
  code: AgentErrorCode;
  message: string;
}

export type AgentResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AgentError };

/**
 * Get channel context for agent session startup.
 * Returns compact messages, optional pins, participants, files.
 */
export async function getChannelContext(
  channelId: string,
  userId: string,
  options: AgentContextOptions = {},
): Promise<AgentResult<AgentContextResponse>> {
  const { limit = 50, include = [], since } = options;

  try {
    // Get channel info
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    // Check membership and channel-level permissions
    const viewableResult = await getViewableChannelIds(
      userId,
      channel.serverId,
    );
    if (!viewableResult.ok) {
      return {
        ok: false,
        error: {
          code: viewableResult.error.code as AgentErrorCode,
          message: viewableResult.error.message,
        },
      };
    }

    if (!viewableResult.value.includes(channelId)) {
      return {
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have access to this channel",
        },
      };
    }

    // Build time filter
    const sinceDate = since ? new Date(since) : undefined;

    // Fetch recent messages (compact format)
    const messageConditions = [
      eq(messages.channelId, channelId),
      isNull(messages.deletedAt),
      isNull(messages.threadId), // Exclude thread replies
    ];
    if (sinceDate) {
      messageConditions.push(gt(messages.createdAt, sinceDate));
    }

    const messageRecords = await db
      .select({
        id: messages.id,
        content: messages.content,
        createdAt: messages.createdAt,
        editedAt: messages.editedAt,
        authorId: messages.authorId,
        authorName: users.username,
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(and(...messageConditions))
      .orderBy(desc(messages.createdAt))
      .limit(Math.min(limit, 100));

    // Get thread counts if requested
    const messageIds = messageRecords.map((m) => m.id);
    const threadSummaries: Map<string, { replyCount: number }> = new Map();
    if (include.includes("threads") && messageIds.length > 0) {
      const summaryResult = await getThreadSummariesForMessages(messageIds);
      if (summaryResult.ok) {
        for (const summary of summaryResult.value) {
          threadSummaries.set(summary.parentMessageId, {
            replyCount: summary.replyCount,
          });
        }
      }
    }

    // Transform to compact format (reverse to oldest-first)
    const compactMessages: CompactMessage[] = messageRecords
      .map((m) => {
        const msg: CompactMessage = {
          id: m.id,
          content: m.content,
          authorName: m.authorName,
          authorId: m.authorId,
          createdAt: m.createdAt.toISOString(),
          editedAt: m.editedAt?.toISOString() ?? null,
        };
        const threadInfo = threadSummaries.get(m.id);
        if (threadInfo) {
          msg.threadCount = threadInfo.replyCount;
        }
        return msg;
      })
      .reverse();

    // Build response
    const response: AgentContextResponse = {
      channel: {
        id: channel.id,
        name: channel.name,
        topic: channel.topic,
        type: channel.type,
      },
      messages: compactMessages,
    };

    // Optional: Pinned messages
    if (include.includes("pins")) {
      const pinsResult = await getPinnedMessages(channelId, userId);
      if (pinsResult.ok) {
        response.pins = pinsResult.value.map(
          (p): CompactPin => ({
            id: p.id,
            content: p.content,
            authorName: p.author.username,
            pinnedAt: p.pinnedAt.toISOString(),
          }),
        );
      }
    }

    // Optional: Participants
    if (include.includes("participants")) {
      const participantConditions = [
        eq(messages.channelId, channelId),
        isNull(messages.deletedAt),
      ];
      if (sinceDate) {
        participantConditions.push(gt(messages.createdAt, sinceDate));
      }

      const participantRows = await db
        .select({
          authorId: messages.authorId,
          authorName: users.username,
          messageCount: sql<number>`count(*)::int`,
          lastMessageAt: sql<Date>`max(${messages.createdAt})`,
        })
        .from(messages)
        .innerJoin(users, eq(messages.authorId, users.id))
        .where(and(...participantConditions))
        .groupBy(messages.authorId, users.username);

      response.participants = participantRows.map(
        (p): CompactParticipant => ({
          name: p.authorName,
          id: p.authorId,
          messageCount: p.messageCount,
          lastMessageAt: p.lastMessageAt.toISOString(),
        }),
      );
    }

    // Optional: Recent files
    if (include.includes("files")) {
      const fileConditions = [eq(files.channelId, channelId)];
      if (sinceDate) {
        fileConditions.push(gt(files.createdAt, sinceDate));
      }

      const fileRecords = await db
        .select({
          id: files.id,
          filename: files.filename,
          contentType: files.contentType,
          size: files.size,
          createdAt: files.createdAt,
          uploaderName: users.username,
        })
        .from(files)
        .innerJoin(users, eq(files.uploaderId, users.id))
        .where(and(...fileConditions))
        .orderBy(desc(files.createdAt))
        .limit(5);

      response.recentFiles = fileRecords.map(
        (f): CompactFile => ({
          id: f.id,
          filename: f.filename,
          contentType: f.contentType,
          size: f.size,
          createdAt: f.createdAt.toISOString(),
          uploaderName: f.uploaderName,
        }),
      );
    }

    return { ok: true, value: response };
  } catch (error) {
    console.error("Failed to get channel context:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get channel context",
      },
    };
  }
}

/**
 * Get channel activity since a given timestamp.
 * Returns message count, participants, and whether the user was mentioned.
 */
export async function getChannelActivity(
  channelId: string,
  userId: string,
  since: string,
): Promise<AgentResult<ChannelActivityResponse>> {
  try {
    // Get channel info
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    // Check membership and channel-level permissions
    const viewableResult = await getViewableChannelIds(
      userId,
      channel.serverId,
    );
    if (!viewableResult.ok) {
      return {
        ok: false,
        error: {
          code: viewableResult.error.code as AgentErrorCode,
          message: viewableResult.error.message,
        },
      };
    }

    if (!viewableResult.value.includes(channelId)) {
      return {
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have access to this channel",
        },
      };
    }

    const sinceDate = new Date(since);

    // Message count
    const countResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.channelId, channelId),
          gt(messages.createdAt, sinceDate),
          isNull(messages.deletedAt),
        ),
      );
    const messageCount = countResult[0]?.count ?? 0;

    // Participants
    const participantRows = await db
      .selectDistinct({
        id: messages.authorId,
        name: users.username,
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .where(
        and(
          eq(messages.channelId, channelId),
          gt(messages.createdAt, sinceDate),
          isNull(messages.deletedAt),
        ),
      );

    // Check mentions for this user
    const mentionResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.channelId, channelId),
          gt(messages.createdAt, sinceDate),
          isNull(messages.deletedAt),
          sql`(${messages.mentionsEveryone} = true OR ${messages.mentionsUserIds} @> ${sql`${JSON.stringify([userId])}::jsonb`})`,
        ),
      );
    const hasMentions = (mentionResult[0]?.count ?? 0) > 0;

    return {
      ok: true,
      value: {
        messageCount,
        participants: participantRows.map((p) => ({ name: p.name, id: p.id })),
        hasMentions,
      },
    };
  } catch (error) {
    console.error("Failed to get channel activity:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get channel activity",
      },
    };
  }
}
