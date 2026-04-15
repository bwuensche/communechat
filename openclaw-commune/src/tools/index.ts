/**
 * Tool registration barrel — registers all Commune agent tools.
 * Respects plugin config flags: only registers tools whose feature is enabled.
 */
import type { PluginAPI } from "../types/plugin-sdk.js";
import { resolveConfig } from "../config.js";
import { communeUploadArtifact } from "./commune-artifacts.js";
import { communeListArtifacts } from "./commune-list-artifacts.js";
import { communeUpdateArtifact } from "./commune-update-artifact.js";
import { communeTriggerEffect } from "./commune-effects.js";
import { communePlaySound } from "./commune-audio.js";

export function registerCommuneTools(api: PluginAPI): void {
  const config = resolveConfig(api.config);

  if (config.enableArtifacts) {
    api.registerTool(communeUploadArtifact(api));
    api.registerTool(communeListArtifacts(api));
  }

  // F063 (opt-in): artifact editing. Separate from enableArtifacts so
  // operators can enable view/create without granting edit rights.
  if (config.enableArtifactEditing) {
    api.registerTool(communeUpdateArtifact(api));
    api.logger.warn(
      "commune_update_artifact tool registered (F063). The bot's role " +
        "must also hold the EDIT_ARTIFACTS permission on the target " +
        "server, otherwise every save will fail with FORBIDDEN.",
    );
  }

  if (config.enableEffects) {
    api.registerTool(communeTriggerEffect(api));
    api.registerTool(communePlaySound(api));
  }
}
