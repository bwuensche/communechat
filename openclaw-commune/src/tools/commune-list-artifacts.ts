/**
 * Tool: commune_list_artifacts
 *
 * Search and list artifacts in a Commune server or channel.
 */
import { Type } from "@sinclair/typebox";
import type {
  PluginAPI,
  AgentToolDefinition,
  AgentToolResult,
} from "../types/plugin-sdk.js";
import { getCommuneRuntime } from "../runtime.js";
import { listArtifacts } from "../artifacts.js";

export function communeListArtifacts(api: PluginAPI): AgentToolDefinition {
  return {
    name: "commune_list_artifacts",
    description:
      "Search and list artifacts in a Commune server or channel. " +
      "Returns artifact summaries (id, title, type, author, date).",
    parameters: Type.Object({
      serverId: Type.String({ description: "The server ID to search in" }),
      channelId: Type.Optional(
        Type.String({
          description:
            "Optional channel ID to scope the search. Mutually exclusive with categoryId.",
        }),
      ),
      categoryId: Type.Optional(
        Type.String({
          description:
            "F065: optional category ID to scope the search. Mutually exclusive with channelId.",
        }),
      ),
      search: Type.Optional(
        Type.String({
          description:
            "Optional search query to filter by title or summary (full-text search)",
        }),
      ),
      type: Type.Optional(
        Type.Union(
          [
            Type.Literal("html"),
            Type.Literal("markdown"),
            Type.Literal("json"),
            Type.Literal("image"),
            Type.Literal("text"),
          ],
          { description: "Optional filter by artifact type" },
        ),
      ),
      limit: Type.Optional(
        Type.Number({
          description: "Max results to return (default 10, max 100)",
          default: 10,
        }),
      ),
    }),

    async execute(
      _id: string,
      params: Record<string, unknown>,
    ): Promise<AgentToolResult> {
      try {
        const serverId = params.serverId as string;
        const channelId = params.channelId as string | undefined;
        const categoryId = params.categoryId as string | undefined;
        const search = params.search as string | undefined;
        const type = params.type as string | undefined;
        const limit = params.limit as number | undefined;

        if (!serverId) {
          return {
            content: [{ type: "text", text: "Error: serverId is required" }],
          };
        }

        // F065: scope is exclusive. Fail fast on impossible combo instead
        // of burning a round trip against the gateway's 400.
        if (channelId && categoryId) {
          return {
            content: [
              {
                type: "text",
                text: "Error: specify at most one of channelId or categoryId",
              },
            ],
          };
        }

        const runtime = getCommuneRuntime();
        const result = await listArtifacts(runtime, {
          serverId,
          channelId,
          categoryId,
          search,
          type: type as
            | "html"
            | "markdown"
            | "json"
            | "image"
            | "text"
            | undefined,
          limit: limit ? Math.min(Math.max(limit, 1), 100) : 10,
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                artifacts: result.artifacts.map((a) => ({
                  id: a.id,
                  title: a.title,
                  type: a.type,
                  summary: a.summary,
                  authorId: a.authorId,
                  channelId: a.channelId,
                  categoryId: a.categoryId,
                  createdAt: a.createdAt,
                })),
                hasMore: result.hasMore,
                count: result.artifacts.length,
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
