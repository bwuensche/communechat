/**
 * Tool: commune_trigger_effect
 *
 * Triggers a visual effect in a Commune channel. Optionally sends a text
 * message before the effect.
 */
import { Type } from "@sinclair/typebox";
import type {
  PluginAPI,
  AgentToolDefinition,
  AgentToolResult,
  EffectType,
} from "../types/plugin-sdk.js";
import { getCommuneRuntime } from "../runtime.js";
import { triggerEffect } from "../effects.js";

const EFFECT_TYPES: EffectType[] = [
  "fireworks",
  "hearts",
  "thumbsUp",
  "confetti",
  "sparkles",
  "spaghettiMonster",
  "whaleAndPetunias",
  "timeToPause",
  "sparta",
  "neversleeps",
];

export function communeTriggerEffect(api: PluginAPI): AgentToolDefinition {
  return {
    name: "commune_trigger_effect",
    description:
      "Trigger a visual effect server-wide in a Commune server. " +
      "Optionally send a text message in a channel before the effect.",
    parameters: Type.Object({
      serverId: Type.String({
        description: "The server ID to trigger the effect in",
      }),
      channelId: Type.Optional(
        Type.String({
          description:
            "Optional channel ID to send a message in before the effect",
        }),
      ),
      effect: Type.Union(
        [
          Type.Literal("fireworks"),
          Type.Literal("hearts"),
          Type.Literal("thumbsUp"),
          Type.Literal("confetti"),
          Type.Literal("sparkles"),
          Type.Literal("spaghettiMonster"),
          Type.Literal("whaleAndPetunias"),
          Type.Literal("timeToPause"),
          Type.Literal("sparta"),
          Type.Literal("neversleeps"),
        ],
        { description: "The visual effect to trigger" },
      ),
      message: Type.Optional(
        Type.String({
          description:
            "Optional text message to send before triggering the effect",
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
        const effect = params.effect as string;
        const message = params.message as string | undefined;

        if (!serverId) {
          return {
            content: [{ type: "text", text: "Error: serverId is required" }],
          };
        }

        if (!effect || !EFFECT_TYPES.includes(effect as EffectType)) {
          return {
            content: [
              {
                type: "text",
                text: `Error: Invalid effect. Must be one of: ${EFFECT_TYPES.join(", ")}`,
              },
            ],
          };
        }

        const runtime = getCommuneRuntime();

        // If a message was provided, send it first via outbound
        if (message && channelId) {
          const { getDefaultAccountId } = await import("../runtime.js");
          const accountId = getDefaultAccountId(runtime);
          await runtime.http.fetch(
            accountId,
            `channels/${encodeURIComponent(channelId)}/messages`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content: message }),
            },
          );
        }

        triggerEffect(runtime, serverId, effect as EffectType);

        return {
          content: [
            {
              type: "text",
              text: `Effect triggered: ${effect} in server ${serverId}`,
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
