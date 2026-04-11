// F045d: Artifact Service
// CRUD operations for agent-produced artifacts (HTML, markdown, JSON, image, text)

import { logBackgroundError } from "../../platform/background-tasks";
import {
  db,
  artifacts,
  messageArtifactRefs,
  agents,
  members,
  users,
  servers,
  eq,
  and,
  desc,
  lt,
  sql,
  inArray,
  asc,
} from "@commune/db";
import type { ArtifactRecord } from "@commune/db";
import type { Artifact, ArtifactType, ArtifactRef } from "@commune/types";
import { Permissions } from "@commune/types";
import { checkPermission } from "../../platform/permissions";
import { broadcastToServer } from "../../ws/connection-manager";
import sanitizeHtmlLib from "sanitize-html";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "agents"]);

const MAX_CONTENT_SIZE = 5 * 1024 * 1024; // 5MB
const MAX_TITLE_LENGTH = 255;
const MAX_SUMMARY_LENGTH = 500;
const VALID_TYPES: ArtifactType[] = [
  "html",
  "markdown",
  "json",
  "image",
  "text",
];

/**
 * Convert a DB artifact record to the public Artifact type with ISO dates.
 */
function formatArtifact(record: ArtifactRecord): Artifact {
  return {
    id: record.id,
    authorId: record.authorId,
    serverId: record.serverId,
    channelId: record.channelId,
    type: record.type as ArtifactType,
    title: record.title,
    summary: record.summary,
    content: record.content,
    metadata: record.metadata,
    pinned: record.pinned,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * HTML sanitization using sanitize-html library.
 */
function sanitizeHtml(html: string): string {
  return sanitizeHtmlLib(html, {
    allowedTags: [
      "div",
      "span",
      "p",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "a",
      "img",
      "ul",
      "ol",
      "li",
      "table",
      "tr",
      "td",
      "th",
      "pre",
      "code",
      "blockquote",
      "br",
      "hr",
      "em",
      "strong",
      "b",
      "i",
      "u",
      "s",
      "sub",
      "sup",
      "dl",
      "dt",
      "dd",
      "figure",
      "figcaption",
      "details",
      "summary",
    ],
    allowedAttributes: {
      "*": ["class", "id"],
      a: ["href", "title"],
      img: ["src", "alt", "title", "width", "height"],
      td: ["colspan", "rowspan"],
      th: ["colspan", "rowspan"],
    },
    allowedSchemes: ["http", "https"],
    allowedSchemesByTag: {
      img: ["http", "https", "data"],
    },
  });
}

/**
 * Create a new artifact.
 */
export async function createArtifact(
  authorId: string,
  data: {
    serverId: string;
    channelId?: string;
    type: ArtifactType;
    title: string;
    summary?: string;
    content: string;
    metadata?: Record<string, unknown>;
  },
): Promise<Result<Artifact>> {
  // Validate type
  if (!VALID_TYPES.includes(data.type)) {
    return err("INVALID_TYPE", `Invalid artifact type: ${data.type}`);
  }

  // Validate content size
  if (Buffer.byteLength(data.content, "utf8") > MAX_CONTENT_SIZE) {
    return err("CONTENT_TOO_LARGE", "Content exceeds 5MB limit");
  }

  // Validate title length
  if (data.title.length > MAX_TITLE_LENGTH) {
    return err(
      "TITLE_TOO_LONG",
      `Title exceeds ${MAX_TITLE_LENGTH} characters`,
    );
  }

  // Validate summary length
  if (data.summary && data.summary.length > MAX_SUMMARY_LENGTH) {
    return err(
      "SUMMARY_TOO_LONG",
      `Summary exceeds ${MAX_SUMMARY_LENGTH} characters`,
    );
  }

  // Verify author is a member of the server
  const membership = await db.query.members.findFirst({
    where: and(
      eq(members.userId, authorId),
      eq(members.serverId, data.serverId),
    ),
  });

  if (!membership) {
    return err(
      "NOT_MEMBER",
      "You must be a member of this server to create artifacts",
    );
  }

  // Insert artifact
  const [record] = await db
    .insert(artifacts)
    .values({
      authorId,
      serverId: data.serverId,
      channelId: data.channelId ?? null,
      type: data.type,
      title: data.title,
      summary: data.summary ?? null,
      content: data.content,
      metadata: data.metadata ?? null,
    })
    .returning();

  if (!record) {
    return err("CREATE_FAILED", "Failed to create artifact");
  }

  const artifact = formatArtifact(record);

  // Broadcast artifact:created event to server
  broadcastToServer(data.serverId, {
    type: "artifact:created",
    artifact,
  });

  // F051: Queue embedding for vector search (fire-and-forget)
  import("../embeddings/embedding-service")
    .then((mod) => mod.queueEmbedding("artifact", record.id))
    .catch(logBackgroundError("artifact-embedding-queue"));

  return ok(artifact);
}

/**
 * Get a single artifact by ID.
 */
export async function getArtifact(id: string): Promise<Result<Artifact>> {
  const record = await db.query.artifacts.findFirst({
    where: eq(artifacts.id, id),
  });

  if (!record) {
    return err("NOT_FOUND", "Artifact not found");
  }

  return ok(formatArtifact(record));
}

/**
 * List artifacts with filters and cursor-based pagination.
 */
export async function listArtifacts(options: {
  serverId: string;
  authorId?: string;
  channelId?: string;
  type?: ArtifactType;
  search?: string;
  limit?: number;
  before?: string;
}): Promise<Result<{ artifacts: Artifact[]; hasMore: boolean }>> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);

  // Build conditions
  const conditions = [eq(artifacts.serverId, options.serverId)];

  if (options.authorId) {
    conditions.push(eq(artifacts.authorId, options.authorId));
  }
  if (options.channelId) {
    conditions.push(eq(artifacts.channelId, options.channelId));
  }
  if (options.type) {
    conditions.push(eq(artifacts.type, options.type));
  }
  if (options.before) {
    conditions.push(lt(artifacts.createdAt, new Date(options.before)));
  }
  // F051: Full-text search across title and summary
  if (options.search) {
    conditions.push(
      sql`(to_tsvector('english', ${artifacts.title}) @@ plainto_tsquery('english', ${options.search})
        OR to_tsvector('english', COALESCE(${artifacts.summary}, '')) @@ plainto_tsquery('english', ${options.search}))`,
    );
  }

  // Fetch one extra to determine hasMore
  const records = await db
    .select()
    .from(artifacts)
    .where(and(...conditions))
    .orderBy(desc(artifacts.createdAt))
    .limit(limit + 1);

  const hasMore = records.length > limit;
  const page = hasMore ? records.slice(0, limit) : records;

  return ok({
    artifacts: page.map(formatArtifact),
    hasMore,
  });
}

/**
 * Update an artifact (only the author can update).
 */
export async function updateArtifact(
  id: string,
  requesterId: string,
  data: {
    title?: string;
    summary?: string;
    content?: string;
    metadata?: Record<string, unknown>;
    pinned?: boolean;
  },
): Promise<Result<Artifact>> {
  // Find the artifact
  const existing = await db.query.artifacts.findFirst({
    where: eq(artifacts.id, id),
  });

  if (!existing) {
    return err("NOT_FOUND", "Artifact not found");
  }

  // Only the author can update
  if (existing.authorId !== requesterId) {
    return err("FORBIDDEN", "Only the artifact author can update it");
  }

  // Validate content size if provided
  if (
    data.content &&
    Buffer.byteLength(data.content, "utf8") > MAX_CONTENT_SIZE
  ) {
    return err("CONTENT_TOO_LARGE", "Content exceeds 5MB limit");
  }

  // Validate title length if provided
  if (data.title && data.title.length > MAX_TITLE_LENGTH) {
    return err(
      "TITLE_TOO_LONG",
      `Title exceeds ${MAX_TITLE_LENGTH} characters`,
    );
  }

  // Validate summary length if provided
  if (data.summary && data.summary.length > MAX_SUMMARY_LENGTH) {
    return err(
      "SUMMARY_TOO_LONG",
      `Summary exceeds ${MAX_SUMMARY_LENGTH} characters`,
    );
  }

  // Build update set
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (data.title !== undefined) updates.title = data.title;
  if (data.summary !== undefined) updates.summary = data.summary;
  if (data.content !== undefined) updates.content = data.content;
  if (data.metadata !== undefined) updates.metadata = data.metadata;
  if (data.pinned !== undefined) updates.pinned = data.pinned;

  const [updated] = await db
    .update(artifacts)
    .set(updates)
    .where(eq(artifacts.id, id))
    .returning();

  if (!updated) {
    return err("UPDATE_FAILED", "Failed to update artifact");
  }

  const artifact = formatArtifact(updated);

  // Broadcast artifact:updated event to server
  broadcastToServer(existing.serverId, {
    type: "artifact:updated",
    artifact,
  });

  // F051: Re-embed on update (fire-and-forget)
  import("../embeddings/embedding-service")
    .then((mod) => mod.queueEmbedding("artifact", id))
    .catch(logBackgroundError("artifact-embedding-requeue"));

  return ok(artifact);
}

/**
 * Delete an artifact.
 * Allowed by: artifact author, agent owner, server owner, or users with MANAGE_ARTIFACTS.
 */
export async function deleteArtifact(
  id: string,
  requesterId: string,
  hasManagePermission: boolean = false,
): Promise<Result<{ deleted: true }>> {
  const existing = await db.query.artifacts.findFirst({
    where: eq(artifacts.id, id),
    columns: { id: true, authorId: true, serverId: true },
  });

  if (!existing) {
    return err("NOT_FOUND", "Artifact not found");
  }

  // Allow deletion by: artifact author, MANAGE_ARTIFACTS permission, agent owner, or server owner
  if (existing.authorId !== requesterId && !hasManagePermission) {
    const [agentRecord, server] = await Promise.all([
      db.query.agents.findFirst({
        where: eq(agents.actorId, existing.authorId),
        columns: { ownerId: true },
      }),
      db.query.servers.findFirst({
        where: eq(servers.id, existing.serverId),
        columns: { ownerId: true },
      }),
    ]);

    const isAgentOwner = agentRecord?.ownerId === requesterId;
    const isServerOwner = server?.ownerId === requesterId;

    if (!isAgentOwner && !isServerOwner) {
      return err(
        "FORBIDDEN",
        "Only the artifact author, agent owner, server owner, or users with Manage Artifacts permission can delete it",
      );
    }
  }

  await db.delete(artifacts).where(eq(artifacts.id, id));

  // F051: Remove embedding on delete (fire-and-forget)
  import("../embeddings/embedding-service")
    .then((mod) => mod.removeEmbedding("artifact", id))
    .catch(logBackgroundError("artifact-embedding-remove"));

  // Broadcast artifact:deleted event to server
  broadcastToServer(existing.serverId, {
    type: "artifact:deleted",
    artifactId: id,
    serverId: existing.serverId,
  });

  return ok({ deleted: true as const });
}

/**
 * Render an artifact for sandboxed display.
 * For HTML artifacts, sanitizes content and returns raw HTML.
 * For other types, returns the content with type metadata.
 */
export async function renderArtifact(
  id: string,
): Promise<Result<{ content: string; type: ArtifactType; title: string }>> {
  const record = await db.query.artifacts.findFirst({
    where: eq(artifacts.id, id),
    columns: { content: true, type: true, title: true },
  });

  if (!record) {
    return err("NOT_FOUND", "Artifact not found");
  }

  const type = record.type as ArtifactType;
  const content =
    type === "html" ? sanitizeHtml(record.content) : record.content;

  return ok({ content, type, title: record.title });
}

const REF_SUMMARY_MAX_LENGTH = 100;

/**
 * Batch-load artifact references for multiple messages.
 * Single JOIN query to avoid N+1. Groups results by message ID.
 */
export async function getArtifactRefsForMessages(
  messageIds: string[],
): Promise<Map<string, ArtifactRef[]>> {
  const result = new Map<string, ArtifactRef[]>();

  if (messageIds.length === 0) {
    return result;
  }

  try {
    const rows = await db
      .select({
        messageId: messageArtifactRefs.messageId,
        artifactId: artifacts.id,
        type: artifacts.type,
        title: artifacts.title,
        summary: artifacts.summary,
        authorId: artifacts.authorId,
        createdAt: artifacts.createdAt,
        position: messageArtifactRefs.position,
      })
      .from(messageArtifactRefs)
      .innerJoin(artifacts, eq(messageArtifactRefs.artifactId, artifacts.id))
      .where(inArray(messageArtifactRefs.messageId, messageIds))
      .orderBy(asc(messageArtifactRefs.position));

    // Group by message ID
    for (const row of rows) {
      const ref: ArtifactRef = {
        id: row.artifactId,
        type: row.type as ArtifactType,
        title: row.title,
        summary: row.summary
          ? row.summary.length > REF_SUMMARY_MAX_LENGTH
            ? row.summary.slice(0, REF_SUMMARY_MAX_LENGTH)
            : row.summary
          : null,
        authorId: row.authorId,
        createdAt: row.createdAt.toISOString(),
      };

      const existing = result.get(row.messageId) || [];
      existing.push(ref);
      result.set(row.messageId, existing);
    }

    return result;
  } catch (error) {
    log.warn("Failed to get artifact refs for messages", { error });
    return result;
  }
}

/**
 * Link artifact references to a message with positional ordering.
 */
export async function linkArtifactRefsToMessage(
  artifactIds: string[],
  messageId: string,
): Promise<void> {
  if (artifactIds.length === 0) return;

  const values = artifactIds.map((artifactId, index) => ({
    messageId,
    artifactId,
    position: index,
  }));

  await db.insert(messageArtifactRefs).values(values);
}

/**
 * Validate artifact references before linking to a message.
 * Checks existence, server scope, and VIEW_ARTIFACTS permission.
 */
export async function validateArtifactRefs(
  artifactIds: string[],
  serverId: string,
  userId: string,
): Promise<Result<void, string>> {
  // Check VIEW_ARTIFACTS permission
  const permCheck = await checkPermission(
    userId,
    serverId,
    Permissions.VIEW_ARTIFACTS,
    "You do not have permission to view artifacts",
  );
  if (!permCheck.ok) {
    return err("PERMISSION_DENIED", permCheck.error.message);
  }

  // Batch-fetch all artifacts by IDs
  const found = await db.query.artifacts.findMany({
    where: inArray(artifacts.id, artifactIds),
  });

  // Verify count matches (missing = not found)
  if (found.length !== artifactIds.length) {
    return err("INVALID_INPUT", "One or more artifact IDs not found");
  }

  // Verify all artifacts belong to the same server
  for (const artifact of found) {
    if (artifact.serverId !== serverId) {
      return err(
        "INVALID_INPUT",
        "Cannot reference artifacts from another server",
      );
    }
  }

  return ok(undefined);
}
