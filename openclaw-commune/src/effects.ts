/**
 * Effects — trigger visual effects in a channel via WebSocket.
 */
import type { CommuneRuntime } from "./runtime.js";
import type { EffectType } from "./types/plugin-sdk.js";
import { getDefaultAccountId } from "./threading.js";

/** Client-side cooldown tracking: 5 seconds per user. */
const lastTriggerTime = new Map<string, number>();
const COOLDOWN_MS = 5000;

/**
 * Trigger a visual effect in the given channel.
 * Sends a WS message: { type: "effect:trigger", channelId, effectType }
 *
 * Rate limited to one effect per 5 seconds (client-side; server also enforces).
 */
export function triggerEffect(
  runtime: CommuneRuntime,
  channelId: string,
  effectType: EffectType,
): void {
  const accountId = getDefaultAccountId(runtime);
  const ws = runtime.ws.get(accountId);
  if (!ws) {
    throw new Error(`No WebSocket connection for account ${accountId}`);
  }

  // Client-side cooldown check
  const now = Date.now();
  const lastTime = lastTriggerTime.get(accountId) ?? 0;
  if (now - lastTime < COOLDOWN_MS) {
    return; // Silently drop — within cooldown window
  }
  lastTriggerTime.set(accountId, now);

  ws.send(
    JSON.stringify({
      type: "effect:trigger",
      channelId,
      effectType,
    }),
  );
}
