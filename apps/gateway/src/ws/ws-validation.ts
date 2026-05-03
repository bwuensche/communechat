// WebSocket message validation schemas
// Runtime validation for all incoming WebSocket messages

import { z } from "@commune/utils";

// Maximum message content length (matches REST API)
const MAX_MESSAGE_LENGTH = 2000;
const MAX_EMOJI_LENGTH = 64;

// =============================================================================
// Base message schema - all messages have a type
// =============================================================================

// Message event schemas
export const messageSendSchema = z.object({
  type: z.literal("message:send"),
  channelId: z.uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  nonce: z.string().min(1).max(64),
});

export const messageEditSchema = z.object({
  type: z.literal("message:edit"),
  messageId: z.uuid(),
  content: z.string().min(1).max(MAX_MESSAGE_LENGTH),
});

export const messageDeleteSchema = z.object({
  type: z.literal("message:delete"),
  messageId: z.uuid(),
});

// Typing event schemas
export const typingSchema = z.object({
  type: z.enum(["typing:start", "typing:stop"]),
  channelId: z.uuid(),
});

// Voice event schemas
export const voiceJoinSchema = z.object({
  type: z.literal("voice:join"),
  channelId: z.uuid(),
});

export const voiceLeaveSchema = z.object({
  type: z.literal("voice:leave"),
  channelId: z.uuid(),
});

export const voiceMuteSchema = z.object({
  type: z.literal("voice:mute"),
  channelId: z.uuid(),
  muted: z.boolean(),
});

export const voiceDeafenSchema = z.object({
  type: z.literal("voice:deafen"),
  channelId: z.uuid(),
  deafened: z.boolean(),
});

export const voiceStateUpdateSchema = z.object({
  type: z.literal("voice:state_update"),
  channelId: z.uuid(),
  state: z.object({
    muted: z.boolean().optional(),
    deafened: z.boolean().optional(),
    speaking: z.boolean().optional(),
  }),
});

// Screen share event schemas
export const screenShareStartSchema = z.object({
  type: z.literal("voice:screen_start"),
  channelId: z.uuid(),
});

export const screenShareStopSchema = z.object({
  type: z.literal("voice:screen_stop"),
  channelId: z.uuid(),
});

// Presence event schemas
export const presenceUpdateSchema = z.object({
  type: z.literal("presence:update"),
  status: z.enum(["online", "idle", "dnd", "offline"]),
});

// Reaction event schemas
export const reactionAddSchema = z.object({
  type: z.literal("reaction:add"),
  messageId: z.uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

export const reactionRemoveSchema = z.object({
  type: z.literal("reaction:remove"),
  messageId: z.uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

// Pin event schemas (F016)
export const messagePinSchema = z.object({
  type: z.literal("message:pin"),
  messageId: z.uuid(),
});

export const messageUnpinSchema = z.object({
  type: z.literal("message:unpin"),
  messageId: z.uuid(),
});

// Thread event schemas
export const threadCreateSchema = z.object({
  type: z.literal("thread:create"),
  messageId: z.uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  name: z.string().max(100).optional(),
  nonce: z.string().min(1).max(64),
});

export const threadReplySchema = z.object({
  type: z.literal("thread:reply"),
  threadId: z.uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  nonce: z.string().min(1).max(64),
});

// DM event schemas
export const dmSendSchema = z.object({
  type: z.literal("dm:send"),
  conversationId: z.uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  nonce: z.string().min(1).max(64),
});

export const dmEditSchema = z.object({
  type: z.literal("dm:edit"),
  messageId: z.uuid(),
  content: z.string().min(1).max(MAX_MESSAGE_LENGTH),
});

export const dmDeleteSchema = z.object({
  type: z.literal("dm:delete"),
  messageId: z.uuid(),
});

export const dmTypingSchema = z.object({
  type: z.literal("dm:typing"),
  conversationId: z.uuid(),
});

export const dmReactionAddSchema = z.object({
  type: z.literal("dm:reaction:add"),
  messageId: z.uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

export const dmReactionRemoveSchema = z.object({
  type: z.literal("dm:reaction:remove"),
  messageId: z.uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

// Ping (heartbeat)
export const pingSchema = z.object({
  type: z.literal("ping"),
});

// Visual effects event schemas (F028)
export const effectTriggerSchema = z.object({
  type: z.literal("effect:trigger"),
  channelId: z.uuid(),
  effectType: z.enum([
    "fireworks",
    "hearts",
    "thumbsUp",
    "confetti",
    "spaghettiMonster",
    "sparkles",
    "whaleAndPetunias",
    "timeToPause",
    "sparta",
    "neversleeps",
  ]),
});

// Soundboard event schemas (F027 - broadcasting)
export const soundPlaySchema = z.object({
  type: z.literal("sound:play"),
  channelId: z.uuid(),
  soundId: z.uuid(),
});

// F063: Artifact edit lock heartbeat (client → server, ~every 20s)
// Carries only the artifactId; user identity comes from the authenticated WS
// connection. The server verifies holder identity via a Redis Lua CAS and
// silently drops non-holder heartbeats (spec I-003).
export const artifactHeartbeatSchema = z.object({
  type: z.literal("artifact:heartbeat"),
  artifactId: z.uuid(),
});

// F066: Whiteboard realtime — Yjs-backed concurrent collaboration.
// Whiteboards (`type === "whiteboard"`) bypass the F063 lock model and use
// these events to synchronize a shared Y.Doc. `update`, `state`, and `sv`
// fields are base64-encoded Yjs binary payloads. The server enforces a
// decoded-byte cap (MAX_WB_UPDATE_BYTES, 64 KB) on `update` to bound
// fan-out cost; encoded base64 is allowed up to ~88 KB.

const base64Field = (maxEncoded: number) =>
  z
    .string()
    .min(1)
    .max(maxEncoded)
    .regex(/^[A-Za-z0-9+/=]+$/, "must be base64");

// 64 KB decoded ⇒ ~88 KB base64; cap at 96 KB to leave headroom.
const wbUpdateBase64 = base64Field(96 * 1024);
const wbStateVectorBase64 = base64Field(8 * 1024);
const wbAwarenessBase64 = base64Field(8 * 1024);

export const artifactWbSubscribeSchema = z.object({
  type: z.literal("artifact:wb_subscribe"),
  artifactId: z.uuid(),
});

export const artifactWbUnsubscribeSchema = z.object({
  type: z.literal("artifact:wb_unsubscribe"),
  artifactId: z.uuid(),
});

export const artifactWbOpSchema = z.object({
  type: z.literal("artifact:wb_op"),
  artifactId: z.uuid(),
  update: wbUpdateBase64,
  originClientId: z.string().min(1).max(64),
});

export const artifactWbAwarenessSchema = z.object({
  type: z.literal("artifact:wb_awareness"),
  artifactId: z.uuid(),
  clientId: z.string().min(1).max(64),
  state: wbAwarenessBase64,
});

export const artifactWbSyncRequestSchema = z.object({
  type: z.literal("artifact:wb_sync_request"),
  artifactId: z.uuid(),
  sv: wbStateVectorBase64.optional(),
});

// Component interaction event schema (GenUI)
export const componentInteractionSchema = z.object({
  type: z.literal("component:interaction"),
  messageId: z.uuid(),
  channelId: z.uuid(),
  action: z.string().min(1).max(100),
  kind: z.enum(["button", "select", "modal-submit"]),
  values: z.array(z.string().max(500)).max(25).optional(),
  fields: z.record(z.string(), z.string().max(4000)).optional(),
});

// Union of all message types for validation
export const wsMessageSchema = z.discriminatedUnion("type", [
  messageSendSchema,
  messageEditSchema,
  messageDeleteSchema,
  typingSchema.extend({ type: z.literal("typing:start") }),
  typingSchema.extend({ type: z.literal("typing:stop") }),
  voiceJoinSchema,
  voiceLeaveSchema,
  voiceMuteSchema,
  voiceDeafenSchema,
  voiceStateUpdateSchema,
  screenShareStartSchema,
  screenShareStopSchema,
  presenceUpdateSchema,
  reactionAddSchema,
  reactionRemoveSchema,
  messagePinSchema,
  messageUnpinSchema,
  threadCreateSchema,
  threadReplySchema,
  dmSendSchema,
  dmEditSchema,
  dmDeleteSchema,
  dmTypingSchema,
  dmReactionAddSchema,
  dmReactionRemoveSchema,
  pingSchema,
  effectTriggerSchema,
  // Soundboard events (F027 - broadcasting)
  soundPlaySchema,
  // Component interaction events (GenUI)
  componentInteractionSchema,
  // F063: Artifact edit lock heartbeat
  artifactHeartbeatSchema,
  // F066: Whiteboard realtime
  artifactWbSubscribeSchema,
  artifactWbUnsubscribeSchema,
  artifactWbOpSchema,
  artifactWbAwarenessSchema,
  artifactWbSyncRequestSchema,
]);

// Type for validated message
export type ValidatedWSMessage = z.infer<typeof wsMessageSchema>;

// Validate a raw message and return the typed result or error
export function validateWSMessage(
  data: unknown,
): { ok: true; value: ValidatedWSMessage } | { ok: false; error: string } {
  const result = wsMessageSchema.safeParse(data);

  if (!result.success) {
    // Get first error message
    const firstError = result.error.issues[0];
    const path = firstError?.path.join(".") || "unknown";
    const message = firstError?.message || "Invalid message format";
    return {
      ok: false,
      error: `${path}: ${message}`,
    };
  }

  return { ok: true, value: result.data };
}
