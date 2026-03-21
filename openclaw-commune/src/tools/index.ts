/**
 * Tool registration barrel — registers all Commune agent tools.
 * Respects plugin config flags: only registers tools whose feature is enabled.
 */
import type { PluginAPI } from "../types/plugin-sdk.js";
import { resolveConfig } from "../config.js";
import { communeUploadArtifact } from "./commune-artifacts.js";
import { communeListArtifacts } from "./commune-list-artifacts.js";
import { communeTriggerEffect } from "./commune-effects.js";
import { communePlaySound } from "./commune-audio.js";

export function registerCommuneTools(api: PluginAPI): void {
  const config = resolveConfig(api.config);

  if (config.enableArtifacts) {
    api.registerTool(communeUploadArtifact(api));
    api.registerTool(communeListArtifacts(api));
  }

  if (config.enableEffects) {
    api.registerTool(communeTriggerEffect(api));
    api.registerTool(communePlaySound(api));
  }
}
