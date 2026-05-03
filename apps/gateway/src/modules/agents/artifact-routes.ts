import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware } from "../../platform/auth-middleware";
import {
  checkUploadArtifactsPermission,
  checkViewArtifactsPermission,
  checkManageArtifactsPermission,
  checkChannelUploadArtifacts,
  checkChannelViewArtifacts,
  checkEditArtifactsPermission,
  checkChannelEditArtifacts,
  checkCategoryUploadArtifacts,
  checkCategoryViewArtifacts,
  checkCategoryEditArtifacts,
  checkCategoryManageArtifacts,
} from "../../platform/permissions";
import { serviceError } from "../../platform/route-helpers";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import * as artifactService from "./artifact-service";
import {
  acquireArtifactLock,
  releaseArtifactLock,
} from "./artifact-lock-redis";
import {
  broadcastArtifactEvent,
  fetchEditorIdentity,
  reportArtifactUploadOutcome,
} from "./artifact-service";
import { broadcastExplicitWhiteboardSnapshot } from "../whiteboard/realtime-service";
import {
  MAX_UPLOAD_BYTES,
  encodeFileToContent,
  filenameToTitle,
  inferArtifactType,
} from "./artifact-upload-helpers";
import { rateLimit } from "@commune/gateway-shared";
import { log } from "../../platform/logger";

// ============================================================================
// Validation Schemas
// ============================================================================

const createArtifactSchema = z
  .object({
    serverId: z.uuid(),
    channelId: z.uuid().optional(),
    categoryId: z.uuid().optional(),
    type: z.enum(["html", "markdown", "json", "image", "text", "whiteboard"]),
    title: z.string().min(1).max(255),
    summary: z.string().max(500).optional(),
    content: z.string().min(1),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((data) => !(data.channelId && data.categoryId), {
    message: "channelId and categoryId are mutually exclusive",
    path: ["categoryId"],
  });

// F063: Save body — includes optional `saveNonce` for retry idempotency (I-004),
// explicit 5 MB cap on content (M-004), and F063-hardening `baseVersion` for
// optimistic-concurrency control (VERSION_CONFLICT path).
const updateArtifactSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  summary: z.string().max(500).optional(),
  content: z
    .string()
    .min(1)
    .max(5 * 1024 * 1024)
    .optional(),
  metadata: z
    .record(z.string(), z.unknown())
    .optional()
    .refine(
      (v) => v === undefined || JSON.stringify(v).length <= 10_000,
      "metadata too large",
    ),
  pinned: z.boolean().optional(),
  saveNonce: z.uuid().optional(),
  /**
   * F063 hardening: ISO timestamp of the artifact's `updatedAt` as seen by
   * the client when it loaded for edit. When present, the save path enforces
   * `WHERE updated_at = baseVersion` and returns 409 VERSION_CONFLICT on a
   * mismatch. Stateless agent callers (no session) may omit this and fall
   * back to lock-only enforcement.
   */
  baseVersion: z.string().datetime().optional(),
});

const listArtifactsSchema = z.object({
  serverId: z.uuid(),
  authorId: z.uuid().optional(),
  channelId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  type: z
    .enum(["html", "markdown", "json", "image", "text", "whiteboard"])
    .optional(),
  search: z.string().max(200).optional(),
  limit: z.coerce.number().min(1).max(100).default(20).optional(),
  before: z.string().optional(),
});

// ============================================================================
// Routes
// ============================================================================

export const artifactRoutes = new Hono()
  /**
   * Create a new artifact. Requires UPLOAD_ARTIFACTS permission.
   */
  .post(
    "/artifacts",
    authMiddleware,
    zValidator("json", createArtifactSchema),
    async (c) => {
      const userId = c.get("userId")!;
      const body = c.req.valid("json");

      let permCheck;
      if (body.channelId) {
        permCheck = await checkChannelUploadArtifacts(userId, body.channelId);
      } else if (body.categoryId) {
        permCheck = await checkCategoryUploadArtifacts(userId, body.categoryId);
      } else {
        permCheck = await checkUploadArtifactsPermission(userId, body.serverId);
      }
      if (!permCheck.ok) return serviceError(c, permCheck.error);

      const result = await artifactService.createArtifact(userId, body);
      if (!result.ok) return serviceError(c, result.error);
      return c.json(result, 201);
    },
  )
  /**
   * F064: Create an artifact by uploading a file (multipart/form-data).
   *
   * Fields: file (required), serverId (required), channelId?, title?, summary?.
   * Server infers artifactType from MIME / extension (5 types: markdown /
   * html / json / text / image). Text types are stored as UTF-8 in
   * `artifacts.content`; images are stored as `data:<mime>;base64,...`
   * matching the rendering path in `ArtifactViewer`. Title defaults to
   * the filename without extension when not provided.
   *
   * Reuses the `UPLOAD_ARTIFACTS` permission gate (channel-level when
   * `channelId` is set, else server-level) and the existing `fileUpload`
   * rate-limit bucket (30/min/user).
   */
  .post("/artifacts/upload", authMiddleware, async (c) => {
    const userId = c.get("userId")!;

    // Rate limit BEFORE parsing multipart — cheap Redis roundtrip vs
    // buffering up to 5 MB.
    const rl = await checkRateLimitGeneric(
      userId,
      "artifactUpload",
      RATE_LIMITS.fileUpload,
    );
    if (!rl.allowed) {
      log.warn("Artifact upload rate limited", { userId });
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many artifact uploads. Try again shortly.",
        },
        429,
      );
    }

    let formData: FormData;
    try {
      formData = await c.req.formData();
    } catch (error) {
      log.error("Failed to parse multipart form data", { error, userId });
      return c.json(
        { code: "INVALID_INPUT", message: "Invalid multipart body" },
        400,
      );
    }

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return c.json(
        { code: "INVALID_INPUT", message: "No file provided" },
        400,
      );
    }

    const serverIdRaw = formData.get("serverId");
    const serverId =
      typeof serverIdRaw === "string" && serverIdRaw.length > 0
        ? serverIdRaw
        : null;
    if (!serverId) {
      return c.json(
        { code: "INVALID_INPUT", message: "serverId is required" },
        400,
      );
    }
    if (!z.string().uuid().safeParse(serverId).success) {
      return c.json(
        { code: "INVALID_INPUT", message: "serverId must be a UUID" },
        400,
      );
    }

    const channelIdRaw = formData.get("channelId");
    const channelId =
      typeof channelIdRaw === "string" && channelIdRaw.length > 0
        ? channelIdRaw
        : undefined;
    if (channelId && !z.string().uuid().safeParse(channelId).success) {
      return c.json(
        { code: "INVALID_INPUT", message: "channelId must be a UUID" },
        400,
      );
    }

    // F065: category-scope upload. Mutually exclusive with channelId — mirrors
    // the JSON create route's Zod refine so the multipart path honors the same
    // contract (and the artifacts_scope_exclusive DB CHECK as defense in depth).
    const categoryIdRaw = formData.get("categoryId");
    const categoryId =
      typeof categoryIdRaw === "string" && categoryIdRaw.length > 0
        ? categoryIdRaw
        : undefined;
    if (categoryId && !z.string().uuid().safeParse(categoryId).success) {
      return c.json(
        { code: "INVALID_INPUT", message: "categoryId must be a UUID" },
        400,
      );
    }
    if (channelId && categoryId) {
      return c.json(
        {
          code: "INVALID_INPUT",
          message: "channelId and categoryId are mutually exclusive",
        },
        400,
      );
    }

    // Enforce raw-bytes cap BEFORE inferring type / encoding. Images that
    // pass this check still need a second check after base64 encoding; we
    // do that below post-encoding.
    if (file.size > MAX_UPLOAD_BYTES) {
      log.warn("Artifact upload rejected: file too large", {
        userId,
        mimeType: file.type,
        fileSize: file.size,
      });
      reportArtifactUploadOutcome("rejected_too_large");
      return c.json(
        {
          code: "TOO_LARGE",
          message: `File exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)}MB artifact size limit`,
        },
        413,
      );
    }

    const artifactType = inferArtifactType(file.type, file.name);
    if (!artifactType) {
      log.warn("Artifact upload rejected: unsupported type", {
        userId,
        mimeType: file.type,
        fileName: file.name,
      });
      reportArtifactUploadOutcome("rejected_unsupported");
      return c.json(
        {
          code: "UNSUPPORTED_TYPE",
          message:
            "Unsupported file type. Upload a markdown, html, json, text, or image file.",
        },
        400,
      );
    }

    const permCheck = channelId
      ? await checkChannelUploadArtifacts(userId, channelId)
      : categoryId
        ? await checkCategoryUploadArtifacts(userId, categoryId)
        : await checkUploadArtifactsPermission(userId, serverId);
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    const content = await encodeFileToContent(file, artifactType);
    if (Buffer.byteLength(content, "utf8") > MAX_UPLOAD_BYTES) {
      // Base64 image pushed us over the DB cap even though raw bytes fit.
      log.warn("Artifact upload rejected: encoded content too large", {
        userId,
        mimeType: file.type,
        fileSize: file.size,
      });
      reportArtifactUploadOutcome("rejected_too_large");
      return c.json(
        {
          code: "TOO_LARGE",
          message:
            "Encoded artifact content exceeds the 5MB limit. Try a smaller image.",
        },
        413,
      );
    }

    const titleRaw = formData.get("title");
    const title =
      typeof titleRaw === "string" && titleRaw.trim().length > 0
        ? titleRaw.trim()
        : filenameToTitle(file.name);
    if (title.length > 255) {
      return c.json(
        { code: "INVALID_INPUT", message: "title exceeds 255 characters" },
        400,
      );
    }

    const summaryRaw = formData.get("summary");
    const summary =
      typeof summaryRaw === "string" && summaryRaw.length > 0
        ? summaryRaw
        : undefined;
    if (summary && summary.length > 500) {
      return c.json(
        { code: "INVALID_INPUT", message: "summary exceeds 500 characters" },
        400,
      );
    }

    const result = await artifactService.createArtifact(userId, {
      serverId,
      ...(channelId ? { channelId } : {}),
      ...(categoryId ? { categoryId } : {}),
      type: artifactType,
      title,
      ...(summary ? { summary } : {}),
      content,
      metadata: {
        // Persist source-file details for future auditability / display.
        upload: {
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          size: file.size,
        },
      },
    });
    if (!result.ok) return serviceError(c, result.error);

    reportArtifactUploadOutcome("success");
    return c.json(result, 201);
  })
  /**
   * List artifacts with optional filters, search, and cursor-based pagination.
   * Requires VIEW_ARTIFACTS permission.
   */
  .get(
    "/artifacts",
    authMiddleware,
    zValidator("query", listArtifactsSchema),
    async (c) => {
      const userId = c.get("userId")!;
      const query = c.req.valid("query");

      if (query.channelId) {
        const permCheck = await checkChannelViewArtifacts(
          userId,
          query.channelId,
        );
        if (!permCheck.ok) return serviceError(c, permCheck.error);
      } else if (query.categoryId) {
        const permCheck = await checkCategoryViewArtifacts(
          userId,
          query.categoryId,
        );
        if (!permCheck.ok) return serviceError(c, permCheck.error);
      } else {
        const permCheck = await checkViewArtifactsPermission(
          userId,
          query.serverId,
        );
        if (!permCheck.ok) return serviceError(c, permCheck.error);
      }

      const result = await artifactService.listArtifacts(query);
      if (!result.ok) return serviceError(c, result.error);
      return c.json(result);
    },
  )
  /**
   * Get a single artifact by ID. Requires VIEW_ARTIFACTS permission.
   */
  .get("/artifacts/:id", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;
    const result = await artifactService.getArtifact(id);
    if (!result.ok) return serviceError(c, result.error);

    const artifact = result.value;
    let permCheck;
    if (artifact.channelId) {
      permCheck = await checkChannelViewArtifacts(userId, artifact.channelId);
    } else if (artifact.categoryId) {
      permCheck = await checkCategoryViewArtifacts(userId, artifact.categoryId);
    } else {
      permCheck = await checkViewArtifactsPermission(userId, artifact.serverId);
    }
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    return c.json(result);
  })
  /**
   * F063: Save (update) an artifact.
   *
   * Authorization dispatch (H-001):
   *   1. Fetch the artifact (404 if missing).
   *   2. If `channelId` is set, run `checkChannelEditArtifacts`; else
   *      `checkEditArtifactsPermission`.
   *   3. If the permission check fails AND the caller is NOT the original
   *      author, return 403. Author fallback is preserved per the legacy
   *      contract and applies to channel-scoped artifacts too.
   *
   * The service layer handles: type guard (I-005), lock CAS (ARCH-005),
   * saveNonce dedup (I-004), retention prune, audit emission, and broadcast.
   */
  .put(
    "/artifacts/:id",
    authMiddleware,
    zValidator("json", updateArtifactSchema),
    async (c) => {
      const userId = c.get("userId")!;
      const id = c.req.param("id")!;
      const body = c.req.valid("json");

      // M-002: per-user × per-artifact save rate limit — 1 save per 2 seconds.
      // Must run before any DB work so a hammering client costs only 1 Redis op.
      // I-004 carve-out: a retry-after-timeout carrying the original saveNonce
      // must not get 429'd if the first attempt already persisted server-side.
      const saveKey = `ratelimit:artifactSave:${userId}:${id}`;
      if (await rateLimit(saveKey, 1, 2)) {
        if (body.saveNonce && body.content !== undefined) {
          const replay = await artifactService.peekSaveNonceReplay(
            id,
            body.saveNonce,
          );
          if (replay.ok && replay.value) {
            return c.json({ ok: true, value: replay.value });
          }
        }
        return c.json(
          {
            code: "RATE_LIMITED",
            message: "You are saving too quickly. Please wait a moment.",
          },
          429,
        );
      }

      const loaded = await artifactService.getArtifact(id);
      if (!loaded.ok) return serviceError(c, loaded.error);
      const artifact = loaded.value;

      // H-001 + F065: scope-aware dispatch. Author always retains edit access.
      const permCheck = artifact.channelId
        ? await checkChannelEditArtifacts(userId, artifact.channelId)
        : artifact.categoryId
          ? await checkCategoryEditArtifacts(userId, artifact.categoryId)
          : await checkEditArtifactsPermission(userId, artifact.serverId);
      if (!permCheck.ok && artifact.authorId !== userId) {
        return serviceError(c, permCheck.error);
      }

      const result = await artifactService.saveArtifactWithVersion(
        id,
        userId,
        body,
      );
      if (result.ok && result.value.collaborationMode === "realtime") {
        // F066: dedicated `wb_snapshot_saved` broadcast on top of the
        // standard `artifact:updated` event, so subscribed whiteboard
        // viewers can refresh their history panel without polling. Fire-and-
        // forget: snapshot already committed.
        void broadcastExplicitWhiteboardSnapshot(
          id,
          result.value.serverId,
          result.value.channelId,
          result.value.categoryId,
          userId,
          result.value.updatedAt,
        ).catch((error) =>
          log.warn("wb_snapshot_saved broadcast failed", { error, id }),
        );
      }
      if (!result.ok) {
        // F063: LOCK_HELD / UNSUPPORTED_TYPE need explicit HTTP status mapping
        // (not in the shared ERROR_STATUS_MAP). F063 hardening adds
        // VERSION_CONFLICT + LOCK_EXPIRING on the same 409 status.
        if (result.error.code === "LOCK_HELD") {
          return c.json(
            { code: "LOCK_HELD", message: result.error.message },
            409,
          );
        }
        if (result.error.code === "VERSION_CONFLICT") {
          // F063: surface `currentUpdatedAt` when the service layer re-read the
          // committed row after rollback, so callers can refresh baseVersion
          // without a second GET.
          const d = result.error.data;
          const currentUpdatedAt =
            d !== null &&
            typeof d === "object" &&
            "currentUpdatedAt" in d &&
            typeof (d as Record<string, unknown>).currentUpdatedAt === "string"
              ? (d as { currentUpdatedAt: string }).currentUpdatedAt
              : undefined;
          return c.json(
            {
              code: "VERSION_CONFLICT",
              message: result.error.message,
              ...(currentUpdatedAt ? { currentUpdatedAt } : {}),
            },
            409,
          );
        }
        if (result.error.code === "LOCK_EXPIRING") {
          return c.json(
            { code: "LOCK_EXPIRING", message: result.error.message },
            409,
          );
        }
        if (result.error.code === "UNSUPPORTED_TYPE") {
          return c.json(
            { code: "UNSUPPORTED_TYPE", message: result.error.message },
            400,
          );
        }
        if (result.error.code === "CONTENT_TOO_LARGE") {
          return c.json(
            { code: "CONTENT_TOO_LARGE", message: result.error.message },
            400,
          );
        }
        return serviceError(c, result.error);
      }
      return c.json(result);
    },
  )
  // -------------------------------------------------------------------------
  // F063: Version list + content + restore
  // -------------------------------------------------------------------------

  /**
   * List all versions for an artifact (metadata only, no content).
   * Requires VIEW_ARTIFACTS (channel-scoped dispatch, H-002).
   */
  .get("/artifacts/:id/versions", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // M-003: version list read bucket — 60/min/user.
    const readKey = `ratelimit:artifactVersionRead:${userId}`;
    const readLimited = await rateLimit(readKey, 60, 60);
    if (readLimited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many version read requests" },
        429,
      );
    }

    // Load parent artifact for H-002 permission dispatch.
    const loaded = await artifactService.getArtifact(id);
    if (!loaded.ok) return serviceError(c, loaded.error);
    const artifact = loaded.value;

    const permCheck = artifact.channelId
      ? await checkChannelViewArtifacts(userId, artifact.channelId)
      : artifact.categoryId
        ? await checkCategoryViewArtifacts(userId, artifact.categoryId)
        : await checkViewArtifactsPermission(userId, artifact.serverId);
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    const result = await artifactService.listArtifactVersions(
      id,
      artifact.serverId,
    );
    if (!result.ok) return serviceError(c, result.error);
    return c.json(result);
  })
  /**
   * Fetch a specific version's content.
   * Requires VIEW_ARTIFACTS (channel-scoped dispatch, H-002).
   */
  .get("/artifacts/:id/versions/:versionId", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;
    const versionId = c.req.param("versionId")!;

    // M-003: tighter bucket for content reads — 20/min/user.
    const readKey = `ratelimit:artifactVersionContentRead:${userId}`;
    const readLimited = await rateLimit(readKey, 20, 60);
    if (readLimited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many version read requests" },
        429,
      );
    }

    // Load parent artifact first for H-002 dispatch.
    const loaded = await artifactService.getArtifact(id);
    if (!loaded.ok) {
      // L-004: canonical 404 whether artifact missing or version missing.
      if (loaded.error.code === "NOT_FOUND") {
        return c.json(
          { code: "NOT_FOUND", message: "Version not found." },
          404,
        );
      }
      return serviceError(c, loaded.error);
    }
    const artifact = loaded.value;

    const permCheck = artifact.channelId
      ? await checkChannelViewArtifacts(userId, artifact.channelId)
      : artifact.categoryId
        ? await checkCategoryViewArtifacts(userId, artifact.categoryId)
        : await checkViewArtifactsPermission(userId, artifact.serverId);
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    const result = await artifactService.getArtifactVersion(id, versionId);
    if (!result.ok) return serviceError(c, result.error);
    return c.json(result);
  })
  /**
   * Restore a previous version (copy-forward, non-destructive).
   * Requires EDIT_ARTIFACTS OR author fallback.
   */
  .post(
    "/artifacts/:id/versions/:versionId/restore",
    authMiddleware,
    async (c) => {
      const userId = c.get("userId")!;
      const id = c.req.param("id")!;
      const versionId = c.req.param("versionId")!;

      // L-003: separate rate-limit bucket from save — tighter cap.
      const restoreKey = `ratelimit:artifactRestore:${userId}`;
      const restoreLimited = await rateLimit(restoreKey, 10, 60);
      if (restoreLimited) {
        return c.json(
          { code: "RATE_LIMITED", message: "Too many restore requests" },
          429,
        );
      }

      const loaded = await artifactService.getArtifact(id);
      if (!loaded.ok) {
        if (loaded.error.code === "NOT_FOUND") {
          return c.json(
            { code: "NOT_FOUND", message: "Version not found." },
            404,
          );
        }
        return serviceError(c, loaded.error);
      }
      const artifact = loaded.value;

      const permCheck = artifact.channelId
        ? await checkChannelEditArtifacts(userId, artifact.channelId)
        : artifact.categoryId
          ? await checkCategoryEditArtifacts(userId, artifact.categoryId)
          : await checkEditArtifactsPermission(userId, artifact.serverId);

      if (!permCheck.ok && artifact.authorId !== userId) {
        return serviceError(c, permCheck.error);
      }

      const result = await artifactService.restoreArtifactVersion(
        id,
        versionId,
        userId,
      );
      if (!result.ok) {
        if (result.error.code === "LOCK_HELD") {
          return c.json(
            { code: "LOCK_HELD", message: result.error.message },
            409,
          );
        }
        if (result.error.code === "LOCK_EXPIRING") {
          return c.json(
            { code: "LOCK_EXPIRING", message: result.error.message },
            409,
          );
        }
        if (result.error.code === "UNSUPPORTED_TYPE") {
          return c.json(
            { code: "UNSUPPORTED_TYPE", message: result.error.message },
            400,
          );
        }
        return serviceError(c, result.error);
      }
      return c.json(result);
    },
  )
  // -------------------------------------------------------------------------
  // F063: Soft-lock acquire / release
  // -------------------------------------------------------------------------

  /**
   * Acquire (or refresh) the soft edit lock on an artifact.
   *
   * Behavior:
   *   - No current lock → acquire, broadcast `artifact:lock_acquired`, return lock.
   *   - Caller already holds → refresh TTL, return refreshed lock.
   *   - Different holder → 409 LOCK_HELD with { holder: { editorId, expiresAt } }
   *     (H-003: `holder` only included when the caller has VIEW_ARTIFACTS).
   *
   * Requires EDIT_ARTIFACTS OR author fallback.
   */
  .post("/artifacts/:id/lock", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // M-002: lock-acquire bucket — 20 / minute / user.
    const lockRateKey = `ratelimit:artifactLockAcquire:${userId}`;
    const lockLimited = await rateLimit(lockRateKey, 20, 60);
    if (lockLimited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many lock-acquire attempts" },
        429,
      );
    }

    const loaded = await artifactService.getArtifact(id);
    if (!loaded.ok) return serviceError(c, loaded.error);
    const artifact = loaded.value;

    // EDIT permission dispatch (H-001 + F065) with author fallback.
    const permCheck = artifact.channelId
      ? await checkChannelEditArtifacts(userId, artifact.channelId)
      : artifact.categoryId
        ? await checkCategoryEditArtifacts(userId, artifact.categoryId)
        : await checkEditArtifactsPermission(userId, artifact.serverId);

    if (!permCheck.ok && artifact.authorId !== userId) {
      return serviceError(c, permCheck.error);
    }

    try {
      const outcome = await acquireArtifactLock(id, userId);

      if (outcome.status === "acquired" || outcome.status === "refreshed") {
        // Attach editor identity to the lock so the holder (via the route
        // response) and other viewers (via WS broadcast) can label the UI
        // without a follow-up lookup.
        const editorIdentity = await fetchEditorIdentity(userId);
        const enrichedLock = { ...outcome.lock, ...editorIdentity };

        // Broadcast on fresh acquires only — TTL refreshes are quiet.
        if (outcome.status === "acquired") {
          broadcastArtifactEvent(
            artifact.serverId,
            artifact.channelId,
            artifact.categoryId,
            {
              type: "artifact:lock_acquired",
              artifactId: id,
              editorId: userId,
              editorUsername: editorIdentity.editorUsername,
              editorDisplayName: editorIdentity.editorDisplayName,
              expiresAt: outcome.lock.expiresAt,
            },
          );
        }
        return c.json({ ok: true, value: enrichedLock });
      }

      // Held by someone else — 409 LOCK_HELD.
      // H-003: include holder only for callers with VIEW_ARTIFACTS.
      const viewCheck = artifact.channelId
        ? await checkChannelViewArtifacts(userId, artifact.channelId)
        : artifact.categoryId
          ? await checkCategoryViewArtifacts(userId, artifact.categoryId)
          : await checkViewArtifactsPermission(userId, artifact.serverId);

      const body: {
        code: string;
        message: string;
        holder?: { editorId: string; expiresAt: string };
      } = {
        code: "LOCK_HELD",
        message: "Another user currently holds the edit lock on this artifact",
      };
      if (viewCheck.ok) {
        body.holder = {
          editorId: outcome.holder.editorId,
          expiresAt: outcome.holder.expiresAt,
        };
      }
      return c.json(body, 409);
    } catch (error) {
      log.error("Failed to acquire artifact lock", {
        error,
        artifactId: id,
        userId,
      });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to acquire lock" },
        500,
      );
    }
  })
  /**
   * Release the soft edit lock. Only the current holder may release.
   *
   * H-003: non-holders and no-lock-held cases both return a generic 403 with
   * no holder info, to prevent identity enumeration via the release endpoint.
   */
  .delete("/artifacts/:id/lock", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // Load artifact so we can broadcast the release event on success.
    const loaded = await artifactService.getArtifact(id);
    if (!loaded.ok) return serviceError(c, loaded.error);
    const artifact = loaded.value;

    try {
      const outcome = await releaseArtifactLock(id, userId);
      if (outcome.status === "released") {
        broadcastArtifactEvent(
          artifact.serverId,
          artifact.channelId,
          artifact.categoryId,
          {
            type: "artifact:lock_released",
            artifactId: id,
            editorId: userId,
          },
        );
        return c.json({ ok: true, value: { released: true } });
      }
      // Both "not_held" and "not_holder" collapse to a generic 403 (H-003).
      return c.json(
        {
          code: "FORBIDDEN",
          message: "Only the lock holder can release the lock",
        },
        403,
      );
    } catch (error) {
      log.error("Failed to release artifact lock", {
        error,
        artifactId: id,
        userId,
      });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to release lock" },
        500,
      );
    }
  })
  /**
   * Delete an artifact. Allowed by author, agent owner, server owner,
   * or users with MANAGE_ARTIFACTS permission.
   */
  .delete("/artifacts/:id", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // F051 + F065: scope-aware MANAGE_ARTIFACTS dispatch.
    const artifactResult = await artifactService.getArtifact(id);
    if (!artifactResult.ok) return serviceError(c, artifactResult.error);

    const artifact = artifactResult.value;
    const manageCheck = artifact.channelId
      ? await checkManageArtifactsPermission(userId, artifact.serverId)
      : artifact.categoryId
        ? await checkCategoryManageArtifacts(userId, artifact.categoryId)
        : await checkManageArtifactsPermission(userId, artifact.serverId);
    const hasManagePermission = manageCheck.ok;

    const result = await artifactService.deleteArtifact(
      id,
      userId,
      hasManagePermission,
    );
    if (!result.ok) return serviceError(c, result.error);
    return c.json({ ok: true });
  })
  /**
   * Render an artifact for sandboxed display. Requires VIEW_ARTIFACTS permission.
   */
  .get("/artifacts/:id/render", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // Get artifact first for permission check
    const artifactResult = await artifactService.getArtifact(id);
    if (!artifactResult.ok) return serviceError(c, artifactResult.error);

    // F051 + F065: scope-aware VIEW_ARTIFACTS dispatch.
    const artifact = artifactResult.value;
    const permCheck = artifact.channelId
      ? await checkChannelViewArtifacts(userId, artifact.channelId)
      : artifact.categoryId
        ? await checkCategoryViewArtifacts(userId, artifact.categoryId)
        : await checkViewArtifactsPermission(userId, artifact.serverId);
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    const result = await artifactService.renderArtifact(id);
    if (!result.ok) return serviceError(c, result.error);

    // Set strict CSP headers for sandboxed rendering
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; img-src https:; frame-ancestors 'self';",
    );
    c.header("X-Frame-Options", "SAMEORIGIN");
    c.header("X-Content-Type-Options", "nosniff");

    if (result.value.type === "html") {
      c.header("Content-Type", "text/html; charset=utf-8");
      return c.body(result.value.content);
    }

    // For non-HTML types, return as JSON with content
    return c.json(result);
  });
