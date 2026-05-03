import { logBackgroundError } from "../../platform/background-tasks";
import {
  db,
  actors,
  artifacts,
  artifactVersions,
  messageArtifactRefs,
  agents,
  members,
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
  broadcastToCategoryArtifactViewers,
} from "../../ws/connection-manager";
import sanitizeHtmlLib from "sanitize-html";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import type { MetricsCounter, MetricsHistogram } from "@commune/gateway-shared";
import { peekArtifactLock } from "./artifact-lock-redis";
import { createAuditLog } from "../admin/audit-service";

const log = getLogger(["commune", "gateway", "agents"]);

let artifactSaveCounter: MetricsCounter | null = null;
/** Inject the `artifact_save_total` counter (F059 pattern). */
export function setArtifactSaveMetrics(c: MetricsCounter): void {
  artifactSaveCounter = c;
}

/**
 * F064: report an artifact-upload outcome on the existing
 * `artifact_save_total` counter. Reuses the `type` label with three new
 * values (`upload_success`, `upload_rejected_unsupported`,
 * `upload_rejected_too_large`) instead of adding a parallel counter.
 */
export function reportArtifactUploadOutcome(
  outcome: "success" | "rejected_unsupported" | "rejected_too_large",
): void {
  artifactSaveCounter?.inc({ type: `upload_${outcome}` });
}

/**
 * Label shape for `artifact_content_bytes` histogram (ARCH-012).
 *   - `type` — save lifecycle stage: "create" | "save" | "restore"
 *   - `artifact_type` — the artifact's content type (markdown/json/text/...)
 * Bounded to 3 × 5 = 15 label series total.
 */
type ArtifactContentBytesLabels = {
  type: "create" | "save" | "restore";
  artifact_type: ArtifactType;
};

let artifactContentBytesHistogram: MetricsHistogram<ArtifactContentBytesLabels> | null =
  null;
/**
 * Inject the `artifact_content_bytes` histogram (ARCH-012). Observed after
 * the save transaction commits — never inside the tx, so a rolled-back write
 * does not skew the distribution.
 */
export function setArtifactContentBytesMetrics(
  h: MetricsHistogram<ArtifactContentBytesLabels>,
): void {
  artifactContentBytesHistogram = h;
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
  "whiteboard",
];

/**
 * F063 hardening: minimum remaining Redis lock TTL (seconds) required before
 * the save path opens its database transaction. If the lock has less than this
 * much time left, we reject with `LOCK_EXPIRING` so the client can heartbeat
 * and retry before a long transaction outlives the lock — preventing the race
 * where the lock expires mid-commit and a second client acquires it while our
 * write is still in flight.
 */
const LOCK_EXPIRING_THRESHOLD_SECONDS = 30;

/**
 * F063 hardening: sentinel thrown inside the save transaction when the
 * saveNonce unique-index check fires on insert. Caught by the outer handler
 * to resolve as a replay rather than a rolled-back error.
 */
class NonceReplaySignal extends Error {
  constructor() {
    super("save_nonce_replay_race");
  }
}

/**
 * F063 hardening: sentinel thrown inside the save transaction when the
 * optimistic-concurrency `updated_at = baseVersion` guard fails (zero rows
 * updated). Caught by the outer handler to produce a deterministic
 * VERSION_CONFLICT error so the client can reload and retry.
 */
class VersionConflictSignal extends Error {
  constructor() {
    super("artifact_version_conflict");
  }
}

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
    categoryId: record.categoryId,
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
 * F063/F065: Centralized broadcast helper for artifact events.
 *
 * Decides fan-out scope from the artifact's scope fields:
 *   - channel-scoped (`channelId !== null`) → `broadcastToChannel`
 *     (security I-002: fan-out only to subscribers who can view the channel)
 *   - category-scoped (F065: `channelId === null && categoryId !== null`) →
 *     `broadcastToCategoryArtifactViewers` — filters by category-level
 *     `VIEW_ARTIFACTS`, so members without category access don't receive the
 *     event over WS even though the REST endpoint would 403 them
 *   - server-wide (`channelId === null && categoryId === null`) →
 *     `broadcastToServer`
 *
 * All artifact events (`artifact:created`, `artifact:updated`, `artifact:deleted`,
 * `artifact:lock_acquired`, `artifact:lock_released`) route through here so the
 * scope decision stays consistent across the service and the F063 lock routes.
 * Errors from the async broadcasts are logged and swallowed — broadcast failure
 * must not abort the route response.
 */
export function broadcastArtifactEvent(
  serverId: string,
  channelId: string | null,
  categoryId: string | null,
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
  if (categoryId) {
    void broadcastToCategoryArtifactViewers(categoryId, serverId, event).catch(
      (error) => {
        log.error("Failed to broadcast artifact event to category", {
          error,
          categoryId,
          serverId,
        });
      },
    );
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
export async function fetchEditorIdentity(editorId: string): Promise<{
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
    categoryId?: string;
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

  // F063 hardening: the artifact row and its v1 version snapshot MUST land
  // atomically. A crash between the two leaves an artifact with empty history
  // that would never self-repair — exactly the invariant ARCH-011 wanted to
  // prevent. Wrap both inserts in a single transaction; any failure rolls
  // both back. Use an explicit JS Date for `updatedAt` so precision is clean
  // ms (Postgres NOW() is µs) — optimistic concurrency on the save path
  // compares this exact value against the client-supplied `baseVersion`.
  let record: ArtifactRecord;
  try {
    record = await db.transaction(async (tx) => {
      const insertedAt = new Date();
      // F066: whiteboards opt into realtime CRDT collaboration on creation.
      // Other types remain on F063's solo lock model.
      const collaborationMode =
        data.type === "whiteboard" ? "realtime" : "solo";
      const [created] = await tx
        .insert(artifacts)
        .values({
          authorId,
          serverId: data.serverId,
          channelId: data.channelId ?? null,
          categoryId: data.categoryId ?? null,
          type: data.type,
          title: data.title,
          summary: data.summary ?? null,
          content: data.content,
          metadata: data.metadata ?? null,
          collaborationMode,
          createdAt: insertedAt,
          updatedAt: insertedAt,
        })
        .returning();

      if (!created) {
        throw new Error("Failed to insert artifact row");
      }

      // F063 / ARCH-011: seed v1 synchronously so the version history is
      // coherent from the moment the artifact is visible. Failure here rolls
      // back the artifact row (no orphaned empty-history artifacts).
      await tx.insert(artifactVersions).values({
        artifactId: created.id,
        versionNumber: 1,
        content: created.content,
        title: created.title,
        summary: created.summary,
        editorId: authorId,
      });

      return created;
    });
  } catch (error) {
    log.error("Failed to create artifact transactionally", {
      error,
      authorId,
      serverId: data.serverId,
    });
    return err("CREATE_FAILED", "Failed to create artifact");
  }

  const artifact = formatArtifact(record, { versionCount: 1 });

  // Post-commit side effects — broadcast, histogram, embedding queue. None
  // of these can run inside the tx without risking phantom events on rollback.
  broadcastArtifactEvent(record.serverId, record.channelId, record.categoryId, {
    type: "artifact:created",
    artifact,
  });

  artifactContentBytesHistogram?.observe(
    { type: "create", artifact_type: record.type as ArtifactType },
    Buffer.byteLength(record.content, "utf8"),
  );

  // F051: Queue embedding for vector search (fire-and-forget)
  import("../embeddings/embedding-service")
    .then((mod) => mod.queueEmbedding("artifact", record.id))
    .catch(logBackgroundError("artifact-embedding-queue"));

  // F064: Audit creation so uploads appear in the admin Activity log.
  createAuditLog(record.serverId, authorId, "ARTIFACT_SAVE", {
    targetType: "artifact",
    targetId: record.id,
    changes: {
      after: {
        contentChanged: true,
        titleChanged: false,
        summaryChanged: false,
        versionNumber: 1,
      },
    },
  }).catch(logBackgroundError("artifact-audit-create"));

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
  categoryId?: string;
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
  if (options.categoryId) {
    conditions.push(eq(artifacts.categoryId, options.categoryId));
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
 * F063 hardening (2026-04-15): the UPDATE + version INSERT + retention prune
 * now run inside a single `db.transaction(...)` so a crash mid-save cannot
 * leave the artifact row updated with a missing version row or half-pruned
 * history. When `baseVersion` is supplied, the UPDATE carries a
 * `WHERE updated_at = baseVersion` guard — zero-row results roll back and
 * return `VERSION_CONFLICT`, giving the client a deterministic optimistic
 * concurrency contract. Callers without a session (stateless agents) may omit
 * `baseVersion`; they fall back to lock-only enforcement.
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
    /**
     * Expected `updatedAt` value from the client's last read. When present,
     * the UPDATE statement adds a `WHERE updated_at = baseVersion` guard; a
     * mismatch means the artifact has been modified since the client loaded
     * it, and the tx rolls back with VERSION_CONFLICT.
     */
    baseVersion?: string;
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
    //    different user holds the lock, reject with 409 LOCK_HELD. Also a
    //    pre-tx TTL guard: if the requester holds the lock but has less than
    //    LOCK_EXPIRING_THRESHOLD_SECONDS remaining, reject with LOCK_EXPIRING
    //    so the client heartbeats and retries — prevents the window where a
    //    long save transaction outlives its own lock.
    if ((existing.collaborationMode ?? "solo") === "solo") {
      const currentLock = await peekArtifactLock(id);
      if (currentLock && currentLock.editorId !== requesterId) {
        return err(
          "LOCK_HELD",
          "Another user currently holds the edit lock on this artifact",
        );
      }
      if (currentLock && currentLock.editorId === requesterId) {
        const remainingMs =
          new Date(currentLock.expiresAt).getTime() - Date.now();
        if (remainingMs < LOCK_EXPIRING_THRESHOLD_SECONDS * 1000) {
          return err(
            "LOCK_EXPIRING",
            "Edit lock is about to expire — refresh it before saving",
          );
        }
      }
    }

    // 5. saveNonce dedup (I-004): replay if this (artifact, nonce) already wrote.
    //    Read-only early return; runs outside the transaction so a known replay
    //    never even opens one.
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

    // 7-9. Transactional write: UPDATE artifact, INSERT version (if content
    //      changed), DELETE prune. A failure in any step rolls back all of
    //      them. Post-commit side effects (broadcast, audit, histogram,
    //      embedding) run AFTER this block to prevent phantom events on
    //      rollback.
    const retentionCap = await getRetentionCap(existing.serverId);

    // baseVersion precision note: `formatArtifact` returns `updatedAt` via
    // `.toISOString()` (JS Date, ms). `createArtifact` and this UPDATE both
    // write JS Dates, so precision round-trips cleanly. A raw Postgres NOW()
    // write would carry µs and break the comparison (L025).
    //
    // F066 carve-out: `realtime` artifacts (whiteboards) bypass the
    // baseVersion guard. Concurrent CRDT clients each post snapshots derived
    // from their convergent local Y.Doc; enforcing optimistic concurrency
    // would always 409 even though there's no actual conflict at the CRDT
    // layer. The lock skip (above) is the first realtime carve-out; this is
    // the second.
    const isRealtime = (existing.collaborationMode ?? "solo") === "realtime";
    const parsedBaseVersion =
      data.baseVersion && !isRealtime ? new Date(data.baseVersion) : null;

    let updatedRow: ArtifactRecord;
    let newVersionNumber: number | undefined;
    let prunedCount = 0;

    try {
      const txResult = await db.transaction(async (tx) => {
        const updates: Record<string, unknown> = { updatedAt: new Date() };
        if (data.title !== undefined) updates.title = data.title;
        if (data.summary !== undefined) updates.summary = data.summary;
        if (data.content !== undefined) updates.content = data.content;
        if (data.metadata !== undefined) updates.metadata = data.metadata;
        if (data.pinned !== undefined) updates.pinned = data.pinned;

        // Optimistic concurrency guard: when baseVersion is present, the
        // UPDATE only applies if the stored updatedAt still matches. A zero
        // returning-count means the client's view is stale and the tx must
        // roll back with VERSION_CONFLICT.
        const whereClause = parsedBaseVersion
          ? and(
              eq(artifacts.id, id),
              eq(artifacts.updatedAt, parsedBaseVersion),
            )
          : eq(artifacts.id, id);

        const updateRows = await tx
          .update(artifacts)
          .set(updates)
          .where(whereClause)
          .returning();

        if (updateRows.length === 0) {
          // Distinguish "row is gone" (deleted between load and tx) from
          // "updated_at moved" (stale baseVersion). The row existed in step 1,
          // so if it's gone now, the artifact was deleted out from under us —
          // same user-facing contract as VERSION_CONFLICT (client must reload).
          throw new VersionConflictSignal();
        }

        const updated = updateRows[0]!;

        // Version-row creation — only when content changed.
        let versionNumber: number | undefined;
        if (contentChanged) {
          const [maxRow] = await tx
            .select({
              max: sql<number | null>`MAX(${artifactVersions.versionNumber})`,
            })
            .from(artifactVersions)
            .where(eq(artifactVersions.artifactId, id));

          versionNumber = (maxRow?.max ?? 0) + 1;

          const versionInsert: NewArtifactVersion = {
            artifactId: id,
            versionNumber,
            content: updated.content,
            title: updated.title,
            summary: updated.summary,
            editorId: requesterId,
            saveNonce: data.saveNonce ?? null,
          };

          try {
            await tx.insert(artifactVersions).values(versionInsert);
          } catch (insertError) {
            // Partial-unique-index race on saveNonce — a concurrent retry
            // already persisted this nonce. Roll back and let the outer
            // handler resolve via the replay path.
            if (
              data.saveNonce &&
              String(insertError).includes(
                "artifact_versions_unique_save_nonce",
              )
            ) {
              throw new NonceReplaySignal();
            }
            throw insertError;
          }

          // Retention prune: keep the newest N by version_number. Uses a raw
          // SQL DELETE + subselect because Drizzle's query builder has no
          // OFFSET-in-subselect shortcut. `tx.execute` scopes it to the tx.
          const pruneResult = await tx.execute(sql`
            DELETE FROM artifact_versions
            WHERE id IN (
              SELECT id FROM artifact_versions
              WHERE artifact_id = ${id}
              ORDER BY version_number DESC
              OFFSET ${retentionCap}
            )
          `);
          const count = (pruneResult as unknown as { count?: number }).count;
          if (typeof count === "number") prunedCount = count;
        }

        return { updated, versionNumber };
      });

      updatedRow = txResult.updated;
      newVersionNumber = txResult.versionNumber;
    } catch (txError) {
      if (txError instanceof VersionConflictSignal) {
        // F063 hardening follow-up: attach the row's actual current
        // `updatedAt` so clients can refresh their cached `baseVersion`
        // without a second GET. Read AFTER rollback so the snapshot reflects
        // committed state. If the row was deleted mid-save, `currentUpdatedAt`
        // is simply omitted and the client still needs to reload.
        const currentRow = await db.query.artifacts.findFirst({
          where: eq(artifacts.id, id),
          columns: { updatedAt: true },
        });
        const currentUpdatedAt = currentRow?.updatedAt.toISOString();
        // Error-rate SLI for the optimistic-concurrency path — none of the
        // post-commit counters fire on rollback, so alerting on a save-failure
        // spike needs its own bucket. Reuses the existing artifact-save
        // counter with a new label value rather than adding a new series.
        artifactSaveCounter?.inc({ type: "version_conflict" });
        return err(
          "VERSION_CONFLICT",
          "This artifact has been modified since you opened it. Reload to see the latest version.",
          currentUpdatedAt ? { currentUpdatedAt } : undefined,
        );
      }
      if (txError instanceof NonceReplaySignal) {
        // The concurrent writer won the race; fetch and return the winner.
        log.info("saveNonce dedup race caught at insert time", {
          artifactId: id,
        });
        const refreshed = await db.query.artifacts.findFirst({
          where: eq(artifacts.id, id),
        });
        if (!refreshed) return err("NOT_FOUND", "Artifact not found");
        const versionCount = await countArtifactVersions(id);
        return ok(formatArtifact(refreshed, { versionCount }));
      }
      log.error("Failed to commit save transaction", { error: txError, id });
      return err("UPDATE_FAILED", "Failed to update artifact");
    }

    // 10. Shape response.
    const versionCount = await countArtifactVersions(id);
    const artifact = formatArtifact(updatedRow, { versionCount });

    // ========================================================================
    // POST-COMMIT SIDE EFFECTS — only reached after the tx has successfully
    // committed. Phantom-event prevention: none of these may run inside the
    // tx because a rolled-back write would otherwise emit visible events.
    // ========================================================================

    // Save counter with the semantic type of this save.
    const saveType = contentChanged
      ? "content"
      : titleChanged || summaryChanged
        ? "metadata"
        : "noop";
    artifactSaveCounter?.inc({ type: saveType });
    if (prunedCount > 0) {
      artifactSaveCounter?.inc({ type: "prune" });
    }

    // Content bytes histogram — only for content-changing saves (ARCH-012).
    if (contentChanged) {
      artifactContentBytesHistogram?.observe(
        { type: "save", artifact_type: updatedRow.type as ArtifactType },
        Buffer.byteLength(updatedRow.content, "utf8"),
      );
    }

    // 11. Broadcast — channel-scoped when possible (I-002), else
    // category-scoped (F065), else server-wide. Include editor identity so
    // viewers can render "Updated by <name>" without a follow-up lookup
    // (UI falls back to the UUID if these are null).
    const editorIdentity = await fetchEditorIdentity(requesterId);
    broadcastArtifactEvent(
      updatedRow.serverId,
      updatedRow.channelId,
      updatedRow.categoryId,
      {
        type: "artifact:updated",
        artifact,
        editorId: requesterId,
        editorUsername: editorIdentity.editorUsername,
        editorDisplayName: editorIdentity.editorDisplayName,
        ...(newVersionNumber !== undefined
          ? { versionNumber: newVersionNumber }
          : {}),
      },
    );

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
 * No pagination — the rolling retention cap bounds response size.
 *
 * F063 hardening (PR-2, 2026-04-15): the response carries the effective
 * `retentionCap` for the artifact's server so the UI's "at cap — oldest are
 * dropped" footer can use the real value instead of hardcoding 50. The cap
 * is resolved from `servers.settings.artifactRetentionCap` (default 50,
 * range 5–500, configurable per-server via F053 server settings).
 *
 * The `serverId` parameter is required so we can resolve the cap without a
 * second lookup — the route handler already has the artifact's server id
 * from its permission-dispatch load, so passing it in avoids N+1.
 */
export async function listArtifactVersions(
  artifactId: string,
  serverId: string,
): Promise<Result<{ versions: ArtifactVersion[]; retentionCap: number }>> {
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

    const retentionCap = await getRetentionCap(serverId);

    return ok({
      versions: rows.map((row) => ({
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
      retentionCap,
    });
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
    columns: {
      id: true,
      authorId: true,
      serverId: true,
      channelId: true,
      categoryId: true,
    },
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

  // Broadcast artifact:deleted event — channel-scoped when possible (I-002),
  // else category-scoped (F065), else server-wide.
  broadcastArtifactEvent(
    existing.serverId,
    existing.channelId,
    existing.categoryId,
    {
      type: "artifact:deleted",
      artifactId: id,
      serverId: existing.serverId,
    },
  );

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
