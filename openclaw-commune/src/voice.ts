/**
 * Voice — experimental/stubbed voice channel support.
 */
import type { CommuneRuntime } from "./runtime.js";
import type { CommunePluginConfig } from "./config.js";
import { getDefaultAccountId } from "./threading.js";

/**
 * Join a voice channel. Sends WS: { type: "voice:join", channelId }
 * Guarded by enableVoice config. Logs a warning that voice is experimental.
 */
export function joinVoice(
  runtime: CommuneRuntime,
  channelId: string,
  pluginConfig: CommunePluginConfig,
): void {
  if (!pluginConfig.enableVoice) {
    console.warn("[commune] Voice is disabled in plugin config");
    return;
  }

  console.warn("[commune] Voice support is experimental and stubbed");

  const accountId = getDefaultAccountId(runtime);
  const ws = runtime.ws.get(accountId);
  if (!ws) {
    throw new Error(`No WebSocket connection for account ${accountId}`);
  }

  ws.send(JSON.stringify({ type: "voice:join", channelId }));
}

/**
 * Leave a voice channel. Sends WS: { type: "voice:leave", channelId }
 * Guarded by enableVoice config.
 */
export function leaveVoice(
  runtime: CommuneRuntime,
  channelId: string,
  pluginConfig: CommunePluginConfig,
): void {
  if (!pluginConfig.enableVoice) {
    console.warn("[commune] Voice is disabled in plugin config");
    return;
  }

  console.warn("[commune] Voice support is experimental and stubbed");

  const accountId = getDefaultAccountId(runtime);
  const ws = runtime.ws.get(accountId);
  if (!ws) {
    throw new Error(`No WebSocket connection for account ${accountId}`);
  }

  ws.send(JSON.stringify({ type: "voice:leave", channelId }));
}
