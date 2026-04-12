/**
 * Tool: commune_upload_artifact
 *
 * Creates a rich content artifact (HTML, Markdown, JSON, text) in a channel
 * and returns a render URL.
 */
import { Type } from "@sinclair/typebox";
import type {
  PluginAPI,
  AgentToolDefinition,
  AgentToolResult,
  ArtifactType,
} from "../types/plugin-sdk.js";
import { buildUrl, getCommuneRuntime } from "../runtime.js";
import { resolveConfig } from "../config.js";
import { createArtifact } from "../artifacts.js";

const VALID_TYPES = ["html", "markdown", "json", "text"] as const;

export function communeUploadArtifact(api: PluginAPI): AgentToolDefinition {
  const pluginConfig = resolveConfig(api.config);

  return {
    name: "commune_upload_artifact",
    description:
      "Create a rich content artifact (HTML, Markdown, JSON, or text) " +
      "in a Commune channel. Returns a URL to the rendered artifact.",
    parameters: Type.Object({
      target: Type.Object(
        {
          channelId: Type.String({ description: "The channel ID" }),
          serverId: Type.String({ description: "The server ID" }),
        },
        { description: "Target location with channelId and serverId" },
      ),
      title: Type.String({
        description: "Artifact title (max 255 characters)",
      }),
      content: Type.String({ description: "Artifact content (max 5MB)" }),
      contentType: Type.Union(
        [
          Type.Literal("html"),
          Type.Literal("markdown"),
          Type.Literal("json"),
          Type.Literal("text"),
        ],
        { description: "Content type of the artifact" },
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
        const target = params.target as {
          channelId: string;
          serverId: string;
        };
        const title = params.title as string;
        const content = params.content as string;
        const contentType = params.contentType as string;
        const summary = params.summary as string | undefined;

        if (!target?.channelId || !target?.serverId) {
          return {
            content: [
              {
                type: "text",
                text: "Error: target must include channelId and serverId",
              },
            ],
          };
        }

        if (!title || !content || !contentType) {
          return {
            content: [
              {
                type: "text",
                text: "Error: title, content, and contentType are required",
              },
            ],
          };
        }

        if (
          !VALID_TYPES.includes(contentType as (typeof VALID_TYPES)[number])
        ) {
          return {
            content: [
              {
                type: "text",
                text: `Error: Invalid contentType. Must be one of: ${VALID_TYPES.join(", ")}`,
              },
            ],
          };
        }

        const runtime = getCommuneRuntime();
        const artifact = await createArtifact(runtime, {
          serverId: target.serverId,
          channelId: target.channelId,
          type: contentType as ArtifactType,
          title,
          content,
          summary,
        });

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
        return {
          content: [
            {
              type: "text",
              text: `Error: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    },
  };
}
