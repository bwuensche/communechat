/**
 * OpenClaw Commune Channel Plugin — Entry Point
 *
 * Exports a plugin object with { id, name, configSchema, register(api) }
 * following the OpenClaw plugin contract (v2026.3.14).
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

    api.registerChannel({ plugin: communePlugin });

    registerCommuneTools(api);

    api.registerService({
      id: "commune-ws",
      start: () => api.logger.info("[commune] WebSocket service ready"),
      stop: () => api.logger.info("[commune] WebSocket service stopped"),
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

    api.logger.info("[commune] Plugin registered");
  },
};

export default plugin;
