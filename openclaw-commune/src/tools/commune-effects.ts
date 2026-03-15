/**
 * Tool: commune_trigger_effect
 *
 * Triggers a visual effect in a Commune channel. Optionally sends a text
 * message before the effect.
 */
import type {
  PluginAPI,
  ToolDefinition,
  ToolResult,
} from "../types/plugin-sdk.js";
import { getCommuneRuntime } from "../runtime.js";
import { triggerEffect } from "../effects.js";
import type { EffectType } from "../types/plugin-sdk.js";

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

export function communeTriggerEffect(api: PluginAPI): ToolDefinition {
  return {
    name: "commune_trigger_effect",
    description:
      "Trigger a visual effect in a Commune channel. " +
      "Optionally send a text message before the effect.",
    parameters: {
      channelId: {
        type: "string",
        description: "The channel ID to trigger the effect in",
        required: true,
      },
      effect: {
        type: "string",
        description: "The effect to trigger",
        enum: EFFECT_TYPES as string[],
        required: true,
      },
      message: {
        type: "string",
        description:
          "Optional text message to send before triggering the effect",
      },
    },

    async execute(params: Record<string, unknown>): Promise<ToolResult> {
      try {
        const channelId = params.channelId as string | undefined;
        const effect = params.effect as string | undefined;
        const message = params.message as string | undefined;

        if (!channelId) {
          return { success: false, error: "channelId is required" };
        }

        if (!effect || !EFFECT_TYPES.includes(effect as EffectType)) {
          return {
            success: false,
            error: `Invalid effect. Must be one of: ${EFFECT_TYPES.join(", ")}`,
          };
        }

        const runtime = getCommuneRuntime(api);

        // If a message was provided, send it first via outbound
        if (message) {
          // Use the runtime HTTP client to send the message
          const { getDefaultAccountId } = await import("../threading.js");
          const accountId = getDefaultAccountId(runtime);
          await runtime.http.fetch(
            accountId,
            `channels/${channelId}/messages`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content: message }),
            },
          );
        }

        triggerEffect(runtime, channelId, effect as EffectType);

        return {
          success: true,
          data: { effect, channelId },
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
