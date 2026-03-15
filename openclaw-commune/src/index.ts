/**
 * OpenClaw Commune Channel Plugin — Entry Point
 *
 * Exports a plugin object with { id, name, configSchema, register(api) }
 * following the OpenClaw plugin contract (v2026.3.13).
 */
import type { PluginAPI } from "./types/plugin-sdk.js";
import { communePlugin } from "./channel.js";
import { registerCommuneTools } from "./tools/index.js";
import { setRuntime } from "./runtime.js";

const plugin = {
  id: "commune",
  name: "Commune",
  description: "Commune channel plugin — self-hosted community platform",
  configSchema: {
    type: "object" as const,
    additionalProperties: false,
    properties: {},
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

    api.logger.info("[commune] Plugin registered");
  },
};

export default plugin;
