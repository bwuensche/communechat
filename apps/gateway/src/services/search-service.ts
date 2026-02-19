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
      conditions.push(lt(messages.createdAt, new Date(before)));
    }
    if (after) {
      conditions.push(gt(messages.createdAt, new Date(after)));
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
