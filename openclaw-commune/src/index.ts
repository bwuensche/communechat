/**
 * OpenClaw Commune Channel Plugin — Entry Point
 *
 * Exports a plugin object with { id, name, configSchema, register(api) }
 * following the OpenClaw plugin contract (v2026.4.11).
 */
import type { PluginAPI } from "./types/plugin-sdk.js";
import { communePlugin } from "./channel.js";
import { registerCommuneTools } from "./tools/index.js";
import { setRuntime } from "./runtime.js";
import { parseCommuneAcpBindings } from "./acp.js";

const plugin = {
  id: "commune",
  name: "Commune",
  description: "Commune channel plugin — self-hosted community platform",
  configSchema: {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      baseUrl: {
        type: "string" as const,
        description:
          "Commune server base URL (e.g. https://commune.example.com)",
      },
      enableArtifacts: { type: "boolean" as const, default: true },
      enableEffects: { type: "boolean" as const, default: true },
      enableVoice: { type: "boolean" as const, default: false },
      enableGenui: { type: "boolean" as const, default: true },
    },
  },
  register(api: PluginAPI) {
    setRuntime(api);

    // Always register the channel adapter (needed for all modes)
    api.registerChannel({ plugin: communePlugin });

    // Tools and services only needed in full registration mode
    if (api.registrationMode === "full") {
      registerCommuneTools(api);

      api.registerService({
        id: "commune-ws",
        start: () => api.logger.info("[commune] WebSocket service ready"),
        stop: () => api.logger.info("[commune] WebSocket service stopped"),
      });

      // Register before_agent_reply hook for plugin-level message claiming
      api.registerHook("before_agent_reply", async (event: unknown) => {
        const ev = event as Record<string, unknown>;
        const cleanedBody = ev?.cleanedBody;
        if (typeof cleanedBody !== "string" || cleanedBody.length === 0)
          return undefined;

        // Handle /commune slash commands at the plugin level
        const match = cleanedBody.match(/^\/commune\s+(effects|status)\b/i);
        if (!match) return undefined;

        const subcommand = match[1]!.toLowerCase();

        switch (subcommand) {
          case "effects":
            return {
              handled: true,
              reply: {
                text: "Available effects: fireworks, hearts, thumbsUp, confetti, sparkles, spaghettiMonster, whaleAndPetunias, timeToPause, sparta, neversleeps",
              },
              reason: "commune-plugin-slash-command",
            };
          case "status":
            return {
              handled: true,
              reply: {
                text: "Commune plugin is active and connected.",
              },
              reason: "commune-plugin-slash-command",
            };
          default:
            return undefined;
        }
      });

      // Log ACP binding status
      const acpBindings = parseCommuneAcpBindings(api.config);
      if (acpBindings.length > 0) {
        api.logger.info(
          `[commune] ${acpBindings.length} ACP binding(s) configured`,
        );
        for (const b of acpBindings) {
          api.logger.info(
            `[commune]   ${b.match.peer.kind}:${b.match.peer.id} → agent:${b.agentId} (${b.acp?.mode ?? "persistent"})`,
          );
        }
      }
    }

    api.logger.info(
      `[commune] Plugin registered (mode: ${api.registrationMode})`,
    );
  },
};

export default plugin;
