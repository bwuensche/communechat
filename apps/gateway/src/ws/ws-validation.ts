// WebSocket message validation schemas
// Runtime validation for all incoming WebSocket messages

import { z } from "@commune/utils";

// Maximum message content length (matches REST API)
const MAX_MESSAGE_LENGTH = 2000;
const MAX_EMOJI_LENGTH = 64;
const MAX_STREAM_TITLE_LENGTH = 100;
const MAX_STREAM_CHAT_LENGTH = 500;

// =============================================================================
// Settlers Base Schemas (F030)
// =============================================================================

// Coordinate schemas
const hexCoordSchema = z.object({
  q: z.number().int(),
  r: z.number().int(),
});

const vertexDirectionSchema = z.enum(["N", "NE", "SE", "S", "SW", "NW"]);

const vertexCoordSchema = z.object({
  hex: hexCoordSchema,
  direction: vertexDirectionSchema,
});

const edgeDirectionSchema = z.enum(["NE", "E", "SE", "SW", "W", "NW"]);

const edgeCoordSchema = z.object({
  hex: hexCoordSchema,
  direction: edgeDirectionSchema,
});

// Resource schemas
const settlersResourceTypeSchema = z.enum([
  "water",
  "energy",
  "minerals",
  "oxygen",
  "carbon",
]);

const partialResourceHandSchema = z.object({
  water: z.number().int().nonnegative().optional(),
  energy: z.number().int().nonnegative().optional(),
  minerals: z.number().int().nonnegative().optional(),
  oxygen: z.number().int().nonnegative().optional(),
  carbon: z.number().int().nonnegative().optional(),
});

// Structure type schema
const settlersStructureTypeSchema = z.enum(["outpost", "dome", "tube"]);

// Game settings schema
const settlersGameSettingsSchema = z
  .object({
    victoryPoints: z.number().int().min(8).max(15).optional(),
    enableSpecialBuild: z.boolean().optional(),
    maxPlayers: z.number().int().min(3).max(6).optional(),
    turnTimeLimit: z.number().int().min(0).max(600).optional(),
  })
  .optional();

// =============================================================================
// Base message schema - all messages have a type
// =============================================================================

// Message event schemas
export const messageSendSchema = z.object({
  type: z.literal("message:send"),
  channelId: z.string().uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  nonce: z.string().min(1).max(64),
});

export const messageEditSchema = z.object({
  type: z.literal("message:edit"),
  messageId: z.string().uuid(),
  content: z.string().min(1).max(MAX_MESSAGE_LENGTH),
});

export const messageDeleteSchema = z.object({
  type: z.literal("message:delete"),
  messageId: z.string().uuid(),
});

// Typing event schemas
export const typingSchema = z.object({
  type: z.enum(["typing:start", "typing:stop"]),
  channelId: z.string().uuid(),
});

// Voice event schemas
export const voiceJoinSchema = z.object({
  type: z.literal("voice:join"),
  channelId: z.string().uuid(),
});

export const voiceLeaveSchema = z.object({
  type: z.literal("voice:leave"),
  channelId: z.string().uuid(),
});

export const voiceMuteSchema = z.object({
  type: z.literal("voice:mute"),
  channelId: z.string().uuid(),
  muted: z.boolean(),
});

export const voiceDeafenSchema = z.object({
  type: z.literal("voice:deafen"),
  channelId: z.string().uuid(),
  deafened: z.boolean(),
});

export const voiceStateUpdateSchema = z.object({
  type: z.literal("voice:state_update"),
  channelId: z.string().uuid(),
  state: z.object({
    muted: z.boolean().optional(),
    deafened: z.boolean().optional(),
    speaking: z.boolean().optional(),
  }),
});

// Screen share event schemas
export const screenShareStartSchema = z.object({
  type: z.literal("voice:screen_start"),
  channelId: z.string().uuid(),
});

export const screenShareStopSchema = z.object({
  type: z.literal("voice:screen_stop"),
  channelId: z.string().uuid(),
});

// Presence event schemas
export const presenceUpdateSchema = z.object({
  type: z.literal("presence:update"),
  status: z.enum(["online", "idle", "dnd", "offline"]),
});

// Reaction event schemas
export const reactionAddSchema = z.object({
  type: z.literal("reaction:add"),
  messageId: z.string().uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

export const reactionRemoveSchema = z.object({
  type: z.literal("reaction:remove"),
  messageId: z.string().uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

// Pin event schemas (F016)
export const messagePinSchema = z.object({
  type: z.literal("message:pin"),
  messageId: z.string().uuid(),
});

export const messageUnpinSchema = z.object({
  type: z.literal("message:unpin"),
  messageId: z.string().uuid(),
});

// Thread event schemas
export const threadCreateSchema = z.object({
  type: z.literal("thread:create"),
  messageId: z.string().uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  name: z.string().max(100).optional(),
  nonce: z.string().min(1).max(64),
});

export const threadReplySchema = z.object({
  type: z.literal("thread:reply"),
  threadId: z.string().uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  nonce: z.string().min(1).max(64),
});

// DM event schemas
export const dmSendSchema = z.object({
  type: z.literal("dm:send"),
  conversationId: z.string().uuid(),
  content: z.string().max(MAX_MESSAGE_LENGTH),
  nonce: z.string().min(1).max(64),
});

export const dmEditSchema = z.object({
  type: z.literal("dm:edit"),
  messageId: z.string().uuid(),
  content: z.string().min(1).max(MAX_MESSAGE_LENGTH),
});

export const dmDeleteSchema = z.object({
  type: z.literal("dm:delete"),
  messageId: z.string().uuid(),
});

export const dmTypingSchema = z.object({
  type: z.literal("dm:typing"),
  conversationId: z.string().uuid(),
});

export const dmReactionAddSchema = z.object({
  type: z.literal("dm:reaction:add"),
  messageId: z.string().uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

export const dmReactionRemoveSchema = z.object({
  type: z.literal("dm:reaction:remove"),
  messageId: z.string().uuid(),
  emoji: z.string().min(1).max(MAX_EMOJI_LENGTH),
});

// Stream event schemas (F014)
export const streamStartSchema = z.object({
  type: z.literal("stream:start"),
  channelId: z.string().uuid(),
  title: z.string().max(MAX_STREAM_TITLE_LENGTH).optional(),
  quality: z
    .enum(["720p30", "1080p30", "1080p60", "1440p30", "1440p60"])
    .optional(),
});

export const streamEndSchema = z.object({
  type: z.literal("stream:end"),
  channelId: z.string().uuid(),
});

export const streamJoinSchema = z.object({
  type: z.literal("stream:join"),
  channelId: z.string().uuid(),
});

export const streamLeaveSchema = z.object({
  type: z.literal("stream:leave"),
  channelId: z.string().uuid(),
});

export const streamChatWsSchema = z.object({
  type: z.literal("stream:chat"),
  channelId: z.string().uuid(),
  content: z.string().min(1).max(MAX_STREAM_CHAT_LENGTH),
});

// Ping (heartbeat)
export const pingSchema = z.object({
  type: z.literal("ping"),
});

// Visual effects event schemas (F028)
export const effectTriggerSchema = z.object({
  type: z.literal("effect:trigger"),
  channelId: z.string().uuid(),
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
  channelId: z.string().uuid(),
  soundId: z.string().uuid(),
});

// Game event schemas (F029 - Bomberman)
export const gameCreateSchema = z.object({
  type: z.literal("game:create"),
  channelId: z.string().uuid(),
  mapId: z.string().uuid().optional(),
  settings: z
    .object({
      initialBombs: z.number().min(1).max(3).optional(),
      initialRange: z.number().min(1).max(4).optional(),
      timeLimit: z.number().min(0).max(600).optional(),
      suddenDeath: z.boolean().optional(),
      maxPlayers: z.number().min(2).max(8).optional(),
    })
    .optional(),
});

export const gameJoinSchema = z.object({
  type: z.literal("game:join"),
  gameId: z.string().uuid(),
});

export const gameLeaveSchema = z.object({
  type: z.literal("game:leave"),
  gameId: z.string().uuid(),
});

export const gameReadySchema = z.object({
  type: z.literal("game:ready"),
  gameId: z.string().uuid(),
  ready: z.boolean(),
});

export const gameChangeMapSchema = z.object({
  type: z.literal("game:change_map"),
  gameId: z.string().uuid(),
  mapId: z.string().uuid(),
});

export const gameStartSchema = z.object({
  type: z.literal("game:start"),
  gameId: z.string().uuid(),
});

export const gameMoveSchema = z.object({
  type: z.literal("game:move"),
  gameId: z.string().uuid(),
  direction: z.enum(["up", "down", "left", "right"]),
  sequence: z.number().int().nonnegative(),
});

export const gameStopMoveSchema = z.object({
  type: z.literal("game:stop_move"),
  gameId: z.string().uuid(),
  direction: z.enum(["up", "down", "left", "right"]),
  sequence: z.number().int().nonnegative(),
});

export const gameBombSchema = z.object({
  type: z.literal("game:bomb"),
  gameId: z.string().uuid(),
  sequence: z.number().int().nonnegative(),
});

// Plugin lobby events (generic lobby system)
export const pluginListLobbiesSchema = z.object({
  type: z.literal("plugin:list_lobbies"),
  pluginType: z.enum(["bomberman", "settlers"]),
  channelId: z.string().uuid(),
});

// Settlers events (F030 - Settlers of Mars)
export const settlersCreateSchema = z.object({
  type: z.literal("settlers:create"),
  channelId: z.string().uuid(),
  mapId: z.string().uuid().optional(),
  settings: settlersGameSettingsSchema,
});

export const settlersJoinSchema = z.object({
  type: z.literal("settlers:join"),
  gameId: z.string().uuid(),
});

export const settlersLeaveSchema = z.object({
  type: z.literal("settlers:leave"),
  gameId: z.string().uuid(),
});

export const settlersReadySchema = z.object({
  type: z.literal("settlers:ready"),
  gameId: z.string().uuid(),
  ready: z.boolean(),
});

export const settlersStartSchema = z.object({
  type: z.literal("settlers:start"),
  gameId: z.string().uuid(),
});

export const settlersRollDiceSchema = z.object({
  type: z.literal("settlers:roll_dice"),
  gameId: z.string().uuid(),
});

export const settlersBuildSchema = z.object({
  type: z.literal("settlers:build"),
  gameId: z.string().uuid(),
  structureType: settlersStructureTypeSchema,
  location: z.union([vertexCoordSchema, edgeCoordSchema]),
});

export const settlersMoveDustStormSchema = z.object({
  type: z.literal("settlers:move_dust_storm"),
  gameId: z.string().uuid(),
  targetHex: hexCoordSchema,
  stealFromPlayerId: z.string().uuid().optional(),
});

export const settlersDiscardSchema = z.object({
  type: z.literal("settlers:discard"),
  gameId: z.string().uuid(),
  resources: partialResourceHandSchema,
});

export const settlersTradeProposeSchema = z.object({
  type: z.literal("settlers:trade_propose"),
  gameId: z.string().uuid(),
  offering: partialResourceHandSchema,
  requesting: partialResourceHandSchema,
});

export const settlersTradeRespondSchema = z.object({
  type: z.literal("settlers:trade_respond"),
  gameId: z.string().uuid(),
  tradeId: z.string(),
  accept: z.boolean(),
});

export const settlersTradeCompleteSchema = z.object({
  type: z.literal("settlers:trade_complete"),
  gameId: z.string().uuid(),
  tradeId: z.string(),
  acceptingPlayerId: z.string(),
});

export const settlersTradeCancelSchema = z.object({
  type: z.literal("settlers:trade_cancel"),
  gameId: z.string().uuid(),
  tradeId: z.string(),
});

export const settlersBankTradeSchema = z.object({
  type: z.literal("settlers:bank_trade"),
  gameId: z.string().uuid(),
  giving: partialResourceHandSchema,
  receiving: partialResourceHandSchema,
});

export const settlersBuyTechCardSchema = z.object({
  type: z.literal("settlers:buy_tech_card"),
  gameId: z.string().uuid(),
});

export const settlersPlayTechCardSchema = z.object({
  type: z.literal("settlers:play_tech_card"),
  gameId: z.string().uuid(),
  cardId: z.string().uuid(),
  cardType: z.string(),
  data: z
    .object({
      targetResource: settlersResourceTypeSchema.optional(),
      resources: z
        .tuple([settlersResourceTypeSchema, settlersResourceTypeSchema])
        .optional(),
    })
    .optional(),
});

export const settlersEndTurnSchema = z.object({
  type: z.literal("settlers:end_turn"),
  gameId: z.string().uuid(),
});

// Component interaction event schema (GenUI)
export const componentInteractionSchema = z.object({
  type: z.literal("component:interaction"),
  messageId: z.string().uuid(),
  channelId: z.string().uuid(),
  action: z.string().min(1).max(100),
  kind: z.enum(["button", "select", "modal-submit"]),
  values: z.array(z.string().max(500)).max(25).optional(),
  fields: z.record(z.string().max(4000)).optional(),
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
  streamStartSchema,
  streamEndSchema,
  streamJoinSchema,
  streamLeaveSchema,
  streamChatWsSchema,
  pingSchema,
  effectTriggerSchema,
  // Soundboard events (F027 - broadcasting)
  soundPlaySchema,
  // Game events (F029 - Bomberman)
  gameCreateSchema,
  gameJoinSchema,
  gameLeaveSchema,
  gameReadySchema,
  gameChangeMapSchema,
  gameStartSchema,
  gameMoveSchema,
  gameStopMoveSchema,
  gameBombSchema,
  // Plugin lobby events (generic lobby system)
  pluginListLobbiesSchema,
  // Settlers events (F030 - Settlers of Mars)
  settlersCreateSchema,
  settlersJoinSchema,
  settlersLeaveSchema,
  settlersReadySchema,
  settlersStartSchema,
  settlersRollDiceSchema,
  settlersBuildSchema,
  settlersMoveDustStormSchema,
  settlersDiscardSchema,
  settlersTradeProposeSchema,
  settlersTradeRespondSchema,
  settlersTradeCompleteSchema,
  settlersTradeCancelSchema,
  settlersBankTradeSchema,
  settlersBuyTechCardSchema,
  settlersPlayTechCardSchema,
  settlersEndTurnSchema,
  // Component interaction events (GenUI)
  componentInteractionSchema,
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
    const firstError = result.error.errors[0];
    const path = firstError?.path.join(".") || "unknown";
    const message = firstError?.message || "Invalid message format";
    return {
      ok: false,
      error: `${path}: ${message}`,
    };
  }

  return { ok: true, value: result.data };
}
