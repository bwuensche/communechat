// Search service with PostgreSQL full-text search (F010)

import { db, messages, channels, users, files } from "@commune/db";
import {
  sql,
  and,
  eq,
  inArray,
  lt,
  gt,
  desc,
  isNull,
  isNotNull,
} from "drizzle-orm";
import {
  getViewableChannelIds,
  checkChannelViewPermission,
} from "../lib/permissions";
import type { SearchResults, SearchResult } from "@commune/types";
import type {
  AgentSearchOptions,
  AgentSearchResponse,
  AgentSearchResult,
  SearchFacets,
  CompactMessage,
} from "@commune/types";

/** Normalize a date-only string (YYYY-MM-DD) to a full datetime, or pass through ISO datetime. */
export function normalizeDateParam(
  value: string,
  mode: "before" | "after",
): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return mode === "before"
      ? new Date(value + "T23:59:59.999Z")
      : new Date(value + "T00:00:00.000Z");
  }
  return new Date(value);
}

// Error types
export type SearchErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "INVALID_INPUT";

export interface SearchError {
  code: SearchErrorCode;
  message: string;
}

export type SearchServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: SearchError };

// Search options from query parameters
export interface SearchOptions {
  q: string;
  channelId?: string;
  authorId?: string;
  before?: string;
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
  limit: number;
  offset: number;
}

/**
 * Search messages in a server with full-text search and filters
 */
export async function searchMessages(
  userId: string,
  serverId: string,
  options: SearchOptions,
): Promise<SearchServiceResult<SearchResults>> {
  const {
    q,
    channelId,
    authorId,
    before,
    after,
    hasFile,
    hasLink,
    limit,
    offset,
  } = options;

  try {
    // 1. Get viewable text channels for user (voice channels don't have searchable messages)
    const channelResult = await getViewableChannelIds(userId, serverId, "text");
    if (!channelResult.ok) {
      return {
        ok: false,
        error: {
          code: channelResult.error.code,
          message: channelResult.error.message,
        },
      };
    }

    let allowedChannelIds = channelResult.value;

    // If specific channel requested, validate user can view it
    if (channelId) {
      if (!allowedChannelIds.includes(channelId)) {
        // Fallback: direct per-channel permission check in case getViewableChannelIds missed it
        const directCheck = await checkChannelViewPermission(
          userId,
          serverId,
          channelId,
        );
        if (!directCheck.ok) {
          return {
            ok: false,
            error: {
              code: "PERMISSION_DENIED",
              message: "Cannot search in this channel",
            },
          };
        }
        console.warn(
          `[search] channelId ${channelId} passed direct permission check but was missing from getViewableChannelIds for user ${userId} in server ${serverId} — getViewableChannelIds may have a bug`,
        );
      }
      allowedChannelIds = [channelId];
    }

    // No accessible channels
    if (allowedChannelIds.length === 0) {
      return { ok: true, value: { total: 0, results: [] } };
    }

    // 2. Build base conditions for search
    const conditions: ReturnType<typeof eq>[] = [
      inArray(messages.channelId, allowedChannelIds),
      isNull(messages.deletedAt), // Exclude deleted messages
    ];

    // Add full-text search condition
    // Using plainto_tsquery for simpler user queries (no special syntax needed)
    const searchCondition = sql`to_tsvector('english', ${messages.content}) @@ plainto_tsquery('english', ${q})`;

    // Add optional filters
    if (authorId) {
      conditions.push(eq(messages.authorId, authorId));
    }
    if (before) {
      conditions.push(
        lt(messages.createdAt, normalizeDateParam(before, "before")),
      );
    }
    if (after) {
      conditions.push(
        gt(messages.createdAt, normalizeDateParam(after, "after")),
      );
    }
    if (hasLink) {
      // PostgreSQL regex for URLs
      conditions.push(sql`${messages.content} ~ 'https?://'`);
    }

    // 3. Execute search query
    let results;

    if (hasFile) {
      // For hasFile filter, we need to join with files table
      // Get distinct message IDs that have files
      const messagesWithFiles = db
        .selectDistinct({ messageId: files.messageId })
        .from(files)
        .where(isNotNull(files.messageId));

      results = await db
        .select({
          message: messages,
          author: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
          },
          channel: {
            id: channels.id,
            name: channels.name,
          },
        })
        .from(messages)
        .innerJoin(users, eq(messages.authorId, users.id))
        .innerJoin(channels, eq(messages.channelId, channels.id))
        .where(
          and(
            ...conditions,
            searchCondition,
            inArray(messages.id, messagesWithFiles),
          ),
        )
        .orderBy(
          desc(
            sql`ts_rank(to_tsvector('english', ${messages.content}), plainto_tsquery('english', ${q}))`,
          ),
          desc(messages.createdAt),
        )
        .limit(limit)
        .offset(offset);
    } else {
      // Standard search without file filter
      results = await db
        .select({
          message: messages,
          author: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
          },
          channel: {
            id: channels.id,
            name: channels.name,
          },
        })
        .from(messages)
        .innerJoin(users, eq(messages.authorId, users.id))
        .innerJoin(channels, eq(messages.channelId, channels.id))
        .where(and(...conditions, searchCondition))
        .orderBy(
          desc(
            sql`ts_rank(to_tsvector('english', ${messages.content}), plainto_tsquery('english', ${q}))`,
          ),
          desc(messages.createdAt),
        )
        .limit(limit)
        .offset(offset);
    }

    // 4. Get total count for pagination
    const countConditions = hasFile
      ? and(
          ...conditions,
          searchCondition,
          inArray(
            messages.id,
            db
              .selectDistinct({ messageId: files.messageId })
              .from(files)
              .where(isNotNull(files.messageId)),
          ),
        )
      : and(...conditions, searchCondition);

    const countResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(countConditions);

    const total = countResult[0]?.count ?? 0;

    // 5. Transform results with highlights
    const searchResults: SearchResult[] = results.map((r) => ({
      message: {
        id: r.message.id,
        content: r.message.content,
        editedAt: r.message.editedAt?.toISOString() ?? null,
        createdAt: r.message.createdAt.toISOString(),
      },
      highlights: generateHighlights(r.message.content, q),
      channel: {
        id: r.channel.id,
        name: r.channel.name,
      },
      author: {
        id: r.author.id,
        username: r.author.username,
        displayName: r.author.displayName || r.author.username,
        avatarUrl: r.author.avatarUrl,
      },
    }));

    return { ok: true, value: { total, results: searchResults } };
  } catch (error) {
    console.error("Search failed:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Search failed" },
    };
  }
}

/**
 * Escape HTML special characters to prevent XSS
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

/**
 * Generate highlighted snippets with <mark> tags around matches
 * Returns up to 2 sentence snippets containing search terms
 * Content is HTML-escaped to prevent XSS attacks
 */
function generateHighlights(content: string, query: string): string[] {
  // Extract search words (ignore very short words)
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1);

  if (words.length === 0) {
    return [escapeHtml(truncateContent(content))];
  }

  // Split content into sentences
  const sentences = content.split(/[.!?]+/).filter((s) => s.trim());

  const highlights: string[] = [];

  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();

    // Check if any search word is in this sentence
    if (words.some((word) => lower.includes(word))) {
      // HTML-escape the sentence first to prevent XSS
      let highlighted = escapeHtml(sentence.trim());

      // Wrap matching words with <mark> tags
      // Note: we search for escaped versions since content is now escaped
      for (const word of words) {
        // Escape special regex characters in the word
        const escaped = escapeHtml(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const regex = new RegExp(`(${escaped})`, "gi");
        highlighted = highlighted.replace(regex, "<mark>$1</mark>");
      }

      highlights.push(highlighted);

      // Limit to 2 highlights
      if (highlights.length >= 2) break;
    }
  }

  // If no highlights found, return truncated content (escaped)
  if (highlights.length === 0) {
    return [escapeHtml(truncateContent(content))];
  }

  return highlights;
}

/**
 * Truncate content to a reasonable snippet length
 */
function truncateContent(content: string, maxLength: number = 150): string {
  if (content.length <= maxLength) {
    return content;
  }
  return content.substring(0, maxLength) + "...";
}

// ============ Agent Search (F038) ============

/**
 * Resolve channel names to IDs within a server.
 */
async function resolveChannelNamesToIds(
  names: string[],
  serverId: string,
): Promise<string[]> {
  if (names.length === 0) return [];

  const result = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.serverId, serverId), inArray(channels.name, names)));

  return result.map((r) => r.id);
}

/**
 * Resolve a username to a user ID within a server context.
 */
async function resolveUsernameToId(
  username: string,
  serverId: string,
): Promise<string | null> {
  const { members } = await import("@commune/db");

  const result = await db
    .select({ id: users.id })
    .from(users)
    .innerJoin(members, eq(users.id, members.userId))
    .where(and(eq(members.serverId, serverId), eq(users.username, username)))
    .limit(1);

  return result[0]?.id ?? null;
}

/**
 * Generate plain-text highlights (no HTML markup) for agent consumption.
 */
function generatePlainHighlights(content: string, query: string): string[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1);

  if (words.length === 0) {
    return [truncateContent(content)];
  }

  const sentences = content.split(/[.!?]+/).filter((s) => s.trim());
  const highlights: string[] = [];

  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();
    if (words.some((word) => lower.includes(word))) {
      highlights.push(sentence.trim());
      if (highlights.length >= 2) break;
    }
  }

  if (highlights.length === 0) {
    return [truncateContent(content)];
  }

  return highlights;
}

/**
 * Search messages with agent-optimized options and compact response format.
 * Supports multi-channel filtering, channel name resolution, and username filtering.
 */
export async function searchMessagesForAgent(
  userId: string,
  serverId: string,
  options: AgentSearchOptions,
): Promise<SearchServiceResult<AgentSearchResponse>> {
  const {
    q,
    channelIds: filterChannelIds,
    channelNames,
    from,
    before,
    after,
    hasFile,
    hasLink,
    limit: rawLimit = 25,
    offset = 0,
    includeFacets = false,
    inThread,
  } = options;

  const limit = Math.min(rawLimit, 100);

  try {
    // 1. Get viewable text channels (voice channels don't have searchable messages)
    const channelResult = await getViewableChannelIds(userId, serverId, "text");
    if (!channelResult.ok) {
      return {
        ok: false,
        error: {
          code: channelResult.error.code as SearchErrorCode,
          message: channelResult.error.message,
        },
      };
    }

    let allowedChannelIds = channelResult.value;

    // Resolve channel names to IDs if provided
    let resolvedChannelIds: string[] = [];
    if (channelNames && channelNames.length > 0) {
      resolvedChannelIds = await resolveChannelNamesToIds(
        channelNames,
        serverId,
      );
    }

    // Combine explicit channel IDs with resolved names
    const requestedChannelIds = [
      ...(filterChannelIds || []),
      ...resolvedChannelIds,
    ];

    // Intersect with allowed channels
    if (requestedChannelIds.length > 0) {
      const allowedSet = new Set(allowedChannelIds);
      const filtered = requestedChannelIds.filter((id) => allowedSet.has(id));

      // Fallback: for channels not in allowedSet, do a direct permission check
      const missingIds = requestedChannelIds.filter(
        (id) => !allowedSet.has(id),
      );
      for (const missingId of missingIds) {
        const directCheck = await checkChannelViewPermission(
          userId,
          serverId,
          missingId,
        );
        if (directCheck.ok) {
          console.warn(
            `[agent-search] channelId ${missingId} passed direct permission check but was missing from getViewableChannelIds for user ${userId} in server ${serverId} — getViewableChannelIds may have a bug`,
          );
          filtered.push(missingId);
        }
      }

      allowedChannelIds = filtered;
      if (allowedChannelIds.length === 0) {
        return { ok: true, value: { total: 0, results: [] } };
      }
    }

    if (allowedChannelIds.length === 0) {
      return { ok: true, value: { total: 0, results: [] } };
    }

    // 2. Build conditions
    const conditions: ReturnType<typeof eq>[] = [
      inArray(messages.channelId, allowedChannelIds),
      isNull(messages.deletedAt),
    ];

    const searchCondition = sql`to_tsvector('english', ${messages.content}) @@ plainto_tsquery('english', ${q})`;

    // Resolve 'from' username to authorId
    if (from) {
      const authorId = await resolveUsernameToId(from, serverId);
      if (authorId) {
        conditions.push(eq(messages.authorId, authorId));
      } else {
        // Username not found — return empty results
        return { ok: true, value: { total: 0, results: [] } };
      }
    }

    if (before) {
      conditions.push(
        lt(messages.createdAt, normalizeDateParam(before, "before")),
      );
    }
    if (after) {
      conditions.push(
        gt(messages.createdAt, normalizeDateParam(after, "after")),
      );
    }
    if (hasLink) {
      conditions.push(sql`${messages.content} ~ 'https?://'`);
    }
    if (inThread) {
      conditions.push(eq(messages.threadId, inThread));
    }

    // 3. Execute search
    let searchQuery;
    const baseCondition = hasFile
      ? and(
          ...conditions,
          searchCondition,
          inArray(
            messages.id,
            db
              .selectDistinct({ messageId: files.messageId })
              .from(files)
              .where(isNotNull(files.messageId)),
          ),
        )
      : and(...conditions, searchCondition);

    const results = await db
      .select({
        message: messages,
        author: {
          id: users.id,
          username: users.username,
        },
        channel: {
          id: channels.id,
          name: channels.name,
        },
      })
      .from(messages)
      .innerJoin(users, eq(messages.authorId, users.id))
      .innerJoin(channels, eq(messages.channelId, channels.id))
      .where(baseCondition)
      .orderBy(
        desc(
          sql`ts_rank(to_tsvector('english', ${messages.content}), plainto_tsquery('english', ${q}))`,
        ),
        desc(messages.createdAt),
      )
      .limit(limit)
      .offset(offset);

    // 4. Get total count
    const countResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(baseCondition);
    const total = countResult[0]?.count ?? 0;

    // 5. Transform to compact format
    const agentResults: AgentSearchResult[] = results.map((r) => ({
      message: {
        id: r.message.id,
        content: truncateContent(r.message.content, 300),
        authorName: r.author.username,
        authorId: r.author.id,
        createdAt: r.message.createdAt.toISOString(),
        editedAt: r.message.editedAt?.toISOString() ?? null,
      },
      channelName: r.channel.name,
      highlights: generatePlainHighlights(r.message.content, q),
    }));

    const response: AgentSearchResponse = { total, results: agentResults };

    // 6. Optional facets
    if (includeFacets && total > 0) {
      const [channelFacets, authorFacets] = await Promise.all([
        db
          .select({
            name: channels.name,
            count: sql<number>`count(*)::int`,
          })
          .from(messages)
          .innerJoin(channels, eq(messages.channelId, channels.id))
          .where(baseCondition)
          .groupBy(channels.name)
          .orderBy(desc(sql`count(*)`))
          .limit(10),
        db
          .select({
            name: users.username,
            count: sql<number>`count(*)::int`,
          })
          .from(messages)
          .innerJoin(users, eq(messages.authorId, users.id))
          .where(baseCondition)
          .groupBy(users.username)
          .orderBy(desc(sql`count(*)`))
          .limit(10),
      ]);

      response.facets = {
        byChannel: channelFacets,
        byAuthor: authorFacets,
      };
    }

    return { ok: true, value: response };
  } catch (error) {
    console.error("Agent search failed:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Search failed" },
    };
  }
}
