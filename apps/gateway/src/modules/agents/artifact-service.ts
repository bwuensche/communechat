// F045d: Artifact Service
// CRUD operations for agent-produced artifacts (HTML, markdown, JSON, image, text)

import { logBackgroundError } from "../../platform/background-tasks";
import {
  db,
  actors,
  artifacts,
  artifactVersions,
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
import type {
  ArtifactRecord,
  ArtifactVersionRecord,
  NewArtifactVersion,
} from "@commune/db";
import type {
  Artifact,
  ArtifactType,
  ArtifactRef,
  ArtifactVersion,
  ArtifactVersionWithContent,
  ArtifactEditLock,
  ServerSettings,
} from "@commune/types";
import { Permissions, resolveArtifactRetentionCap } from "@commune/types";
import { checkPermission } from "../../platform/permissions";
import {
  broadcastToServer,
  broadcastToChannel,
} from "../../ws/connection-manager";
import sanitizeHtmlLib from "sanitize-html";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import type { MetricsCounter } from "@commune/gateway-shared";
import { peekArtifactLock } from "./artifact-lock-redis";
import { createAuditLog } from "../admin/audit-service";

const log = getLogger(["commune", "gateway", "agents"]);

let artifactSaveCounter: MetricsCounter | null = null;
/** Inject the `artifact_save_total` counter (F059 pattern). */
export function setArtifactSaveMetrics(c: MetricsCounter): void {
  artifactSaveCounter = c;
}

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
 * F063: Always includes `collaborationMode`. `versionCount` is attached
 * by callers that have already counted the rows (avoid N+1).
 */
function formatArtifact(
  record: ArtifactRecord,
  extras?: {
    versionCount?: number;
    currentEditLock?: ArtifactEditLock | null;
  },
): Artifact {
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
    collaborationMode:
      (record.collaborationMode as "solo" | "realtime") ?? "solo",
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    ...(extras?.versionCount !== undefined
      ? { versionCount: extras.versionCount }
      : {}),
    ...(extras?.currentEditLock !== undefined
      ? { currentEditLock: extras.currentEditLock }
      : {}),
  };
}

/**
 * Shape a DB artifact_versions row (metadata only, no content) for list responses.
 */
function toVersionMeta(record: ArtifactVersionRecord): ArtifactVersion {
  return {
    id: record.id,
    artifactId: record.artifactId,
    versionNumber: record.versionNumber,
    editorId: record.editorId,
    title: record.title,
    summary: record.summary,
    createdAt: record.createdAt.toISOString(),
  };
}

function toVersionWithContent(
  record: ArtifactVersionRecord,
): ArtifactVersionWithContent {
  return {
    ...toVersionMeta(record),
    content: record.content,
  };
}

/**
 * F063: Centralized broadcast helper for artifact events.
 *
 * Decides fan-out scope based on the artifact's `channelId`:
 *   - channel-scoped artifact (`channelId !== null`) → `broadcastToChannel`
 *     (security I-002: fan-out only to subscribers who can view the channel)
 *   - server-scoped artifact (`channelId === null`) → `broadcastToServer`
 *
 * All artifact events (`artifact:created`, `artifact:updated`, `artifact:deleted`,
 * `artifact:lock_acquired`, `artifact:lock_released`) should route through here
 * so the channel/server decision is consistent across the service and the new
 * F063 lock routes. Errors from `broadcastToChannel` (which is async) are logged
 * and swallowed — broadcast failure must not abort the route response.
 */
export function broadcastArtifactEvent(
  serverId: string,
  channelId: string | null,
  event: unknown,
): void {
  if (channelId) {
    void broadcastToChannel(channelId, serverId, event).catch((error) => {
      log.error("Failed to broadcast artifact event to channel", {
        error,
        channelId,
        serverId,
      });
    });
    return;
  }
  broadcastToServer(serverId, event);
}

async function countArtifactVersions(artifactId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(artifactVersions)
    .where(eq(artifactVersions.artifactId, artifactId));
  return row?.count ?? 0;
}

/**
 * Look up an actor's username + display name so live events and lock
 * responses can label editors with human-friendly text instead of UUIDs.
 * Returns `null` fields when the actor cannot be found; callers should fall
 * back to the id.
 */
export async function fetchEditorIdentity(
  editorId: string,
): Promise<{
  editorUsername: string | null;
  editorDisplayName: string | null;
}> {
  const row = await db
    .select({
      username: actors.username,
      displayName: actors.displayName,
    })
    .from(actors)
    .where(eq(actors.id, editorId))
    .limit(1);
  const actor = row[0];
  if (!actor) return { editorUsername: null, editorDisplayName: null };
  return {
    editorUsername: actor.username,
    editorDisplayName: actor.displayName ?? null,
  };
}

/**
 * Batched version-count lookup for a list of artifact IDs.
 * Returns a `Map<artifactId, count>` so callers can merge into `formatArtifact`
 * without issuing N+1 queries.
 */
async function countArtifactVersionsBatch(
  artifactIds: string[],
): Promise<Map<string, number>> {
  if (artifactIds.length === 0) return new Map();
  const rows = await db
    .select({
      artifactId: artifactVersions.artifactId,
      count: sql<number>`count(*)::int`,
    })
    .from(artifactVersions)
    .where(inArray(artifactVersions.artifactId, artifactIds))
    .groupBy(artifactVersions.artifactId);
  return new Map(rows.map((r) => [r.artifactId, r.count]));
}

/**
 * Resolve a server's retention cap from DB (with defensive clamping).
 * The pruning logic reads this value at save time, not a hard constant.
 */
async function getRetentionCap(serverId: string): Promise<number> {
  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
    columns: { settings: true },
  });
  return resolveArtifactRetentionCap(
    (server?.settings as ServerSettings | null) ?? null,
  );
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

  // F063 / ARCH-011: seed v1 synchronously so the version history is coherent
  // from the moment the artifact is visible. Pre-existing artifacts are handled
  // by a deferred backfill job, but new artifacts get their v1 row here.
  try {
    await db.insert(artifactVersions).values({
      artifactId: record.id,
      versionNumber: 1,
      content: record.content,
      title: record.title,
      summary: record.summary,
      editorId: authorId,
    });
  } catch (error) {
    log.error("Failed to seed v1 artifact version", {
      error,
      artifactId: record.id,
    });
  }

  const artifact = formatArtifact(record, { versionCount: 1 });

  // Broadcast artifact:created event — channel-scoped when possible (I-002).
  broadcastArtifactEvent(record.serverId, record.channelId, {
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

  const versionCount = await countArtifactVersions(id);
  return ok(formatArtifact(record, { versionCount }));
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

  // Batch version counts so the history tab label is accurate from first render
  // instead of waiting for a save / restore to populate `versionCount`.
  const versionCounts = await countArtifactVersionsBatch(
    page.map((record) => record.id),
  );

  return ok({
    artifacts: page.map((record) =>
      formatArtifact(record, {
        versionCount: versionCounts.get(record.id) ?? 0,
      }),
    ),
    hasMore,
  });
}

/**
 * F063: Save path — handles content saves (new version row), metadata-only
 * saves (no new version), type guard for html/image (I-005), saveNonce dedup
 * (I-004), lock CAS (ARCH-005), retention pruning, audit-log emission, and WS
 * broadcast.
 *
 * Permission dispatch (H-001) is the caller's responsibility. The route handler
 * MUST run `checkChannelEditArtifacts` (when `channelId` is set) or
 * `checkEditArtifactsPermission` (otherwise) BEFORE calling this function, with
 * author-identity fallback on permission failure.
 */
export async function saveArtifactWithVersion(
  id: string,
  requesterId: string,
  data: {
    title?: string;
    summary?: string;
    content?: string;
    metadata?: Record<string, unknown>;
    pinned?: boolean;
    saveNonce?: string;
  },
): Promise<Result<Artifact>> {
  try {
    // 1. Load the artifact.
    const existing = await db.query.artifacts.findFirst({
      where: eq(artifacts.id, id),
    });
    if (!existing) {
      return err("NOT_FOUND", "Artifact not found");
    }

    // 2. I-005: html/image MUST reject content edits.
    const isContentChange = data.content !== undefined;
    if (
      isContentChange &&
      (existing.type === "html" || existing.type === "image")
    ) {
      return err(
        "UNSUPPORTED_TYPE",
        `Artifact type '${existing.type}' does not support content edits`,
      );
    }

    // 3. Size / length validation (defense in depth — zod also enforces at route).
    if (
      data.content !== undefined &&
      Buffer.byteLength(data.content, "utf8") > MAX_CONTENT_SIZE
    ) {
      return err("CONTENT_TOO_LARGE", "Content exceeds 5MB limit");
    }
    if (data.title !== undefined && data.title.length > MAX_TITLE_LENGTH) {
      return err(
        "TITLE_TOO_LONG",
        `Title exceeds ${MAX_TITLE_LENGTH} characters`,
      );
    }
    if (
      data.summary !== undefined &&
      data.summary.length > MAX_SUMMARY_LENGTH
    ) {
      return err(
        "SUMMARY_TOO_LONG",
        `Summary exceeds ${MAX_SUMMARY_LENGTH} characters`,
      );
    }

    // 4. Lock CAS (ARCH-005). Only enforced in 'solo' mode (ARCH-013). Both
    //    content AND metadata-only saves honor the lock (spec R2). If a
    //    different user holds the lock, reject with 409 LOCK_HELD.
    if ((existing.collaborationMode ?? "solo") === "solo") {
      const currentLock = await peekArtifactLock(id);
      if (currentLock && currentLock.editorId !== requesterId) {
        return err(
          "LOCK_HELD",
          "Another user currently holds the edit lock on this artifact",
        );
      }
    }

    // 5. saveNonce dedup (I-004): replay if this (artifact, nonce) already wrote.
    if (data.saveNonce && isContentChange) {
      const existingNonceRow = await db.query.artifactVersions.findFirst({
        where: and(
          eq(artifactVersions.artifactId, id),
          eq(artifactVersions.saveNonce, data.saveNonce),
        ),
      });
      if (existingNonceRow) {
        const refreshed = await db.query.artifacts.findFirst({
          where: eq(artifacts.id, id),
        });
        if (!refreshed) return err("NOT_FOUND", "Artifact not found");
        const versionCount = await countArtifactVersions(id);
        return ok(formatArtifact(refreshed, { versionCount }));
      }
    }

    // 6. Determine change flags (for audit + version-row decision).
    const titleChanged =
      data.title !== undefined && data.title !== existing.title;
    const summaryChanged =
      data.summary !== undefined && data.summary !== existing.summary;
    const contentChanged =
      data.content !== undefined && data.content !== existing.content;

    // 7. Apply the DB write to the artifacts row.
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) updates.title = data.title;
    if (data.summary !== undefined) updates.summary = data.summary;
    if (data.content !== undefined) updates.content = data.content;
    if (data.metadata !== undefined) updates.metadata = data.metadata;
    if (data.pinned !== undefined) updates.pinned = data.pinned;

    const [updatedRow] = await db
      .update(artifacts)
      .set(updates)
      .where(eq(artifacts.id, id))
      .returning();

    if (!updatedRow) {
      return err("UPDATE_FAILED", "Failed to update artifact");
    }

    // 8. Version-row creation — only when content changed.
    let newVersionNumber: number | undefined;
    if (contentChanged) {
      const [maxRow] = await db
        .select({
          max: sql<number | null>`MAX(${artifactVersions.versionNumber})`,
        })
        .from(artifactVersions)
        .where(eq(artifactVersions.artifactId, id));

      newVersionNumber = (maxRow?.max ?? 0) + 1;

      const versionInsert: NewArtifactVersion = {
        artifactId: id,
        versionNumber: newVersionNumber,
        content: updatedRow.content,
        title: updatedRow.title,
        summary: updatedRow.summary,
        editorId: requesterId,
        saveNonce: data.saveNonce ?? null,
      };

      try {
        await db.insert(artifactVersions).values(versionInsert);
      } catch (insertError) {
        // Nonce partial-unique index race — a concurrent retry won. Treat as replay.
        if (
          data.saveNonce &&
          String(insertError).includes("artifact_versions_unique_save_nonce")
        ) {
          log.info("saveNonce dedup race caught at insert time", {
            artifactId: id,
          });
        } else {
          log.error("Failed to insert artifact version row", {
            error: insertError,
            artifactId: id,
          });
          return err("UPDATE_FAILED", "Failed to save artifact version");
        }
      }

      // 9. Retention prune — keep only the newest N versions (server setting).
      const retentionCap = await getRetentionCap(existing.serverId);
      try {
        const pruned = await db.execute(sql`
          DELETE FROM artifact_versions
          WHERE id IN (
            SELECT id FROM artifact_versions
            WHERE artifact_id = ${id}
            ORDER BY version_number DESC
            OFFSET ${retentionCap}
          )
        `);
        if ((pruned as unknown as { count?: number }).count) {
          artifactSaveCounter?.inc({ type: "prune" });
        }
      } catch (pruneError) {
        log.error("Failed to prune older artifact versions", {
          error: pruneError,
          artifactId: id,
          retentionCap,
        });
      }
    }

    // 10. Shape response.
    const versionCount = await countArtifactVersions(id);
    const artifact = formatArtifact(updatedRow, { versionCount });

    // Emit save counter with the semantic type of this save.
    const saveType = contentChanged
      ? "content"
      : titleChanged || summaryChanged
        ? "metadata"
        : "noop";
    artifactSaveCounter?.inc({ type: saveType });

    // 11. Broadcast — channel-scoped when possible (I-002).
    // Include editor identity so viewers can render "Updated by <name>" without
    // a follow-up lookup (UI falls back to the UUID if these are null).
    const editorIdentity = await fetchEditorIdentity(requesterId);
    broadcastArtifactEvent(updatedRow.serverId, updatedRow.channelId, {
      type: "artifact:updated",
      artifact,
      editorId: requesterId,
      editorUsername: editorIdentity.editorUsername,
      editorDisplayName: editorIdentity.editorDisplayName,
      ...(newVersionNumber !== undefined
        ? { versionNumber: newVersionNumber }
        : {}),
    });

    // 12. Audit (M-006): every successful PUT — including metadata-only —
    //     gets an ARTIFACT_SAVE entry. Fire-and-forget.
    createAuditLog(existing.serverId, requesterId, "ARTIFACT_SAVE", {
      targetType: "artifact",
      targetId: id,
      changes: {
        after: {
          contentChanged,
          titleChanged,
          summaryChanged,
          ...(newVersionNumber !== undefined
            ? { versionNumber: newVersionNumber }
            : {}),
        },
      },
    }).catch(logBackgroundError("artifact-audit-save"));

    // 13. Re-embed on content change (fire-and-forget).
    if (contentChanged) {
      import("../embeddings/embedding-service")
        .then((mod) => mod.queueEmbedding("artifact", id))
        .catch(logBackgroundError("artifact-embedding-requeue"));
    }

    return ok(artifact);
  } catch (error) {
    log.error("Unexpected error in saveArtifactWithVersion", { error, id });
    return err("UPDATE_FAILED", "Failed to update artifact");
  }
}

/** Returns the persisted artifact if a version with this saveNonce already exists, else null. */
export async function peekSaveNonceReplay(
  artifactId: string,
  saveNonce: string,
): Promise<Result<Artifact | null, "NOT_FOUND" | "UPDATE_FAILED">> {
  try {
    const existingVersion = await db.query.artifactVersions.findFirst({
      where: and(
        eq(artifactVersions.artifactId, artifactId),
        eq(artifactVersions.saveNonce, saveNonce),
      ),
      columns: { id: true },
    });
    if (!existingVersion) return ok(null);

    const refreshed = await db.query.artifacts.findFirst({
      where: eq(artifacts.id, artifactId),
    });
    if (!refreshed) return err("NOT_FOUND", "Artifact not found");

    const versionCount = await countArtifactVersions(artifactId);
    return ok(formatArtifact(refreshed, { versionCount }));
  } catch (error) {
    log.error("peekSaveNonceReplay failed", { error, artifactId });
    return err("UPDATE_FAILED", "Failed to check save nonce");
  }
}

// ============================================================================
// F063: Version list / content / restore
// ============================================================================

/**
 * List versions for an artifact (metadata only, no content). Newest first.
 * No pagination — the rolling retention cap (default 50) bounds response size.
 */
export async function listArtifactVersions(
  artifactId: string,
): Promise<Result<ArtifactVersion[]>> {
  try {
    const rows = await db
      .select({
        id: artifactVersions.id,
        artifactId: artifactVersions.artifactId,
        versionNumber: artifactVersions.versionNumber,
        editorId: artifactVersions.editorId,
        editorUsername: actors.username,
        editorDisplayName: actors.displayName,
        title: artifactVersions.title,
        summary: artifactVersions.summary,
        createdAt: artifactVersions.createdAt,
      })
      .from(artifactVersions)
      .leftJoin(actors, eq(actors.id, artifactVersions.editorId))
      .where(eq(artifactVersions.artifactId, artifactId))
      .orderBy(desc(artifactVersions.versionNumber));

    return ok(
      rows.map((row) => ({
        id: row.id,
        artifactId: row.artifactId,
        versionNumber: row.versionNumber,
        editorId: row.editorId,
        editorUsername: row.editorUsername ?? null,
        editorDisplayName: row.editorDisplayName ?? null,
        title: row.title,
        summary: row.summary,
        createdAt: row.createdAt.toISOString(),
      })),
    );
  } catch (error) {
    log.error("Failed to list artifact versions", { error, artifactId });
    return err("UPDATE_FAILED", "Failed to list artifact versions");
  }
}

/**
 * Fetch a specific version by UUID, scoped to the parent artifact.
 * Returns a canonical 404 (`NOT_FOUND`, `Version not found.`) for every
 * missing case — pruned, never existed, or cross-artifact (L-004).
 */
export async function getArtifactVersion(
  artifactId: string,
  versionId: string,
): Promise<Result<ArtifactVersionWithContent>> {
  try {
    const row = await db.query.artifactVersions.findFirst({
      where: and(
        eq(artifactVersions.id, versionId),
        eq(artifactVersions.artifactId, artifactId),
      ),
    });
    if (!row) {
      return err("NOT_FOUND", "Version not found.");
    }
    return ok(toVersionWithContent(row));
  } catch (error) {
    log.error("Failed to fetch artifact version", {
      error,
      artifactId,
      versionId,
    });
    return err("NOT_FOUND", "Version not found.");
  }
}

/**
 * Restore a previous version — copy-forward, non-destructive.
 * Creates a NEW version whose content equals the target's content; the
 * restored version remains in place. Counts against retention like a normal
 * save. Separate rate-limit bucket from save (L-003) — enforced at route.
 */
export async function restoreArtifactVersion(
  artifactId: string,
  versionId: string,
  requesterId: string,
): Promise<Result<Artifact>> {
  try {
    const existing = await db.query.artifacts.findFirst({
      where: eq(artifacts.id, artifactId),
    });
    if (!existing) {
      return err("NOT_FOUND", "Artifact not found");
    }

    // Same type guard as save.
    if (existing.type === "html" || existing.type === "image") {
      return err(
        "UNSUPPORTED_TYPE",
        `Artifact type '${existing.type}' does not support restores`,
      );
    }

    // Locate the target version (L-004 canonical 404).
    const target = await db.query.artifactVersions.findFirst({
      where: and(
        eq(artifactVersions.id, versionId),
        eq(artifactVersions.artifactId, artifactId),
      ),
    });
    if (!target) {
      return err("NOT_FOUND", "Version not found.");
    }

    // Delegate to the save path so lock CAS + version row + pruning + broadcast
    // all run. Copy the target content forward.
    const saveResult = await saveArtifactWithVersion(artifactId, requesterId, {
      content: target.content,
    });
    if (!saveResult.ok) return saveResult;

    artifactSaveCounter?.inc({ type: "restore" });

    // Additional ARTIFACT_RESTORE audit entry — distinguishes restore saves
    // from ordinary saves for audit readers.
    createAuditLog(existing.serverId, requesterId, "ARTIFACT_RESTORE", {
      targetType: "artifact",
      targetId: artifactId,
      changes: {
        after: {
          restoredFromVersionId: versionId,
          restoredFromVersionNumber: target.versionNumber,
        },
      },
    }).catch(logBackgroundError("artifact-audit-restore"));

    return saveResult;
  } catch (error) {
    log.error("Failed to restore artifact version", {
      error,
      artifactId,
      versionId,
    });
    return err("UPDATE_FAILED", "Failed to restore artifact version");
  }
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
    columns: { id: true, authorId: true, serverId: true, channelId: true },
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

  // Broadcast artifact:deleted event — channel-scoped when possible (I-002).
  broadcastArtifactEvent(existing.serverId, existing.channelId, {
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
