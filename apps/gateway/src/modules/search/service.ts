// Search service with PostgreSQL full-text search + vector search (F010, F051)

import { db, messages, channels, actors, files, members } from "@commune/db";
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
} from "../../platform/permissions";
import type { SearchResults, SearchResult } from "@commune/types";
import type {
  AgentSearchOptions,
  AgentSearchResponse,
  AgentSearchResult,
  SearchFacets,
  SearchMode,
} from "@commune/types";
import { type Result, ok, err } from "../../platform/result";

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

export type SearchServiceResult<T> = Result<T, SearchErrorCode>;

// Search options from query parameters
export interface SearchOptions {
  q: string;
  mode?: SearchMode;
  channelId?: string;
  authorId?: string;
  before?: string;
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
  limit: number;
  offset: number;
}

/** Check if vector search is enabled and available */
function isVectorSearchEnabled(): boolean {
  return process.env.VECTOR_SEARCH_ENABLED === "true";
}

/** Resolve the effective search mode (fallback to keyword if vector not available) */
function resolveSearchMode(requested?: SearchMode): SearchMode {
  if (!requested || requested === "keyword") return "keyword";
  if (!isVectorSearchEnabled()) return "keyword";
  return requested;
}

// ============ Hybrid Search (F051) ============

interface HybridSearchResult {
  messageId: string;
  content: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string | null;
  authorAvatarUrl: string | null;
  channelId: string;
  channelName: string;
  createdAt: Date;
  editedAt: Date | null;
  similarity: number | null;
  rrfScore: number;
}

/**
 * Perform hybrid search combining keyword (tsvector) and semantic (pgvector) results using RRF.
 * Raw SQL for performance — combines two CTEs with Reciprocal Rank Fusion.
 */
async function hybridSearch(
  query: string,
  queryEmbedding: number[],
  allowedChannelIds: string[],
  options: {
    authorId?: string;
    before?: Date;
    after?: Date;
    hasLink?: boolean;
    hasFile?: boolean;
    inThread?: string;
    limit: number;
    offset: number;
  },
): Promise<{ results: HybridSearchResult[]; total: number }> {
  const embeddingStr = `[${queryEmbedding.join(",")}]`;

  const results = await db.execute(sql`
    WITH keyword_results AS (
      SELECT m.id,
             ts_rank(to_tsvector('english', m.content), plainto_tsquery('english', ${query})) AS rank,
             ROW_NUMBER() OVER (ORDER BY ts_rank(to_tsvector('english', m.content), plainto_tsquery('english', ${query})) DESC, m.created_at DESC) AS rn
      FROM messages m
      WHERE m.channel_id = ANY(${allowedChannelIds})
        AND m.deleted_at IS NULL
        AND to_tsvector('english', m.content) @@ plainto_tsquery('english', ${query})
        ${options.authorId ? sql`AND m.author_id = ${options.authorId}` : sql``}
        ${options.before ? sql`AND m.created_at < ${options.before}` : sql``}
        ${options.after ? sql`AND m.created_at > ${options.after}` : sql``}
        ${options.hasLink ? sql`AND m.content ~ 'https?://'` : sql``}
        ${options.inThread ? sql`AND m.thread_id = ${options.inThread}` : sql``}
        ${options.hasFile ? sql`AND m.id IN (SELECT DISTINCT message_id FROM files WHERE message_id IS NOT NULL)` : sql``}
      ORDER BY rank DESC, m.created_at DESC
      LIMIT 100
    ),
    semantic_results AS (
      SELECT e.source_id AS id,
             1 - (e.embedding <=> ${embeddingStr}::vector) AS similarity,
             ROW_NUMBER() OVER (ORDER BY e.embedding <=> ${embeddingStr}::vector) AS rn
      FROM embeddings e
      INNER JOIN messages m ON e.source_id = m.id AND e.source_type = 'message'
      WHERE m.channel_id = ANY(${allowedChannelIds})
        AND m.deleted_at IS NULL
        AND 1 - (e.embedding <=> ${embeddingStr}::vector) > 0.3
        ${options.authorId ? sql`AND m.author_id = ${options.authorId}` : sql``}
        ${options.before ? sql`AND m.created_at < ${options.before}` : sql``}
        ${options.after ? sql`AND m.created_at > ${options.after}` : sql``}
        ${options.hasLink ? sql`AND m.content ~ 'https?://'` : sql``}
        ${options.inThread ? sql`AND m.thread_id = ${options.inThread}` : sql``}
        ${options.hasFile ? sql`AND m.id IN (SELECT DISTINCT message_id FROM files WHERE message_id IS NOT NULL)` : sql``}
      ORDER BY e.embedding <=> ${embeddingStr}::vector
      LIMIT 100
    ),
    combined AS (
      SELECT COALESCE(k.id, s.id) AS message_id,
             COALESCE(1.0 / (60 + k.rn), 0) + COALESCE(1.0 / (60 + s.rn), 0) AS rrf_score,
             s.similarity
      FROM keyword_results k
      FULL OUTER JOIN semantic_results s ON k.id = s.id
    )
    SELECT c.message_id,
           m.content,
           m.author_id,
           a.username AS author_username,
           a.display_name AS author_display_name,
           a.avatar_url AS author_avatar_url,
           m.channel_id,
           ch.name AS channel_name,
           m.created_at,
           m.edited_at,
           c.similarity,
           c.rrf_score
    FROM combined c
    INNER JOIN messages m ON c.message_id = m.id
    INNER JOIN actors a ON m.author_id = a.id
    INNER JOIN channels ch ON m.channel_id = ch.id
    ORDER BY c.rrf_score DESC
    LIMIT ${options.limit}
    OFFSET ${options.offset}
  `);

  // Get total count from combined
  const countResult = await db.execute(sql`
    WITH keyword_results AS (
      SELECT m.id
      FROM messages m
      WHERE m.channel_id = ANY(${allowedChannelIds})
        AND m.deleted_at IS NULL
        AND to_tsvector('english', m.content) @@ plainto_tsquery('english', ${query})
        ${options.authorId ? sql`AND m.author_id = ${options.authorId}` : sql``}
        ${options.before ? sql`AND m.created_at < ${options.before}` : sql``}
        ${options.after ? sql`AND m.created_at > ${options.after}` : sql``}
        ${options.hasLink ? sql`AND m.content ~ 'https?://'` : sql``}
        ${options.inThread ? sql`AND m.thread_id = ${options.inThread}` : sql``}
        ${options.hasFile ? sql`AND m.id IN (SELECT DISTINCT message_id FROM files WHERE message_id IS NOT NULL)` : sql``}
    ),
    semantic_results AS (
      SELECT e.source_id AS id
      FROM embeddings e
      INNER JOIN messages m ON e.source_id = m.id AND e.source_type = 'message'
      WHERE m.channel_id = ANY(${allowedChannelIds})
        AND m.deleted_at IS NULL
        AND 1 - (e.embedding <=> ${embeddingStr}::vector) > 0.3
        ${options.authorId ? sql`AND m.author_id = ${options.authorId}` : sql``}
        ${options.before ? sql`AND m.created_at < ${options.before}` : sql``}
        ${options.after ? sql`AND m.created_at > ${options.after}` : sql``}
        ${options.hasLink ? sql`AND m.content ~ 'https?://'` : sql``}
        ${options.inThread ? sql`AND m.thread_id = ${options.inThread}` : sql``}
        ${options.hasFile ? sql`AND m.id IN (SELECT DISTINCT message_id FROM files WHERE message_id IS NOT NULL)` : sql``}
    )
    SELECT COUNT(DISTINCT id)::int AS total
    FROM (
      SELECT id FROM keyword_results
      UNION
      SELECT id FROM semantic_results
    ) all_results
  `);

  const rows = results as unknown as any[];
  const total = (countResult as unknown as any[])[0]?.total ?? 0;

  return {
    results: rows.map((r) => ({
      messageId: r.message_id,
      content: r.content,
      authorId: r.author_id,
      authorUsername: r.author_username,
      authorDisplayName: r.author_display_name,
      authorAvatarUrl: r.author_avatar_url,
      channelId: r.channel_id,
      channelName: r.channel_name,
      createdAt: new Date(r.created_at),
      editedAt: r.edited_at ? new Date(r.edited_at) : null,
      similarity: r.similarity ? Number(r.similarity) : null,
      rrfScore: Number(r.rrf_score),
    })),
    total,
  };
}

/**
 * Perform semantic-only search via pgvector.
 */
async function semanticSearch(
  queryEmbedding: number[],
  allowedChannelIds: string[],
  options: {
    authorId?: string;
    before?: Date;
    after?: Date;
    hasLink?: boolean;
    hasFile?: boolean;
    inThread?: string;
    limit: number;
    offset: number;
  },
): Promise<{ results: HybridSearchResult[]; total: number }> {
  const embeddingStr = `[${queryEmbedding.join(",")}]`;

  const results = await db.execute(sql`
    SELECT m.id AS message_id,
           m.content,
           m.author_id,
           a.username AS author_username,
           a.display_name AS author_display_name,
           a.avatar_url AS author_avatar_url,
           m.channel_id,
           ch.name AS channel_name,
           m.created_at,
           m.edited_at,
           1 - (e.embedding <=> ${embeddingStr}::vector) AS similarity
    FROM embeddings e
    INNER JOIN messages m ON e.source_id = m.id AND e.source_type = 'message'
    INNER JOIN actors a ON m.author_id = a.id
    INNER JOIN channels ch ON m.channel_id = ch.id
    WHERE m.channel_id = ANY(${allowedChannelIds})
      AND m.deleted_at IS NULL
      AND 1 - (e.embedding <=> ${embeddingStr}::vector) > 0.3
      ${options.authorId ? sql`AND m.author_id = ${options.authorId}` : sql``}
      ${options.before ? sql`AND m.created_at < ${options.before}` : sql``}
      ${options.after ? sql`AND m.created_at > ${options.after}` : sql``}
      ${options.hasLink ? sql`AND m.content ~ 'https?://'` : sql``}
      ${options.inThread ? sql`AND m.thread_id = ${options.inThread}` : sql``}
      ${options.hasFile ? sql`AND m.id IN (SELECT DISTINCT message_id FROM files WHERE message_id IS NOT NULL)` : sql``}
    ORDER BY e.embedding <=> ${embeddingStr}::vector
    LIMIT ${options.limit}
    OFFSET ${options.offset}
  `);

  const countResult = await db.execute(sql`
    SELECT COUNT(*)::int AS total
    FROM embeddings e
    INNER JOIN messages m ON e.source_id = m.id AND e.source_type = 'message'
    WHERE m.channel_id = ANY(${allowedChannelIds})
      AND m.deleted_at IS NULL
      AND 1 - (e.embedding <=> ${embeddingStr}::vector) > 0.3
      ${options.authorId ? sql`AND m.author_id = ${options.authorId}` : sql``}
      ${options.before ? sql`AND m.created_at < ${options.before}` : sql``}
      ${options.after ? sql`AND m.created_at > ${options.after}` : sql``}
      ${options.hasLink ? sql`AND m.content ~ 'https?://'` : sql``}
      ${options.inThread ? sql`AND m.thread_id = ${options.inThread}` : sql``}
      ${options.hasFile ? sql`AND m.id IN (SELECT DISTINCT message_id FROM files WHERE message_id IS NOT NULL)` : sql``}
  `);

  const rows = results as unknown as any[];
  const total = (countResult as unknown as any[])[0]?.total ?? 0;

  return {
    results: rows.map((r) => ({
      messageId: r.message_id,
      content: r.content,
      authorId: r.author_id,
      authorUsername: r.author_username,
      authorDisplayName: r.author_display_name,
      authorAvatarUrl: r.author_avatar_url,
      channelId: r.channel_id,
      channelName: r.channel_name,
      createdAt: new Date(r.created_at),
      editedAt: r.edited_at ? new Date(r.edited_at) : null,
      similarity: r.similarity ? Number(r.similarity) : null,
      rrfScore: r.similarity ? Number(r.similarity) : 0,
    })),
    total,
  };
}

/**
 * Safely get a query embedding, returning null on failure (graceful degradation).
 */
async function safeEmbedQuery(text: string): Promise<number[] | null> {
  try {
    const { embedQuery } = await import("../embeddings/embedding-service");
    return await embedQuery(text);
  } catch (error) {
    console.warn(
      "[search] Failed to generate query embedding, falling back to keyword:",
      error,
    );
    return null;
  }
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

  const mode = resolveSearchMode(options.mode);

  try {
    // 1. Get viewable text channels for user (voice channels don't have searchable messages)
    const channelResult = await getViewableChannelIds(userId, serverId, "text");
    if (!channelResult.ok) {
      return err(
        channelResult.error.code as SearchErrorCode,
        channelResult.error.message,
      );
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
          return err("PERMISSION_DENIED", "Cannot search in this channel");
        }
        console.warn(
          `[search] channelId ${channelId} passed direct permission check but was missing from getViewableChannelIds for user ${userId} in server ${serverId} — getViewableChannelIds may have a bug`,
        );
      }
      allowedChannelIds = [channelId];
    }

    // No accessible channels
    if (allowedChannelIds.length === 0) {
      return ok({ total: 0, results: [] });
    }

    // For semantic/hybrid modes, try to get embedding
    if (mode === "hybrid" || mode === "semantic") {
      const queryEmbedding = await safeEmbedQuery(q);

      if (queryEmbedding) {
        const searchOptions = {
          authorId,
          before: before ? normalizeDateParam(before, "before") : undefined,
          after: after ? normalizeDateParam(after, "after") : undefined,
          hasLink,
          hasFile,
          limit,
          offset,
        };

        const hybridResults =
          mode === "hybrid"
            ? await hybridSearch(
                q,
                queryEmbedding,
                allowedChannelIds,
                searchOptions,
              )
            : await semanticSearch(
                queryEmbedding,
                allowedChannelIds,
                searchOptions,
              );

        // Transform to standard search results
        const searchResults: SearchResult[] = hybridResults.results.map(
          (r) => ({
            message: {
              id: r.messageId,
              content: r.content,
              editedAt: r.editedAt?.toISOString() ?? null,
              createdAt: r.createdAt.toISOString(),
            },
            highlights: generateHighlights(r.content, q),
            channel: {
              id: r.channelId,
              name: r.channelName,
            },
            author: {
              id: r.authorId,
              username: r.authorUsername,
              displayName: r.authorDisplayName || r.authorUsername,
              avatarUrl: r.authorAvatarUrl,
            },
          }),
        );

        return ok({ total: hybridResults.total, results: searchResults });
      }
      // Fall through to keyword search if embedding failed
    }

    // Keyword-only search (original implementation)
    return keywordSearch(q, allowedChannelIds, {
      authorId,
      before,
      after,
      hasFile,
      hasLink,
      limit,
      offset,
    });
  } catch (error) {
    console.error("Search failed:", error);
    return err("INVALID_INPUT", "Search failed");
  }
}

/**
 * Keyword-only search using PostgreSQL full-text search (original implementation).
 */
async function keywordSearch(
  q: string,
  allowedChannelIds: string[],
  options: {
    authorId?: string;
    before?: string;
    after?: string;
    hasFile?: boolean;
    hasLink?: boolean;
    limit: number;
    offset: number;
  },
): Promise<SearchServiceResult<SearchResults>> {
  const { authorId, before, after, hasFile, hasLink, limit, offset } = options;

  // Build base conditions for search
  const conditions: ReturnType<typeof eq>[] = [
    inArray(messages.channelId, allowedChannelIds),
    isNull(messages.deletedAt),
  ];

  const searchCondition = sql`to_tsvector('english', ${messages.content}) @@ plainto_tsquery('english', ${q})`;

  if (authorId) {
    conditions.push(eq(messages.authorId, authorId));
  }
  if (before) {
    conditions.push(
      lt(messages.createdAt, normalizeDateParam(before, "before")),
    );
  }
  if (after) {
    conditions.push(gt(messages.createdAt, normalizeDateParam(after, "after")));
  }
  if (hasLink) {
    conditions.push(sql`${messages.content} ~ 'https?://'`);
  }

  let results;

  if (hasFile) {
    const messagesWithFiles = db
      .selectDistinct({ messageId: files.messageId })
      .from(files)
      .where(isNotNull(files.messageId));

    results = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
        channel: {
          id: channels.id,
          name: channels.name,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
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
    results = await db
      .select({
        message: messages,
        author: {
          id: actors.id,
          username: actors.username,
          displayName: actors.displayName,
          avatarUrl: actors.avatarUrl,
        },
        channel: {
          id: channels.id,
          name: channels.name,
        },
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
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

  // Get total count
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

  // Transform results with highlights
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

  return ok({ total, results: searchResults });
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
  const result = await db
    .select({ id: actors.id })
    .from(actors)
    .innerJoin(members, eq(actors.id, members.userId))
    .where(and(eq(members.serverId, serverId), eq(actors.username, username)))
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
 * F051: Supports hybrid (keyword + semantic) and semantic-only search modes.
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

  const mode = resolveSearchMode(options.mode);
  const limit = Math.min(rawLimit, 100);

  try {
    // 1. Get viewable text channels (voice channels don't have searchable messages)
    const channelResult = await getViewableChannelIds(userId, serverId, "text");
    if (!channelResult.ok) {
      return err(
        channelResult.error.code as SearchErrorCode,
        channelResult.error.message,
      );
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
        return ok({ total: 0, results: [] });
      }
    }

    if (allowedChannelIds.length === 0) {
      return ok({ total: 0, results: [] });
    }

    // Resolve 'from' username to authorId
    let authorId: string | undefined;
    if (from) {
      const resolved = await resolveUsernameToId(from, serverId);
      if (resolved) {
        authorId = resolved;
      } else {
        return ok({ total: 0, results: [] });
      }
    }

    // For semantic/hybrid modes, try to get embedding
    if (mode === "hybrid" || mode === "semantic") {
      const queryEmbedding = await safeEmbedQuery(q);

      if (queryEmbedding) {
        const searchOptions = {
          authorId,
          before: before ? normalizeDateParam(before, "before") : undefined,
          after: after ? normalizeDateParam(after, "after") : undefined,
          hasLink,
          hasFile,
          inThread,
          limit,
          offset,
        };

        const hybridResults =
          mode === "hybrid"
            ? await hybridSearch(
                q,
                queryEmbedding,
                allowedChannelIds,
                searchOptions,
              )
            : await semanticSearch(
                queryEmbedding,
                allowedChannelIds,
                searchOptions,
              );

        const agentResults: AgentSearchResult[] = hybridResults.results.map(
          (r) => ({
            message: {
              id: r.messageId,
              content: truncateContent(r.content, 300),
              authorName: r.authorUsername,
              authorId: r.authorId,
              createdAt: r.createdAt.toISOString(),
              editedAt: r.editedAt?.toISOString() ?? null,
            },
            channelName: r.channelName,
            highlights: generatePlainHighlights(r.content, q),
            similarity: r.similarity ?? undefined,
          }),
        );

        const response: AgentSearchResponse = {
          total: hybridResults.total,
          results: agentResults,
        };

        // Facets still use keyword search (simpler, more predictable)
        if (includeFacets && hybridResults.total > 0) {
          response.facets = await getSearchFacets(
            q,
            allowedChannelIds,
            authorId,
            before,
            after,
            hasLink,
            hasFile,
            inThread,
          );
        }

        return ok(response);
      }
      // Fall through to keyword search
    }

    // Keyword-only search (original logic)
    return keywordSearchForAgent(q, allowedChannelIds, {
      authorId,
      before,
      after,
      hasFile,
      hasLink,
      limit,
      offset,
      includeFacets,
      inThread,
    });
  } catch (error) {
    console.error("Agent search failed:", error);
    return err("INVALID_INPUT", "Search failed");
  }
}

/**
 * Keyword-only agent search (original implementation extracted).
 */
async function keywordSearchForAgent(
  q: string,
  allowedChannelIds: string[],
  options: {
    authorId?: string;
    before?: string;
    after?: string;
    hasFile?: boolean;
    hasLink?: boolean;
    limit: number;
    offset: number;
    includeFacets: boolean;
    inThread?: string;
  },
): Promise<SearchServiceResult<AgentSearchResponse>> {
  const {
    authorId,
    before,
    after,
    hasFile,
    hasLink,
    limit,
    offset,
    includeFacets,
    inThread,
  } = options;

  const conditions: ReturnType<typeof eq>[] = [
    inArray(messages.channelId, allowedChannelIds),
    isNull(messages.deletedAt),
  ];

  const searchCondition = sql`to_tsvector('english', ${messages.content}) @@ plainto_tsquery('english', ${q})`;

  if (authorId) {
    conditions.push(eq(messages.authorId, authorId));
  }
  if (before) {
    conditions.push(
      lt(messages.createdAt, normalizeDateParam(before, "before")),
    );
  }
  if (after) {
    conditions.push(gt(messages.createdAt, normalizeDateParam(after, "after")));
  }
  if (hasLink) {
    conditions.push(sql`${messages.content} ~ 'https?://'`);
  }
  if (inThread) {
    conditions.push(eq(messages.threadId, inThread));
  }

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
        id: actors.id,
        username: actors.username,
      },
      channel: {
        id: channels.id,
        name: channels.name,
      },
    })
    .from(messages)
    .innerJoin(actors, eq(messages.authorId, actors.id))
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

  const countResult = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(messages)
    .where(baseCondition);
  const total = countResult[0]?.count ?? 0;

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
          name: actors.username,
          count: sql<number>`count(*)::int`,
        })
        .from(messages)
        .innerJoin(actors, eq(messages.authorId, actors.id))
        .where(baseCondition)
        .groupBy(actors.username)
        .orderBy(desc(sql`count(*)`))
        .limit(10),
    ]);

    response.facets = {
      byChannel: channelFacets,
      byAuthor: authorFacets,
    };
  }

  return ok(response);
}

/**
 * Get search facets using keyword search (used by hybrid search for facets).
 */
async function getSearchFacets(
  q: string,
  allowedChannelIds: string[],
  authorId?: string,
  before?: string,
  after?: string,
  hasLink?: boolean,
  hasFile?: boolean,
  inThread?: string,
): Promise<SearchFacets> {
  const conditions: ReturnType<typeof eq>[] = [
    inArray(messages.channelId, allowedChannelIds),
    isNull(messages.deletedAt),
  ];

  const searchCondition = sql`to_tsvector('english', ${messages.content}) @@ plainto_tsquery('english', ${q})`;

  if (authorId) conditions.push(eq(messages.authorId, authorId));
  if (before)
    conditions.push(
      lt(messages.createdAt, normalizeDateParam(before, "before")),
    );
  if (after)
    conditions.push(gt(messages.createdAt, normalizeDateParam(after, "after")));
  if (hasLink) conditions.push(sql`${messages.content} ~ 'https?://'`);
  if (inThread) conditions.push(eq(messages.threadId, inThread));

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
        name: actors.username,
        count: sql<number>`count(*)::int`,
      })
      .from(messages)
      .innerJoin(actors, eq(messages.authorId, actors.id))
      .where(baseCondition)
      .groupBy(actors.username)
      .orderBy(desc(sql`count(*)`))
      .limit(10),
  ]);

  return {
    byChannel: channelFacets,
    byAuthor: authorFacets,
  };
}
