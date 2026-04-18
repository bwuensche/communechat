/**
 * Artifacts — create, read, update, and delete rich content artifacts.
 *
 * F063 (2026-04-15) added optimistic-concurrency editing on the gateway side.
 * `updateArtifact` in this file talks to the hardened save path:
 *   - Sends a stable `saveNonce` generated ONCE (see the ensureNonce pattern
 *     in outbound.ts) so retries replay the original row via F062 dedup.
 *   - Sends an optional `baseVersion` for `WHERE updated_at = ?` optimistic
 *     concurrency (409 VERSION_CONFLICT on mismatch).
 *   - Wraps the request in `sendWithRetry` — same 5xx/429/network classifier
 *     as outbound sends, never retries 4xx.
 *   - Parses the 4xx body's `code` field into a typed error class so callers
 *     can branch with `instanceof` instead of string-matching.
 */
import type { CommuneRuntime } from "./runtime.js";
import { httpError, HttpStatusError } from "./runtime.js";
import type {
  CreateArtifactOptions,
  Artifact,
  ListArtifactsOptions,
  ArtifactSummary,
  UpdateArtifactChanges,
  UploadArtifactFileOptions,
} from "./types/plugin-sdk.js";
import {
  SUPPORTED_UPLOAD_MIME_TYPES,
  normalizeMimeType,
} from "./types/plugin-sdk.js";
import { getDefaultAccountId } from "./threading.js";
import { sendWithRetry } from "./send-retry.js";

const MAX_CONTENT_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_TITLE_LENGTH = 255;

function validateArtifactOptions(options: CreateArtifactOptions): void {
  if (!options.title || options.title.length > MAX_TITLE_LENGTH) {
    throw new Error(`Artifact title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  if (!options.content) {
    throw new Error("Artifact content is required");
  }
  if (new TextEncoder().encode(options.content).byteLength > MAX_CONTENT_SIZE) {
    throw new Error(
      `Artifact content exceeds maximum size of ${MAX_CONTENT_SIZE} bytes`,
    );
  }
  // F065: mirror the gateway's DB CHECK `artifacts_scope_exclusive` so the
  // plugin fails fast before a guaranteed-400 round trip.
  if (options.channelId && options.categoryId) {
    throw new Error(
      "Artifact scope is exclusive: pass channelId OR categoryId, not both",
    );
  }
}

// ─── F063: typed artifact save errors ────────────────────────────────

/**
 * Base class for all F063 save-path errors. Carries the gateway's `code`
 * string, the HTTP status, and an optional raw body for debug logs.
 *
 * Callers should branch with `instanceof ArtifactApiError` first, then the
 * concrete subclass they care about (e.g. `ArtifactVersionConflictError`).
 */
export class ArtifactApiError extends Error {
  override readonly name: string = "ArtifactApiError";
  readonly code: string;
  readonly status: number;
  readonly body?: Record<string, unknown>;

  constructor(
    code: string,
    status: number,
    message: string,
    body?: Record<string, unknown>,
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

export class ArtifactLockHeldError extends ArtifactApiError {
  override readonly name = "ArtifactLockHeldError";
  /** The other editor currently holding the lock, if the gateway reported it. */
  readonly holder?: { editorId?: string; expiresAt?: string };
  constructor(message: string, body?: Record<string, unknown>) {
    super("LOCK_HELD", 409, message, body);
    const h = body?.holder as
      | { editorId?: string; expiresAt?: string }
      | undefined;
    this.holder = h;
  }
}

export class ArtifactLockExpiringError extends ArtifactApiError {
  override readonly name = "ArtifactLockExpiringError";
  constructor(message: string, body?: Record<string, unknown>) {
    super("LOCK_EXPIRING", 409, message, body);
  }
}

export class ArtifactVersionConflictError extends ArtifactApiError {
  override readonly name = "ArtifactVersionConflictError";
  readonly currentUpdatedAt?: string;
  constructor(message: string, body?: Record<string, unknown>) {
    super("VERSION_CONFLICT", 409, message, body);
    this.currentUpdatedAt =
      typeof body?.currentUpdatedAt === "string"
        ? body.currentUpdatedAt
        : undefined;
  }
}

export class ArtifactUnsupportedTypeError extends ArtifactApiError {
  override readonly name = "ArtifactUnsupportedTypeError";
  constructor(message: string, body?: Record<string, unknown>) {
    super("UNSUPPORTED_TYPE", 400, message, body);
  }
}

export class ArtifactContentTooLargeError extends ArtifactApiError {
  override readonly name = "ArtifactContentTooLargeError";
  constructor(message: string, body?: Record<string, unknown>) {
    super("CONTENT_TOO_LARGE", 400, message, body);
  }
}

/**
 * F064: 413 response from `POST /api/v1/artifacts/upload`. Distinct from
 * `ArtifactContentTooLargeError` (400 / `CONTENT_TOO_LARGE`) — the gateway
 * emits `TOO_LARGE` when the raw file or its base64-expanded encoding
 * exceeds the 5 MB cap on the upload path.
 */
export class ArtifactTooLargeError extends ArtifactApiError {
  override readonly name = "ArtifactTooLargeError";
  constructor(message: string, body?: Record<string, unknown>) {
    super("TOO_LARGE", 413, message, body);
  }
}

export class ArtifactNotFoundError extends ArtifactApiError {
  override readonly name = "ArtifactNotFoundError";
  constructor(message: string, body?: Record<string, unknown>) {
    super("NOT_FOUND", 404, message, body);
  }
}

export class ArtifactForbiddenError extends ArtifactApiError {
  override readonly name = "ArtifactForbiddenError";
  constructor(message: string, status: number, body?: Record<string, unknown>) {
    super("FORBIDDEN", status, message, body);
  }
}

export class ArtifactRateLimitedError extends ArtifactApiError {
  override readonly name = "ArtifactRateLimitedError";
  readonly retryAfterMs?: number;
  constructor(message: string, body?: Record<string, unknown>) {
    super("RATE_LIMITED", 429, message, body);
    const r = body?.retryAfterMs;
    this.retryAfterMs = typeof r === "number" ? r : undefined;
  }
}

/**
 * Decode a gateway error response body into the matching typed error.
 *
 * The gateway emits error bodies as `{ code: string, message: string, ... }`.
 * For unknown `code` values or non-JSON bodies, falls back to the generic
 * `ArtifactApiError` so callers can still branch with `instanceof`.
 */
function decodeArtifactError(
  status: number,
  rawBody: string,
): ArtifactApiError {
  let body: Record<string, unknown> | undefined;
  try {
    const parsed = JSON.parse(rawBody);
    if (parsed && typeof parsed === "object") {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = undefined;
  }

  const code = typeof body?.code === "string" ? body.code : undefined;
  const message =
    (typeof body?.message === "string" && body.message) ||
    `Artifact save failed: HTTP ${status}`;

  switch (code) {
    case "LOCK_HELD":
      return new ArtifactLockHeldError(message, body);
    case "LOCK_EXPIRING":
      return new ArtifactLockExpiringError(message, body);
    case "VERSION_CONFLICT":
      return new ArtifactVersionConflictError(message, body);
    case "UNSUPPORTED_TYPE":
      return new ArtifactUnsupportedTypeError(message, body);
    case "CONTENT_TOO_LARGE":
      return new ArtifactContentTooLargeError(message, body);
    case "TOO_LARGE":
      return new ArtifactTooLargeError(message, body);
    case "NOT_FOUND":
      return new ArtifactNotFoundError(message, body);
    case "RATE_LIMITED":
      return new ArtifactRateLimitedError(message, body);
    case "FORBIDDEN":
    case "PERMISSION_DENIED":
      return new ArtifactForbiddenError(message, status, body);
    default:
      if (status === 403 || status === 401) {
        return new ArtifactForbiddenError(message, status, body);
      }
      if (status === 404) {
        return new ArtifactNotFoundError(message, body);
      }
      if (status === 429) {
        return new ArtifactRateLimitedError(message, body);
      }
      if (status === 413) {
        return new ArtifactTooLargeError(message, body);
      }
      return new ArtifactApiError(
        code ?? `HTTP_${status}`,
        status,
        message,
        body,
      );
  }
}

// ─── CRUD ────────────────────────────────────────────────────────────

/**
 * Create a new artifact.
 * POST artifacts
 */
export async function createArtifact(
  runtime: CommuneRuntime,
  options: CreateArtifactOptions,
): Promise<Artifact> {
  validateArtifactOptions(options);
  const accountId = getDefaultAccountId(runtime);

  const body: Record<string, unknown> = {
    serverId: options.serverId,
    type: options.type,
    title: options.title,
    content: options.content,
  };
  if (options.channelId !== undefined) body.channelId = options.channelId;
  if (options.categoryId !== undefined) body.categoryId = options.categoryId;
  if (options.summary !== undefined) body.summary = options.summary;
  if (options.metadata !== undefined) body.metadata = options.metadata;

  const res = await runtime.http.fetch(accountId, "artifacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to create artifact", res.status, err);
  }

  return (await res.json()) as Artifact;
}

/**
 * F064: Upload a binary/text file as a new artifact.
 * POST artifacts/upload (multipart/form-data)
 *
 * Takes an OpenClaw-native file input (base64) and routes through the
 * gateway's multipart endpoint, which server-side-infers the artifact
 * `type` from MIME + filename. Performs client-side pre-validation (MIME
 * allowlist, 5 MB raw-bytes cap, title/summary lengths) so unsupported or
 * oversized inputs fail fast without a round-trip.
 *
 * Not wrapped in `sendWithRetry`: binary uploads have no idempotency key,
 * so retrying on 5xx would risk orphan artifacts + rate-limit burn.
 * Matches `createArtifact`'s no-retry stance.
 */
export async function uploadArtifactFile(
  runtime: CommuneRuntime,
  options: UploadArtifactFileOptions,
): Promise<Artifact> {
  const { serverId, channelId, categoryId, title, summary, file } = options;

  if (!file || !file.base64EncodedContent || !file.mimeType || !file.filename) {
    throw new Error(
      "file must include mimeType, base64EncodedContent, and filename",
    );
  }

  // F065: mirror the gateway's mutual-exclusion rule client-side so the
  // plugin fails fast before a guaranteed-400 multipart round trip.
  if (channelId && categoryId) {
    throw new Error(
      "Artifact scope is exclusive: pass channelId OR categoryId, not both",
    );
  }

  // Client-side MIME allowlist — fail fast before the multipart round-trip.
  // The gateway re-validates; this is purely for faster failure + a clearer
  // agent-facing error than the generic UNSUPPORTED_TYPE text.
  const normalizedMime = normalizeMimeType(file.mimeType);
  if (!SUPPORTED_UPLOAD_MIME_TYPES.includes(normalizedMime)) {
    throw new ArtifactUnsupportedTypeError(
      `Unsupported file MIME type: ${file.mimeType}. ` +
        `Supported: ${SUPPORTED_UPLOAD_MIME_TYPES.join(", ")}`,
    );
  }

  if (
    title !== undefined &&
    (title.length === 0 || title.length > MAX_TITLE_LENGTH)
  ) {
    throw new Error(`Artifact title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  if (summary !== undefined && summary.length > 500) {
    throw new Error("Artifact summary must be 0-500 characters");
  }

  // Decode base64 using web-standard `atob`. The plugin avoids Node's
  // `Buffer` elsewhere (see TextEncoder usage in this file and
  // streaming.ts), keep the pattern consistent.
  let bytes: Uint8Array;
  try {
    const binaryString = atob(file.base64EncodedContent);
    bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
  } catch {
    throw new Error("base64EncodedContent is not valid base64");
  }

  if (bytes.byteLength > MAX_CONTENT_SIZE) {
    throw new ArtifactTooLargeError(
      `File exceeds maximum upload size of ${MAX_CONTENT_SIZE} bytes`,
    );
  }

  const accountId = getDefaultAccountId(runtime);

  const formData = new FormData();
  formData.append(
    "file",
    new Blob([bytes as BlobPart], { type: normalizedMime }),
    file.filename,
  );
  formData.append("serverId", serverId);
  if (channelId) formData.append("channelId", channelId);
  if (categoryId) formData.append("categoryId", categoryId);
  if (title !== undefined) formData.append("title", title);
  if (summary !== undefined) formData.append("summary", summary);

  const res = await runtime.http.upload(
    accountId,
    "artifacts/upload",
    formData,
  );

  if (!res.ok) {
    const rawBody = await res.text();
    if (res.status >= 400 && res.status < 500) {
      throw decodeArtifactError(res.status, rawBody);
    }
    throw httpError("Failed to upload artifact", res.status, rawBody);
  }

  // Gateway wraps the artifact in a `{ ok: true, value: Artifact }` envelope
  // (see apps/gateway/src/modules/agents/artifact-routes.ts — `c.json(result, 201)`
  // where `result` is the service's Result<Artifact>). Unwrap defensively.
  const parsed = (await res.json()) as { ok: true; value: Artifact } | Artifact;
  if (
    parsed &&
    typeof parsed === "object" &&
    "ok" in parsed &&
    "value" in parsed
  ) {
    return (parsed as { ok: true; value: Artifact }).value;
  }
  return parsed as Artifact;
}

/**
 * Get an artifact by ID.
 * GET artifacts/{id}
 */
export async function getArtifact(
  runtime: CommuneRuntime,
  id: string,
): Promise<Artifact> {
  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(
    accountId,
    `artifacts/${encodeURIComponent(id)}`,
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to get artifact", res.status, err);
  }

  return (await res.json()) as Artifact;
}

export interface UpdateArtifactOptions {
  /**
   * UUIDv4 save nonce for F062/F063 dedup. If omitted, a fresh UUID is
   * generated ONCE before the retry loop opens (see ensureNonce pattern
   * in outbound.ts). Callers should provide their own nonce only when
   * coordinating an external retry — normal use should rely on the
   * auto-generated one.
   */
  saveNonce?: string;
  /**
   * ISO timestamp of the artifact's `updatedAt` as seen by the caller.
   * When present, the gateway enforces `WHERE updated_at = baseVersion`
   * and returns 409 VERSION_CONFLICT on mismatch. Omit for stateless
   * blind-overwrite semantics (lock-only enforcement).
   */
  baseVersion?: string;
  /** AbortSignal to cancel the underlying fetch. */
  signal?: AbortSignal;
}

/**
 * Update an existing artifact.
 * PUT artifacts/{id}
 *
 * Wraps the request in `sendWithRetry` so 5xx/429/network errors get
 * bounded exponential backoff. 4xx responses (including LOCK_HELD,
 * VERSION_CONFLICT, LOCK_EXPIRING) are NEVER retried — they throw the
 * matching typed error immediately.
 *
 * Contract:
 *   - `saveNonce` is generated ONCE outside the retry loop so every
 *     attempt carries the same UUID. Do not regenerate per-attempt.
 *   - The return value unwraps the gateway's `{ ok: true, value }` envelope.
 */
export async function updateArtifact(
  runtime: CommuneRuntime,
  id: string,
  changes: UpdateArtifactChanges,
  options: UpdateArtifactOptions = {},
): Promise<Artifact> {
  // Client-side validation — fail fast before hitting the network.
  if (
    changes.title !== undefined &&
    (changes.title.length === 0 || changes.title.length > MAX_TITLE_LENGTH)
  ) {
    throw new Error(`Artifact title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  if (
    changes.content !== undefined &&
    new TextEncoder().encode(changes.content).byteLength > MAX_CONTENT_SIZE
  ) {
    throw new Error(
      `Artifact content exceeds maximum size of ${MAX_CONTENT_SIZE} bytes`,
    );
  }

  // Reject empty payloads up front — the gateway will also reject but
  // we save a round trip and give a clearer error message.
  const hasField =
    changes.title !== undefined ||
    changes.summary !== undefined ||
    changes.content !== undefined ||
    changes.metadata !== undefined ||
    changes.pinned !== undefined;
  if (!hasField) {
    throw new Error("updateArtifact: changes must include at least one field");
  }

  const accountId = getDefaultAccountId(runtime);

  // ensureNonce pattern: generate the UUID ONCE before entering the retry
  // loop so every attempt carries the same nonce. F062 dedup on
  // (artifact_id, save_nonce) makes the retry safe — the second attempt
  // replays the originally stored row instead of double-inserting.
  const saveNonce = options.saveNonce ?? crypto.randomUUID();

  const body: Record<string, unknown> = { saveNonce };
  if (changes.title !== undefined) body.title = changes.title;
  if (changes.summary !== undefined) body.summary = changes.summary;
  if (changes.content !== undefined) body.content = changes.content;
  if (changes.metadata !== undefined) body.metadata = changes.metadata;
  if (changes.pinned !== undefined) body.pinned = changes.pinned;
  if (options.baseVersion !== undefined) body.baseVersion = options.baseVersion;

  return sendWithRetry(async () => {
    const res = await runtime.http.fetch(
      accountId,
      `artifacts/${encodeURIComponent(id)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: options.signal,
      },
    );

    if (!res.ok) {
      const rawBody = await res.text();
      if (res.status >= 400 && res.status < 500) {
        // 4xx → typed save error, NOT retried by sendWithRetry's classifier
        // because ArtifactApiError is a plain Error without status 5xx/429.
        // The 429 case throws ArtifactRateLimitedError which inherits from
        // ArtifactApiError — it's also not retried here, because rate-limit
        // backoff is the caller's responsibility (they know the semantic
        // retryAfterMs). isRetryable() in send-retry only handles
        // HttpStatusError — not ArtifactApiError subclasses.
        throw decodeArtifactError(res.status, rawBody);
      }
      // 5xx → HttpStatusError so sendWithRetry's classifier triggers backoff
      throw httpError("Failed to update artifact", res.status, rawBody);
    }

    const parsed = (await res.json()) as
      | { ok: true; value: Artifact }
      | Artifact;
    // Gateway response is `{ ok: true, value: Artifact }`; unwrap defensively
    // in case a future gateway version drops the envelope.
    if (
      parsed &&
      typeof parsed === "object" &&
      "ok" in parsed &&
      "value" in parsed
    ) {
      return (parsed as { ok: true; value: Artifact }).value;
    }
    return parsed as Artifact;
  });
}

/**
 * List artifacts with optional filters and search.
 * GET artifacts?serverId=...&channelId=...&search=...&type=...&limit=...
 */
export async function listArtifacts(
  runtime: CommuneRuntime,
  options: ListArtifactsOptions,
): Promise<{ artifacts: ArtifactSummary[]; hasMore: boolean }> {
  const accountId = getDefaultAccountId(runtime);

  // F065: the gateway rejects (channelId, categoryId) together with 400.
  // Fail fast so callers get a clear message instead of an HTTP error.
  if (options.channelId && options.categoryId) {
    throw new Error(
      "Artifact scope filter is exclusive: pass channelId OR categoryId, not both",
    );
  }

  const params = new URLSearchParams({ serverId: options.serverId });
  if (options.channelId) params.set("channelId", options.channelId);
  if (options.categoryId) params.set("categoryId", options.categoryId);
  if (options.search) params.set("search", options.search);
  if (options.type) params.set("type", options.type);
  if (options.limit) params.set("limit", String(options.limit));

  const res = await runtime.http.fetch(
    accountId,
    `artifacts?${params.toString()}`,
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to list artifacts", res.status, err);
  }

  const data = (await res.json()) as {
    ok: boolean;
    value: { artifacts: ArtifactSummary[]; hasMore: boolean };
  };
  return data.value;
}

/**
 * Delete an artifact.
 * DELETE artifacts/{id}
 */
export async function deleteArtifact(
  runtime: CommuneRuntime,
  id: string,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(
    accountId,
    `artifacts/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to delete artifact", res.status, err);
  }
}

// Re-export HttpStatusError for callers that want to distinguish 5xx/network
// failures (HttpStatusError / TypeError) from gateway-reported errors
// (ArtifactApiError subclasses).
export { HttpStatusError };
