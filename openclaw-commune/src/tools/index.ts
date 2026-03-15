/**
 * Tool registration barrel — registers all Commune agent tools.
 */
import type { PluginAPI } from "../types/plugin-sdk.js";
import { communeUploadArtifact } from "./commune-artifacts.js";
import { communeListArtifacts } from "./commune-list-artifacts.js";
import { communeTriggerEffect } from "./commune-effects.js";
import { communePlaySound } from "./commune-audio.js";

export function registerCommuneTools(api: PluginAPI): void {
  api.registerTool(communeUploadArtifact(api));
  api.registerTool(communeListArtifacts(api));
  api.registerTool(communeTriggerEffect(api));
  api.registerTool(communePlaySound(api));
}
