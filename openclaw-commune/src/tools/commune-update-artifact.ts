/**
 * Tool: commune_update_artifact
 *
 * F063 Phase A (shipped 2026-04-14, hardened 2026-04-15): edit an existing
 * artifact's title, summary, content, metadata, or pinned state.
 *
 * Contract:
 *   - Optional `baseVersion` for optimistic concurrency. When provided, the
 *     gateway enforces `WHERE updated_at = ?` and returns 409
 *     VERSION_CONFLICT on mismatch. Bots that read the artifact right
 *     before saving should always pass the read's `updatedAt` as
 *     `baseVersion`.
 *   - Optional `saveNonce` for caller-coordinated idempotency. If omitted,
 *     the helper generates a stable UUID once before the retry loop opens
 *     — callers on a single call path almost never need to pass this.
 *   - Lockless: this tool does NOT auto-acquire a soft lock. Bots are
 *     stateless; the gateway's lock-only fallback (when `baseVersion` is
 *     omitted) still protects against write storms, and the lock holder's
 *     human editor in the web UI will still see the bot's save via the
 *     `artifact:updated` WS event.
 *
 * Response shape: always an MCP-style `{ content: [{ type: "text", text }] }`
 * result where `text` is a JSON-encoded success or error envelope. This
 * matches OpenClaw's existing tool parsing — the runtime doesn't require
 * structured content blocks.
 */
import { Type } from "@sinclair/typebox";
import type {
  PluginAPI,
  AgentToolDefinition,
  AgentToolResult,
} from "../types/plugin-sdk.js";
import { buildUrl, getCommuneRuntime } from "../runtime.js";
import { resolveConfig } from "../config.js";
import {
  updateArtifact,
  ArtifactApiError,
  ArtifactLockHeldError,
  ArtifactVersionConflictError,
  ArtifactLockExpiringError,
  ArtifactRateLimitedError,
} from "../artifacts.js";

const MAX_CONTENT_SIZE = 5 * 1024 * 1024;

export function communeUpdateArtifact(api: PluginAPI): AgentToolDefinition {
  const pluginConfig = resolveConfig(api.config);

  return {
    name: "commune_update_artifact",
    description:
      "Update an existing Commune artifact (title, summary, content, " +
      "metadata, or pinned state). Returns the new version number and " +
      "updated timestamp. Pass `baseVersion` (the artifact's last-known " +
      "updatedAt) to guard against overwriting concurrent human edits — " +
      "you'll get a VERSION_CONFLICT error if someone else saved in the " +
      "meantime. Requires the bot to hold the EDIT_ARTIFACTS permission " +
      "on the target server. Content is capped at 5 MB.",
    parameters: Type.Object({
      artifactId: Type.String({
        description: "UUID of the artifact to update",
      }),
      changes: Type.Object(
        {
          title: Type.Optional(
            Type.String({ description: "New title (1-255 chars)" }),
          ),
          summary: Type.Optional(
            Type.String({
              description: "New short summary (max 500 chars)",
            }),
          ),
          content: Type.Optional(
            Type.String({
              description:
                "New content body. Replacing content creates a new " +
                "artifact_versions row. Max 5 MB.",
            }),
          ),
          metadata: Type.Optional(
            Type.Record(Type.String(), Type.Unknown(), {
              description: "Structured metadata (small object)",
            }),
          ),
          pinned: Type.Optional(
            Type.Boolean({
              description: "Pin or unpin the artifact in its channel",
            }),
          ),
        },
        {
          description:
            "Fields to update. At least one must be set. Omit a field " +
            "to leave it unchanged.",
        },
      ),
      baseVersion: Type.Optional(
        Type.String({
          description:
            "ISO timestamp of the artifact's updatedAt as observed by " +
            "the caller. If provided, the save is rejected with " +
            "VERSION_CONFLICT when another editor has saved since. " +
            "Omit for blind-overwrite semantics (lock-only enforcement).",
        }),
      ),
      saveNonce: Type.Optional(
        Type.String({
          description:
            "UUIDv4 for idempotent retry. Rarely needs to be set by the " +
            "caller — the helper generates a stable nonce automatically.",
        }),
      ),
    }),

    async execute(
      _id: string,
      params: Record<string, unknown>,
    ): Promise<AgentToolResult> {
      const ok = (payload: Record<string, unknown>): AgentToolResult => ({
        content: [
          { type: "text", text: JSON.stringify({ ok: true, ...payload }) },
        ],
      });
      const fail = (payload: Record<string, unknown>): AgentToolResult => ({
        content: [
          { type: "text", text: JSON.stringify({ ok: false, ...payload }) },
        ],
      });

      try {
        const artifactId = params.artifactId;
        const changes = params.changes as
          | {
              title?: string;
              summary?: string;
              content?: string;
              metadata?: Record<string, unknown>;
              pinned?: boolean;
            }
          | undefined;
        const baseVersion = params.baseVersion as string | undefined;
        const saveNonce = params.saveNonce as string | undefined;

        if (typeof artifactId !== "string" || artifactId.length === 0) {
          return fail({
            code: "VALIDATION_ERROR",
            message: "artifactId is required",
          });
        }

        if (!changes || typeof changes !== "object") {
          return fail({
            code: "VALIDATION_ERROR",
            message: "changes object is required",
          });
        }

        const hasField =
          changes.title !== undefined ||
          changes.summary !== undefined ||
          changes.content !== undefined ||
          changes.metadata !== undefined ||
          changes.pinned !== undefined;
        if (!hasField) {
          return fail({
            code: "VALIDATION_ERROR",
            message:
              "changes must include at least one of: title, summary, " +
              "content, metadata, pinned",
          });
        }

        // Pre-request 5MB check — fail fast before crossing the wire.
        if (typeof changes.content === "string") {
          const bytes = new TextEncoder().encode(changes.content).byteLength;
          if (bytes > MAX_CONTENT_SIZE) {
            return fail({
              code: "CONTENT_TOO_LARGE",
              message: `content is ${bytes} bytes; max is ${MAX_CONTENT_SIZE}`,
            });
          }
        }

        const runtime = getCommuneRuntime();
        const artifact = await updateArtifact(runtime, artifactId, changes, {
          baseVersion,
          saveNonce,
        });

        const renderUrl = buildUrl(
          pluginConfig.baseUrl,
          `artifacts/${encodeURIComponent(artifact.id)}/render`,
        );

        return ok({
          id: artifact.id,
          url: renderUrl,
          title: artifact.title,
          type: artifact.type,
          updatedAt: artifact.updatedAt,
          versionNumber: artifact.versionCount,
          hint:
            "If you save again, pass this `updatedAt` as `baseVersion` to " +
            "detect concurrent edits by other editors.",
        });
      } catch (err) {
        // Typed F063 save errors — give the agent structured branching
        // information so it can decide to reload, wait, or give up.
        if (err instanceof ArtifactVersionConflictError) {
          return fail({
            code: "VERSION_CONFLICT",
            message: err.message,
            currentUpdatedAt: err.currentUpdatedAt,
            hint:
              "Another editor saved since your last read. Re-read the " +
              "artifact to get the new updatedAt, then retry the save " +
              "with the fresh baseVersion.",
          });
        }
        if (err instanceof ArtifactLockHeldError) {
          return fail({
            code: "LOCK_HELD",
            message: err.message,
            holder: err.holder,
            hint:
              "Another editor (likely a human) is actively editing this " +
              "artifact. Wait for the lock to release or pick a different " +
              "artifact.",
          });
        }
        if (err instanceof ArtifactLockExpiringError) {
          return fail({
            code: "LOCK_EXPIRING",
            message: err.message,
            hint:
              "The current lock has less than 30 seconds left. Retry the " +
              "save in a few seconds after the lock clears.",
          });
        }
        if (err instanceof ArtifactRateLimitedError) {
          return fail({
            code: "RATE_LIMITED",
            message: err.message,
            retryAfterMs: err.retryAfterMs,
          });
        }
        if (err instanceof ArtifactApiError) {
          return fail({
            code: err.code,
            message: err.message,
            status: err.status,
          });
        }
        // Unknown failure (network, timeout, 5xx that exhausted retries, …)
        return fail({
          code: "UNKNOWN",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
  };
}
