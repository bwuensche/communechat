// F063: Artifact edit lock heartbeat (WebSocket inbound handler).
//
// Clients holding a soft edit lock send `artifact:heartbeat` messages every ~20s
// while the editor is open. This handler extends the Redis TTL on the lock via
// the Lua CAS exposed by `artifact-lock-redis.ts`.
//
// Design decisions (see `docs/features/f063-artifact-editor.md` + architecture
// review ARCH-003/004):
//
//   • Transport: multiplexed over the existing WS connection — no separate HTTP
//     path. The WS connection already carries the authenticated user, so the
//     heartbeat only needs `{ artifactId }` in the payload.
//
//   • Authorization: the Lua CAS in `extendArtifactLockTTL` atomically compares
//     the caller's `userId` with the lock's `editorId`. Non-holders silently
//     drop — no error frame. This prevents a WS flood if a buggy client sends
//     heartbeats for every visible artifact (spec security finding I-003).
//
//   • No response on success. The client is not waiting on a reply; it just
//     keeps sending heartbeats until it releases or navigates away. The success
//     path updates Redis TTL and returns `void`.
//
//   • No HTTP fan-out, no DB query, no pub/sub publish. Heartbeats are
//     hot-path — one Redis EVAL per heartbeat, nothing else.
//
// The Lead wires this into the WS dispatcher in `websocket-handler.ts` under a
// new `case "artifact:heartbeat":` branch (see final report for the exact snippet).

import { extendArtifactLockTTL } from "../../modules/agents/artifact-lock-redis";
import { wsLog } from "../../platform/logger";

export interface ArtifactHeartbeatPayload {
  artifactId: string;
}

/**
 * Handle an `artifact:heartbeat` inbound WS message.
 *
 * On match (caller is the current lock holder): refresh Redis TTL. Return void —
 * no response is sent to the client. The client refreshes its own in-memory
 * `expiresAt` optimistically and will discover loss via a subsequent save/lock
 * acquisition attempt.
 *
 * On mismatch (caller is not the holder, lock is not held, or any other path):
 * silently drop. No error frame. The client's own reconnect / re-acquire logic
 * handles recovery on save failure.
 *
 * Errors from the Redis layer are logged at `warn` and swallowed — a transient
 * Redis blip must not tear down the WS connection. If Redis is down, the
 * client will lose the lock on TTL expiry and surface `LOCK_LOST` on save.
 */
export async function handleArtifactHeartbeat(
  userId: string,
  payload: ArtifactHeartbeatPayload,
): Promise<void> {
  const artifactId = payload?.artifactId;
  if (!artifactId || typeof artifactId !== "string") {
    // Malformed payload — silently drop. Client schema validation should have
    // caught this upstream; if it didn't, we don't leak details back.
    return;
  }

  try {
    const outcome = await extendArtifactLockTTL(artifactId, userId);

    if (outcome.status === "extended") {
      // Happy path: TTL refreshed. No response — heartbeats are fire-and-forget.
      return;
    }

    // Silent drop for non-holders, absent locks, or other non-extend outcomes
    // (I-003). We log at debug level so operators can spot pathological
    // heartbeat floods but normal "lost the lock" traffic doesn't pollute logs.
    wsLog.debug("Artifact heartbeat ignored", {
      userId,
      artifactId,
      status: outcome.status,
    });
  } catch (error) {
    // Redis or Lua-script error — log and swallow. Never let a heartbeat error
    // reach the WS dispatcher's catch-all (which would close the connection).
    wsLog.warn("Artifact heartbeat failed", {
      error,
      userId,
      artifactId,
    });
  }
}
