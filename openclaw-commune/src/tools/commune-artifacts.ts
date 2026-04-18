/**
 * Tool: commune_upload_artifact
 *
 * Creates a rich content artifact in a channel and returns a render URL.
 * Two input modes:
 *   1. `content` + `contentType` — inline string (html / markdown / json / text).
 *   2. `file` — OpenClaw-native base64 file, type inferred server-side from
 *      MIME + filename. Added in F064; routes through the multipart
 *      `POST /api/v1/artifacts/upload` endpoint and supports images.
 *
 * Exactly one input mode must be provided per invocation.
 */
import { Type } from "@sinclair/typebox";
import type {
  PluginAPI,
  AgentToolDefinition,
  AgentToolResult,
  ArtifactType,
  UploadArtifactFileOptions,
} from "../types/plugin-sdk.js";
import { SUPPORTED_UPLOAD_MIME_TYPES } from "../types/plugin-sdk.js";
import { buildUrl, getCommuneRuntime } from "../runtime.js";
import { resolveConfig } from "../config.js";
import {
  createArtifact,
  uploadArtifactFile,
  ArtifactUnsupportedTypeError,
  ArtifactTooLargeError,
  ArtifactForbiddenError,
  ArtifactRateLimitedError,
} from "../artifacts.js";

const VALID_TYPES = ["html", "markdown", "json", "text"] as const;

function errorResult(text: string): AgentToolResult {
  return { content: [{ type: "text", text }] };
}

export function communeUploadArtifact(api: PluginAPI): AgentToolDefinition {
  const pluginConfig = resolveConfig(api.config);

  return {
    name: "commune_upload_artifact",
    description:
      "Create a rich content artifact (HTML, Markdown, JSON, text, or " +
      "image) in a Commune channel. Returns a URL to the rendered " +
      "artifact. Provide either `content` + `contentType` for inline " +
      "strings, or `file` for a base64-encoded file (type is inferred).",
    parameters: Type.Object({
      target: Type.Object(
        {
          serverId: Type.String({ description: "The server ID" }),
          channelId: Type.Optional(
            Type.String({
              description:
                "Channel scope. Mutually exclusive with categoryId. " +
                "Omit both channelId and categoryId for server-wide scope.",
            }),
          ),
          categoryId: Type.Optional(
            Type.String({
              description:
                "F065: category scope. Mutually exclusive with channelId. " +
                "Omit both for server-wide scope.",
            }),
          ),
        },
        {
          description:
            "Target location: serverId is required; scope is one of channelId, categoryId, or neither (server-wide).",
        },
      ),
      title: Type.Optional(
        Type.String({
          description:
            "Artifact title (max 255 characters). Required for inline " +
            "content; optional for file uploads (defaults to the filename " +
            "without extension).",
        }),
      ),
      content: Type.Optional(
        Type.String({
          description:
            "Inline artifact content (max 5 MB). Use with `contentType`. " +
            "Mutually exclusive with `file`.",
        }),
      ),
      contentType: Type.Optional(
        Type.Union(
          [
            Type.Literal("html"),
            Type.Literal("markdown"),
            Type.Literal("json"),
            Type.Literal("text"),
          ],
          {
            description:
              "Content type for inline `content`. Required when `content` " +
              "is provided; ignored when `file` is provided.",
          },
        ),
      ),
      file: Type.Optional(
        Type.Object(
          {
            mimeType: Type.String({
              description:
                "MIME type of the file (e.g. image/png, text/markdown). " +
                "Supported: " +
                SUPPORTED_UPLOAD_MIME_TYPES.join(", "),
            }),
            base64EncodedContent: Type.String({
              description:
                "Base64-encoded file contents (raw bytes, not a data URL). " +
                "Max 5 MB decoded.",
            }),
            filename: Type.String({
              description:
                "Source filename. Used as a fallback for title and for " +
                "type inference when MIME is generic.",
            }),
          },
          {
            description:
              "Upload a file as an artifact. Type is inferred server-side " +
              "from MIME + filename. Mutually exclusive with `content`.",
          },
        ),
      ),
      summary: Type.Optional(
        Type.String({ description: "Optional short summary of the artifact" }),
      ),
    }),

    async execute(
      _id: string,
      params: Record<string, unknown>,
    ): Promise<AgentToolResult> {
      try {
        const target = params.target as
          | { serverId?: string; channelId?: string; categoryId?: string }
          | undefined;
        const title = params.title as string | undefined;
        const content = params.content as string | undefined;
        const contentType = params.contentType as string | undefined;
        const summary = params.summary as string | undefined;
        const file = params.file as
          | {
              mimeType?: string;
              base64EncodedContent?: string;
              filename?: string;
            }
          | undefined;

        if (!target?.serverId) {
          return errorResult("Error: target must include serverId");
        }

        // F065: mirror the gateway's scope mutual-exclusion rule so we fail
        // fast on impossible combos instead of burning a round trip.
        if (target.channelId && target.categoryId) {
          return errorResult(
            "Error: target must specify at most one of channelId or categoryId",
          );
        }

        // Mutual exclusion: exactly one input mode.
        const hasContent = content !== undefined && content !== "";
        const hasFile = file !== undefined;
        if (hasContent && hasFile) {
          return errorResult(
            "Error: provide either `content` + `contentType` OR `file`, not both",
          );
        }
        if (!hasContent && !hasFile) {
          return errorResult(
            "Error: provide either `content` + `contentType` (inline) or `file` (upload)",
          );
        }

        const runtime = getCommuneRuntime();
        let artifact: { id: string; title: string; type: ArtifactType };

        if (hasFile) {
          // Helper validates required fields and throws a clear message;
          // the try/catch surfaces it to the agent.
          artifact = await uploadArtifactFile(runtime, {
            serverId: target.serverId,
            channelId: target.channelId,
            categoryId: target.categoryId,
            title,
            summary,
            file: file as UploadArtifactFileOptions["file"],
          });
        } else {
          if (!title || !content || !contentType) {
            return errorResult(
              "Error: title, content, and contentType are required for inline content",
            );
          }
          if (
            !VALID_TYPES.includes(contentType as (typeof VALID_TYPES)[number])
          ) {
            return errorResult(
              `Error: Invalid contentType. Must be one of: ${VALID_TYPES.join(", ")}`,
            );
          }
          artifact = await createArtifact(runtime, {
            serverId: target.serverId,
            channelId: target.channelId,
            categoryId: target.categoryId,
            type: contentType as ArtifactType,
            title,
            content,
            summary,
          });
        }

        const renderUrl = buildUrl(
          pluginConfig.baseUrl,
          `artifacts/${encodeURIComponent(artifact.id)}/render`,
        );

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                id: artifact.id,
                url: renderUrl,
                title: artifact.title,
                type: artifact.type,
                hint: "Use the artifact id in artifactIds when sending a message to attach a preview card",
              }),
            },
          ],
        };
      } catch (err) {
        // Map F063/F064 typed errors to agent-friendly messages. Anything
        // else falls through to the generic Error formatter.
        if (err instanceof ArtifactUnsupportedTypeError) {
          return errorResult(
            `Error: Unsupported file type. Supported: ${SUPPORTED_UPLOAD_MIME_TYPES.join(", ")}`,
          );
        }
        if (err instanceof ArtifactTooLargeError) {
          return errorResult(
            "Error: File exceeds the 5 MB artifact size limit",
          );
        }
        if (err instanceof ArtifactForbiddenError) {
          return errorResult(
            "Error: Missing permission to upload artifacts in this server/channel",
          );
        }
        if (err instanceof ArtifactRateLimitedError) {
          return errorResult(
            "Error: Rate limited — too many artifact uploads. Try again shortly.",
          );
        }
        return errorResult(
          `Error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  };
}
