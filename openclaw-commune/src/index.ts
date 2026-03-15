/**
 * OpenClaw Commune Channel Plugin — Entry Point
 *
 * Called by the OpenClaw plugin runtime to register the Commune channel
 * and associated tools.
 */
import type { PluginAPI } from "./types/plugin-sdk.js";
import { createCommuneChannel } from "./channel.js";
import { registerCommuneTools } from "./tools/index.js";

export default function register(api: PluginAPI): void {
  const log = api.logger;
  log.info("Registering Commune channel plugin");

  // Register the channel adapter
  const channel = createCommuneChannel(api);
  api.registerChannel(channel);

  // Register agent tools (artifacts, effects, audio)
  registerCommuneTools(api);

  log.info("Commune channel plugin registered", {
    capabilities: channel.capabilities,
  });
}
