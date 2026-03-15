/**
 * Tool: commune_upload_artifact
 *
 * Creates a rich content artifact (HTML, Markdown, JSON, text) in a channel
 * and returns a render URL.
 */
import type {
  PluginAPI,
  ToolDefinition,
  ToolResult,
} from "../types/plugin-sdk.js";
import { getCommuneRuntime } from "../runtime.js";
import { resolveConfig } from "../config.js";
import { createArtifact } from "../artifacts.js";
import type { ArtifactType } from "../types/plugin-sdk.js";

const VALID_TYPES = ["html", "markdown", "json", "text"] as const;

export function communeUploadArtifact(api: PluginAPI): ToolDefinition {
  const pluginConfig = resolveConfig(api);

  return {
    name: "commune_upload_artifact",
    description:
      "Create a rich content artifact (HTML, Markdown, JSON, or text) " +
      "in a Commune channel. Returns a URL to the rendered artifact.",
    parameters: {
      target: {
        type: "object",
        description: "Target location with channelId and serverId properties",
        required: true,
      },
      title: {
        type: "string",
        description: "Artifact title (max 255 characters)",
        required: true,
      },
      content: {
        type: "string",
        description: "Artifact content (max 5MB)",
        required: true,
      },
      contentType: {
        type: "string",
        description: "Content type of the artifact",
        enum: ["html", "markdown", "json", "text"],
        required: true,
      },
      summary: {
        type: "string",
        description: "Optional short summary of the artifact",
      },
    },

    async execute(params: Record<string, unknown>): Promise<ToolResult> {
      try {
        const target = params.target as
          | { channelId?: string; serverId?: string }
          | undefined;
        const title = params.title as string | undefined;
        const content = params.content as string | undefined;
        const contentType = params.contentType as string | undefined;
        const summary = params.summary as string | undefined;

        if (!target?.channelId || !target?.serverId) {
          return {
            success: false,
            error: "target must include channelId and serverId",
          };
        }

        if (!title || !content || !contentType) {
          return {
            success: false,
            error: "title, content, and contentType are required",
          };
        }

        if (
          !VALID_TYPES.includes(contentType as (typeof VALID_TYPES)[number])
        ) {
          return {
            success: false,
            error: `Invalid contentType. Must be one of: ${VALID_TYPES.join(", ")}`,
          };
        }

        const runtime = getCommuneRuntime(api);
        const artifact = await createArtifact(runtime, {
          serverId: target.serverId,
          channelId: target.channelId,
          type: contentType as ArtifactType,
          title,
          content,
          summary,
        });

        const baseUrl = pluginConfig.baseUrl;
        const renderUrl = `${baseUrl}/artifacts/${artifact.id}/render`;

        return {
          success: true,
          data: {
            id: artifact.id,
            url: renderUrl,
            title: artifact.title,
            type: artifact.type,
          },
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}
