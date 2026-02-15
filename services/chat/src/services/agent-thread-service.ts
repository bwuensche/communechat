// Agent Thread Service (F043)
// Provides compact, LLM-optimized thread discovery and context for agents.

import { db, threads, messages, users, channels, members } from "@commune/db";
import {
  sql,
  and,
  eq,
  gt,
  lt,
  desc,
  asc,
  isNull,
  isNotNull,
  inArray,
} from "drizzle-orm";
import type {
  AgentThread,
  AgentThreadListResponse,
  AgentThreadListOptions,
  AgentThreadContext,
  AgentThreadContextOptions,
  AgentThreadActivityResponse,
  AgentThreadActivityOptions,
  AgentThreadActivityEntry,
  BatchMessageResponse,
  BatchMessageEntry,
  CompactMessage,
} from "@commune/types";
import type { AgentResult, AgentErrorCode } from "./agent-context-service";

// ============ Cursor Utilities ============

interface ThreadCursor {
  t: string; // ISO timestamp (lastReplyAt)
  id: string; // thread UUID
}

function encodeCursor(lastReplyAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ t: lastReplyAt, id })).toString(
    "base64url",
  );
}

function decodeCursor(cursor: string): ThreadCursor | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    );
    if (parsed.t && parsed.id) return parsed as ThreadCursor;
    return null;
  } catch {
    return null;
  }
}

// ============ Membership Check ============

async function getUserServerIds(userId: string): Promise<string[]> {
  const memberships = await db
    .select({ serverId: members.serverId })
    .from(members)
    .where(eq(members.userId, userId));
  return memberships.map((m) => m.serverId);
}

// ============ Agent Thread Discovery ============

/**
 * List threads where the authenticated user authored the parent message.
 * Returns compact format with cursor pagination.
 */
export async function getAgentThreads(
  userId: string,
  options: AgentThreadListOptions = {},
): Promise<AgentResult<AgentThreadListResponse>> {
  const { since, cursor, limit = 20, status = "active", channelId } = options;

  try {
    // Build conditions
    const conditions: ReturnType<typeof eq>[] = [eq(threads.creatorId, userId)];

    // Status filter
    if (status === "active") {
      conditions.push(isNull(threads.archivedAt));
    } else if (status === "archived") {
      conditions.push(isNotNull(threads.archivedAt));
    }
    // 'all' = no filter

    // Since filter
    if (since) {
      conditions.push(gt(threads.lastReplyAt, new Date(since)));
    }

    // Channel filter
    if (channelId) {
      conditions.push(eq(threads.channelId, channelId));
    }

    // Cursor-based pagination (keyset)
    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (decoded) {
        conditions.push(
          sql`(${threads.lastReplyAt}, ${threads.id}) < (${decoded.t}::timestamp, ${decoded.id}::uuid)`,
        );
      }
    }

    // Single query with JOINs — no N+1
    const rows = await db
      .select({
        threadId: threads.id,
        threadChannelId: threads.channelId,
        threadReplyCount: threads.replyCount,
        threadLastReplyAt: threads.lastReplyAt,
        threadArchivedAt: threads.archivedAt,
        threadCreatedAt: threads.createdAt,
        parentMessageId: messages.id,
        parentContent: messages.content,
        parentAuthorName: users.username,
        parentCreatedAt: messages.createdAt,
        channelName: channels.name,
        lastReplyAuthorName: sql<string | null>`u2.username`,
      })
      .from(threads)
      .innerJoin(messages, eq(threads.parentMessageId, messages.id))
      .innerJoin(users, eq(messages.authorId, users.id))
      .innerJoin(channels, eq(threads.channelId, channels.id))
      .leftJoin(sql`users u2`, sql`${threads.lastReplyAuthorId} = u2.id`)
      .where(and(...conditions))
      .orderBy(desc(threads.lastReplyAt), desc(threads.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const resultRows = hasMore ? rows.slice(0, limit) : rows;

    const agentThreads: AgentThread[] = resultRows.map((r) => ({
      id: r.threadId,
      channelId: r.threadChannelId,
      channelName: r.channelName,
      parentMessage: {
        id: r.parentMessageId,
        content: r.parentContent,
        authorName: r.parentAuthorName,
        createdAt: r.parentCreatedAt.toISOString(),
      },
      replyCount: r.threadReplyCount,
      lastReplyAt: r.threadLastReplyAt?.toISOString() ?? null,
      lastReplyAuthor: r.lastReplyAuthorName ?? null,
      archivedAt: r.threadArchivedAt?.toISOString() ?? null,
      createdAt: r.threadCreatedAt.toISOString(),
    }));

    // Build next cursor from last item
    const lastItem = resultRows[resultRows.length - 1];
    const nextCursor =
      hasMore && lastItem?.threadLastReplyAt
        ? encodeCursor(
            lastItem.threadLastReplyAt.toISOString(),
            lastItem.threadId,
          )
        : null;

    return {
      ok: true,
      value: { threads: agentThreads, cursor: nextCursor, hasMore },
    };
  } catch (error) {
    console.error("Failed to get agent threads:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get agent threads" },
    };
  }
}

// ============ Agent Thread Context ============

/**
 * Get compact thread context: parent message + latest N replies.
 * Replies returned in oldest-first order.
 */
export async function getAgentThreadContext(
  threadId: string,
  userId: string,
  options: AgentThreadContextOptions = {},
): Promise<AgentResult<AgentThreadContext>> {
  const { limit = 20, since, include = [] } = options;

  try {
    // Query 1: Thread + parent message + channel
    const threadRow = await db
      .select({
        threadId: threads.id,
        threadChannelId: threads.channelId,
        threadReplyCount: threads.replyCount,
        threadArchivedAt: threads.archivedAt,
        threadCreatedAt: threads.createdAt,
        parentMessageId: messages.id,
        parentContent: messages.content,
        parentAuthorName: users.username,
        parentAuthorId: messages.authorId,
        parentCreatedAt: messages.createdAt,
        channelName: channels.name,
        channelServerId: channels.serverId,
      })
      .from(threads)
      .innerJoin(messages, eq(threads.parentMessageId, messages.id))
      .innerJoin(users, eq(messages.authorId, users.id))
      .innerJoin(channels, eq(threads.channelId, channels.id))
      .where(eq(threads.id, threadId))
      .limit(1);

    if (threadRow.length === 0) {
      return {
        ok: false,
        error: {
          code: "CHANNEL_NOT_FOUND" as AgentErrorCode,
          message: "Thread not found",
        },
      };
    }

    const t = threadRow[0]!;

    // Check membership
    const memberCheck = await db.query.members.findFirst({
      where: and(
        eq(members.serverId, t.channelServerId),
        eq(members.userId, userId),
      ),
    });
    if (!memberCheck) {
      return {
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      };
    }

    // Query 2: Replies (oldest-first, optionally filtered by since)
    const replyConditions: ReturnType<typeof eq>[] = [
      eq(messages.threadId, threadId),
      isNull(messages.deletedAt),
    ];
    if (since) {
      replyConditions.push(gt(messages.createdAt, new Date(since)));
    }

    const replyRows = await db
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
      .where(and(...replyConditions))
      .orderBy(desc(messages.createdAt))
      .limit(limit + 1);

    const hasMoreReplies = replyRows.length > limit;
    const resultReplies = hasMoreReplies
      ? replyRows.slice(0, limit)
      : replyRows;

    // Reverse to oldest-first
    const replies: CompactMessage[] = resultReplies.reverse().map((r) => ({
      id: r.id,
      content: r.content,
      authorName: r.authorName,
      authorId: r.authorId,
      createdAt: r.createdAt.toISOString(),
      editedAt: r.editedAt?.toISOString() ?? null,
    }));

    const context: AgentThreadContext = {
      thread: {
        id: t.threadId,
        channelId: t.threadChannelId,
        channelName: t.channelName,
        replyCount: t.threadReplyCount,
        archivedAt: t.threadArchivedAt?.toISOString() ?? null,
        createdAt: t.threadCreatedAt.toISOString(),
      },
      parentMessage: {
        id: t.parentMessageId,
        content: t.parentContent,
        authorName: t.parentAuthorName,
        authorId: t.parentAuthorId,
        createdAt: t.parentCreatedAt.toISOString(),
      },
      replies,
      hasMoreReplies,
    };

    // Optional: Participants
    if (include.includes("participants")) {
      const participantRows = await db
        .select({
          authorId: messages.authorId,
          authorName: users.username,
          replyCount: sql<number>`count(*)::int`,
        })
        .from(messages)
        .innerJoin(users, eq(messages.authorId, users.id))
        .where(and(eq(messages.threadId, threadId), isNull(messages.deletedAt)))
        .groupBy(messages.authorId, users.username);

      context.participants = participantRows.map((p) => ({
        name: p.authorName,
        id: p.authorId,
        replyCount: p.replyCount,
      }));
    }

    return { ok: true, value: context };
  } catch (error) {
    console.error("Failed to get agent thread context:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get thread context" },
    };
  }
}

// ============ Agent Thread Activity (Delta Sync) ============

/**
 * Get threads with new activity since a timestamp.
 * Scoped to threads created by the authenticated user.
 */
export async function getAgentThreadActivity(
  userId: string,
  options: AgentThreadActivityOptions,
): Promise<AgentResult<AgentThreadActivityResponse>> {
  const { since, channelId, limit = 20 } = options;

  try {
    const sinceDate = new Date(since);

    const conditions: ReturnType<typeof eq>[] = [
      eq(threads.creatorId, userId),
      gt(threads.updatedAt, sinceDate),
    ];

    if (channelId) {
      conditions.push(eq(threads.channelId, channelId));
    }

    // Get threads with new activity
    const threadRows = await db
      .select({
        threadId: threads.id,
        threadReplyCount: threads.replyCount,
        threadLastReplyAt: threads.lastReplyAt,
        parentMessageId: threads.parentMessageId,
        parentContent: messages.content,
        channelName: channels.name,
        lastReplyAuthorName: sql<string | null>`u2.username`,
      })
      .from(threads)
      .innerJoin(messages, eq(threads.parentMessageId, messages.id))
      .innerJoin(channels, eq(threads.channelId, channels.id))
      .leftJoin(sql`users u2`, sql`${threads.lastReplyAuthorId} = u2.id`)
      .where(and(...conditions))
      .orderBy(desc(threads.updatedAt))
      .limit(limit + 1);

    const hasMore = threadRows.length > limit;
    const resultRows = hasMore ? threadRows.slice(0, limit) : threadRows;

    // For each thread, get the count of new replies since `since` and the latest reply
    const threadIds = resultRows.map((r) => r.threadId);

    // Get new reply counts per thread
    const newReplyCounts: Map<string, number> = new Map();
    const latestReplies: Map<
      string,
      { id: string; content: string; authorName: string; createdAt: string }
    > = new Map();

    if (threadIds.length > 0) {
      // New reply counts
      const countRows = await db
        .select({
          threadId: messages.threadId,
          count: sql<number>`count(*)::int`,
        })
        .from(messages)
        .where(
          and(
            inArray(messages.threadId, threadIds),
            gt(messages.createdAt, sinceDate),
            isNull(messages.deletedAt),
          ),
        )
        .groupBy(messages.threadId);

      for (const row of countRows) {
        if (row.threadId) newReplyCounts.set(row.threadId, row.count);
      }

      // Latest reply per thread (using a lateral join equivalent)
      // For simplicity: get the latest message per thread in one query
      for (const tid of threadIds) {
        const latestReply = await db
          .select({
            id: messages.id,
            content: messages.content,
            authorName: users.username,
            createdAt: messages.createdAt,
          })
          .from(messages)
          .innerJoin(users, eq(messages.authorId, users.id))
          .where(and(eq(messages.threadId, tid), isNull(messages.deletedAt)))
          .orderBy(desc(messages.createdAt))
          .limit(1);

        if (latestReply[0]) {
          latestReplies.set(tid, {
            id: latestReply[0].id,
            content: latestReply[0].content,
            authorName: latestReply[0].authorName,
            createdAt: latestReply[0].createdAt.toISOString(),
          });
        }
      }
    }

    const activityThreads: AgentThreadActivityEntry[] = resultRows
      .filter((r) => r.threadLastReplyAt !== null)
      .map((r) => ({
        id: r.threadId,
        channelName: r.channelName,
        parentMessageId: r.parentMessageId,
        parentContent: r.parentContent,
        newReplyCount: newReplyCounts.get(r.threadId) ?? 0,
        totalReplyCount: r.threadReplyCount,
        lastReplyAt: r.threadLastReplyAt!.toISOString(),
        lastReplyAuthor: r.lastReplyAuthorName ?? "",
        latestReply: latestReplies.get(r.threadId) ?? {
          id: "",
          content: "",
          authorName: "",
          createdAt: "",
        },
      }));

    // Sync cursor = latest updatedAt from the returned threads
    const syncCursor =
      resultRows.length > 0 && resultRows[0]!.threadLastReplyAt
        ? resultRows[0]!.threadLastReplyAt.toISOString()
        : since;

    return {
      ok: true,
      value: {
        threads: activityThreads,
        syncCursor,
        hasMore,
      },
    };
  } catch (error) {
    console.error("Failed to get agent thread activity:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get thread activity",
      },
    };
  }
}

// ============ Batch Message Fetch ============

/**
 * Fetch multiple messages by ID in compact format.
 * Returns a map of message ID → compact message, plus list of missing IDs.
 */
export async function batchGetMessages(
  messageIds: string[],
  userId: string,
): Promise<AgentResult<BatchMessageResponse>> {
  try {
    if (messageIds.length === 0) {
      return { ok: true, value: { messages: {}, missing: [] } };
    }

    // Get user's server memberships for permission filtering
    const serverIds = await getUserServerIds(userId);

    if (serverIds.length === 0) {
      return {
        ok: true,
        value: { messages: {}, missing: messageIds },
      };
    }

    // Single query: messages + authors + channels, filtered by server membership
    const rows = await db
      .select({
        id: messages.id,
        content: messages.content,
        createdAt: messages.createdAt,
        editedAt: messages.editedAt,
        channelId: messages.channelId,
        threadId: messages.threadId,
        deletedAt: messages.deletedAt,
        authorName: users.username,
        authorId: messages.authorId,
        channelName: channels.name,
        serverId: channels.serverId,
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .innerJoin(channels, eq(messages.channelId, channels.id))
      .where(
        and(
          inArray(messages.id, messageIds),
          inArray(channels.serverId, serverIds),
        ),
      );

    const found: Record<string, BatchMessageEntry> = {};
    const foundIds = new Set<string>();

    for (const row of rows) {
      foundIds.add(row.id);
      found[row.id] = {
        id: row.id,
        content: row.deletedAt ? "[deleted]" : row.content,
        authorName: row.authorName,
        authorId: row.authorId,
        channelId: row.channelId,
        channelName: row.channelName,
        createdAt: row.createdAt.toISOString(),
        editedAt: row.editedAt?.toISOString() ?? null,
        threadId: row.threadId,
      };
    }

    const missing = messageIds.filter((id) => !foundIds.has(id));

    return { ok: true, value: { messages: found, missing } };
  } catch (error) {
    console.error("Failed to batch get messages:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to batch get messages" },
    };
  }
}
