// WebSocket Settlers event handlers
// Handles settlers:* events and routes them to the Settlers Service

import { db, channels, members } from '@commune/db';
import { eq, and } from 'drizzle-orm';
import type {
  SettlersGameSettings,
  SettlersGameLobby,
  SettlersLobbyPlayer,
  SettlersGameState,
  SettlersStructureType,
  SettlersResourceHand,
  SettlersResourceType,
  VertexCoord,
  EdgeCoord,
  HexCoord,
} from '@commune/types';

// Settlers Service URL
const SETTLERS_SERVICE_URL = process.env.SETTLERS_SERVICE_URL || 'http://localhost:3006';

// =============================================================================
// Client -> Server Event Types (Payloads)
// =============================================================================

export interface SettlersCreatePayload {
  type: 'settlers:create';
  channelId: string;
  mapId?: string;
  settings?: Partial<SettlersGameSettings>;
}

export interface SettlersJoinPayload {
  type: 'settlers:join';
  gameId: string;
}

export interface SettlersLeavePayload {
  type: 'settlers:leave';
  gameId: string;
}

export interface SettlersReadyPayload {
  type: 'settlers:ready';
  gameId: string;
  ready: boolean;
}

export interface SettlersStartPayload {
  type: 'settlers:start';
  gameId: string;
}

export interface SettlersRollDicePayload {
  type: 'settlers:roll_dice';
  gameId: string;
}

export interface SettlersBuildPayload {
  type: 'settlers:build';
  gameId: string;
  structureType: SettlersStructureType;
  location: VertexCoord | EdgeCoord;
}

export interface SettlersMoveDustStormPayload {
  type: 'settlers:move_dust_storm';
  gameId: string;
  targetHex: HexCoord;
  stealFromPlayerId?: string;
}

export interface SettlersDiscardPayload {
  type: 'settlers:discard';
  gameId: string;
  resources: Partial<SettlersResourceHand>;
}

export interface SettlersTradeProposePayload {
  type: 'settlers:trade_propose';
  gameId: string;
  offering: Partial<SettlersResourceHand>;
  requesting: Partial<SettlersResourceHand>;
}

export interface SettlersTradeRespondPayload {
  type: 'settlers:trade_respond';
  gameId: string;
  tradeId: string;
  accept: boolean;
}

export interface SettlersTradeCompletePayload {
  type: 'settlers:trade_complete';
  gameId: string;
  tradeId: string;
  acceptingPlayerId: string;
}

export interface SettlersTradeCancelPayload {
  type: 'settlers:trade_cancel';
  gameId: string;
  tradeId: string;
}

export interface SettlersBankTradePayload {
  type: 'settlers:bank_trade';
  gameId: string;
  giving: Partial<SettlersResourceHand>;
  receiving: Partial<SettlersResourceHand>;
}

export interface SettlersBuyTechCardPayload {
  type: 'settlers:buy_tech_card';
  gameId: string;
}

export interface SettlersPlayTechCardPayload {
  type: 'settlers:play_tech_card';
  gameId: string;
  cardId: string;
  cardType: string;
  data?: {
    targetResource?: SettlersResourceType;
    resources?: [SettlersResourceType, SettlersResourceType];
  };
}

export interface SettlersEndTurnPayload {
  type: 'settlers:end_turn';
  gameId: string;
}

// =============================================================================
// Server -> Client Event Types (Responses)
// =============================================================================

export interface SettlersCreatedResponse {
  type: 'settlers:created';
  game: SettlersGameLobby;
}

export interface SettlersJoinedResponse {
  type: 'settlers:joined';
  player: SettlersLobbyPlayer;
  game: SettlersGameLobby;
}

export interface SettlersErrorResponse {
  type: 'settlers:error';
  code: string;
  message: string;
  originalType?: string;
}

export type SettlersWSResponse =
  | SettlersCreatedResponse
  | SettlersJoinedResponse
  | SettlersErrorResponse
  | { type: 'settlers:left' }
  | { type: 'settlers:ready_set'; ready: boolean }
  | { type: 'settlers:starting'; state: SettlersGameState }
  | { type: 'settlers:dice_rolled' }
  | { type: 'settlers:built' }
  | { type: 'settlers:dust_storm_moved' }
  | { type: 'settlers:discarded' }
  | { type: 'settlers:trade_proposed' }
  | { type: 'settlers:trade_responded' }
  | { type: 'settlers:trade_completed' }
  | { type: 'settlers:trade_cancelled' }
  | { type: 'settlers:bank_traded' }
  | { type: 'settlers:tech_card_bought' }
  | { type: 'settlers:tech_card_played' }
  | { type: 'settlers:turn_ended' };

// =============================================================================
// Internal HTTP client to Settlers Service
// =============================================================================

async function callSettlersService<T>(
  endpoint: string,
  method: 'GET' | 'POST' = 'POST',
  body?: unknown
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(`${SETTLERS_SERVICE_URL}${endpoint}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    // Check if response is JSON
    const contentType = response.headers.get('content-type');
    if (!contentType || !contentType.includes('application/json')) {
      console.error(`Settlers service returned non-JSON response for ${endpoint}`);
      return { ok: false, error: 'Settlers service unavailable' };
    }

    const data = (await response.json()) as { ok: boolean; error?: string };

    if (!data.ok) {
      return { ok: false, error: data.error || 'Unknown error' };
    }

    return { ok: true, data: data as T };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (!errorMessage.includes('ECONNREFUSED') && !errorMessage.includes('fetch failed')) {
      console.error(`Error calling settlers service ${endpoint}:`, error);
    }
    return { ok: false, error: 'Failed to connect to settlers service' };
  }
}

// =============================================================================
// Helper Functions
// =============================================================================

async function getUserInfo(userId: string): Promise<{
  username: string;
  avatarUrl: string | null;
} | null> {
  const user = await db.query.users.findFirst({
    where: (users, { eq }) => eq(users.id, userId),
  });

  if (!user) {
    return null;
  }

  return {
    username: user.username,
    avatarUrl: user.avatarUrl,
  };
}

async function getChannelServer(
  channelId: string
): Promise<{ serverId: string } | null> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return null;
  }

  return { serverId: channel.serverId };
}

async function isUserInServer(userId: string, serverId: string): Promise<boolean> {
  const member = await db.query.members.findFirst({
    where: and(eq(members.userId, userId), eq(members.serverId, serverId)),
  });

  return !!member;
}

// =============================================================================
// Event Handlers
// =============================================================================

/**
 * Handle settlers:create - Create a new Settlers game lobby
 */
export async function handleSettlersCreate(
  userId: string,
  payload: SettlersCreatePayload
): Promise<SettlersWSResponse> {
  const { channelId, mapId, settings } = payload;

  // Get channel's server
  const channelInfo = await getChannelServer(channelId);
  if (!channelInfo) {
    return {
      type: 'settlers:error',
      code: 'CHANNEL_NOT_FOUND',
      message: 'Channel not found',
      originalType: 'settlers:create',
    };
  }

  // Check user is in server
  if (!(await isUserInServer(userId, channelInfo.serverId))) {
    return {
      type: 'settlers:error',
      code: 'NOT_IN_SERVER',
      message: 'You are not a member of this server',
      originalType: 'settlers:create',
    };
  }

  // Get user info
  const userInfo = await getUserInfo(userId);
  if (!userInfo) {
    return {
      type: 'settlers:error',
      code: 'USER_NOT_FOUND',
      message: 'User not found',
      originalType: 'settlers:create',
    };
  }

  // Call settlers service
  const result = await callSettlersService<{ game: SettlersGameLobby }>('/internal/create', 'POST', {
    channelId,
    serverId: channelInfo.serverId,
    hostId: userId,
    hostUsername: userInfo.username,
    hostAvatarUrl: userInfo.avatarUrl,
    mapId,
    settings,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'CREATE_FAILED',
      message: result.error,
      originalType: 'settlers:create',
    };
  }

  return {
    type: 'settlers:created',
    game: result.data.game,
  };
}

/**
 * Handle settlers:join - Join an existing Settlers game lobby
 */
export async function handleSettlersJoin(
  userId: string,
  payload: SettlersJoinPayload
): Promise<SettlersWSResponse> {
  const { gameId } = payload;

  // Get user info
  const userInfo = await getUserInfo(userId);
  if (!userInfo) {
    return {
      type: 'settlers:error',
      code: 'USER_NOT_FOUND',
      message: 'User not found',
      originalType: 'settlers:join',
    };
  }

  // Call settlers service
  const result = await callSettlersService<{ player: SettlersLobbyPlayer }>('/internal/join', 'POST', {
    gameId,
    playerId: userId,
    username: userInfo.username,
    avatarUrl: userInfo.avatarUrl,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'JOIN_FAILED',
      message: result.error,
      originalType: 'settlers:join',
    };
  }

  // Get updated game state
  const gameResult = await callSettlersService<{ lobby: SettlersGameLobby }>(`/internal/game/${gameId}`, 'GET');

  return {
    type: 'settlers:joined',
    player: result.data.player,
    game: gameResult.ok ? gameResult.data.lobby : ({} as SettlersGameLobby),
  };
}

/**
 * Handle settlers:leave - Leave a Settlers game
 */
export async function handleSettlersLeave(
  userId: string,
  payload: SettlersLeavePayload
): Promise<SettlersWSResponse> {
  const { gameId } = payload;

  const result = await callSettlersService('/internal/leave', 'POST', {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'LEAVE_FAILED',
      message: result.error,
      originalType: 'settlers:leave',
    };
  }

  return { type: 'settlers:left' };
}

/**
 * Handle settlers:ready - Set ready status
 */
export async function handleSettlersReady(
  userId: string,
  payload: SettlersReadyPayload
): Promise<SettlersWSResponse> {
  const { gameId, ready } = payload;

  const result = await callSettlersService('/internal/ready', 'POST', {
    gameId,
    playerId: userId,
    ready,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'READY_FAILED',
      message: result.error,
      originalType: 'settlers:ready',
    };
  }

  return { type: 'settlers:ready_set', ready };
}

/**
 * Handle settlers:start - Start the game (host only)
 */
export async function handleSettlersStart(
  userId: string,
  payload: SettlersStartPayload
): Promise<SettlersWSResponse> {
  const { gameId } = payload;

  const result = await callSettlersService<{ state: SettlersGameState }>('/internal/start', 'POST', {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'START_FAILED',
      message: result.error,
      originalType: 'settlers:start',
    };
  }

  return { type: 'settlers:starting', state: result.data.state };
}

/**
 * Handle settlers:roll_dice - Roll dice
 */
export async function handleSettlersRollDice(
  userId: string,
  payload: SettlersRollDicePayload
): Promise<SettlersWSResponse> {
  const { gameId } = payload;

  const result = await callSettlersService('/internal/roll-dice', 'POST', {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'ROLL_FAILED',
      message: result.error,
      originalType: 'settlers:roll_dice',
    };
  }

  return { type: 'settlers:dice_rolled' };
}

/**
 * Handle settlers:build - Build a structure
 */
export async function handleSettlersBuild(
  userId: string,
  payload: SettlersBuildPayload
): Promise<SettlersWSResponse> {
  const { gameId, structureType, location } = payload;

  const result = await callSettlersService('/internal/build', 'POST', {
    gameId,
    playerId: userId,
    structureType,
    location,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'BUILD_FAILED',
      message: result.error,
      originalType: 'settlers:build',
    };
  }

  return { type: 'settlers:built' };
}

/**
 * Handle settlers:move_dust_storm - Move the dust storm
 */
export async function handleSettlersMoveDustStorm(
  userId: string,
  payload: SettlersMoveDustStormPayload
): Promise<SettlersWSResponse> {
  const { gameId, targetHex, stealFromPlayerId } = payload;

  const result = await callSettlersService('/internal/move-dust-storm', 'POST', {
    gameId,
    playerId: userId,
    targetHex,
    stealFromPlayerId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'MOVE_DUST_STORM_FAILED',
      message: result.error,
      originalType: 'settlers:move_dust_storm',
    };
  }

  return { type: 'settlers:dust_storm_moved' };
}

/**
 * Handle settlers:discard - Discard resources
 */
export async function handleSettlersDiscard(
  userId: string,
  payload: SettlersDiscardPayload
): Promise<SettlersWSResponse> {
  const { gameId, resources } = payload;

  const result = await callSettlersService('/internal/discard', 'POST', {
    gameId,
    playerId: userId,
    resources,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'DISCARD_FAILED',
      message: result.error,
      originalType: 'settlers:discard',
    };
  }

  return { type: 'settlers:discarded' };
}

/**
 * Handle settlers:trade_propose - Propose a trade
 */
export async function handleSettlersTradePropose(
  userId: string,
  payload: SettlersTradeProposePayload
): Promise<SettlersWSResponse> {
  const { gameId, offering, requesting } = payload;

  const result = await callSettlersService('/internal/trade/propose', 'POST', {
    gameId,
    playerId: userId,
    offering,
    requesting,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'TRADE_PROPOSE_FAILED',
      message: result.error,
      originalType: 'settlers:trade_propose',
    };
  }

  return { type: 'settlers:trade_proposed' };
}

/**
 * Handle settlers:trade_respond - Respond to a trade
 */
export async function handleSettlersTradeRespond(
  userId: string,
  payload: SettlersTradeRespondPayload
): Promise<SettlersWSResponse> {
  const { gameId, tradeId, accept } = payload;

  const result = await callSettlersService('/internal/trade/respond', 'POST', {
    gameId,
    playerId: userId,
    tradeId,
    accept,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'TRADE_RESPOND_FAILED',
      message: result.error,
      originalType: 'settlers:trade_respond',
    };
  }

  return { type: 'settlers:trade_responded' };
}

/**
 * Handle settlers:trade_complete - Complete a trade
 */
export async function handleSettlersTradeComplete(
  userId: string,
  payload: SettlersTradeCompletePayload
): Promise<SettlersWSResponse> {
  const { gameId, tradeId, acceptingPlayerId } = payload;

  const result = await callSettlersService('/internal/trade/complete', 'POST', {
    gameId,
    playerId: userId,
    tradeId,
    acceptingPlayerId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'TRADE_COMPLETE_FAILED',
      message: result.error,
      originalType: 'settlers:trade_complete',
    };
  }

  return { type: 'settlers:trade_completed' };
}

/**
 * Handle settlers:trade_cancel - Cancel a trade
 */
export async function handleSettlersTradeCancel(
  userId: string,
  payload: SettlersTradeCancelPayload
): Promise<SettlersWSResponse> {
  const { gameId, tradeId } = payload;

  const result = await callSettlersService('/internal/trade/cancel', 'POST', {
    gameId,
    playerId: userId,
    tradeId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'TRADE_CANCEL_FAILED',
      message: result.error,
      originalType: 'settlers:trade_cancel',
    };
  }

  return { type: 'settlers:trade_cancelled' };
}

/**
 * Handle settlers:bank_trade - Trade with bank
 */
export async function handleSettlersBankTrade(
  userId: string,
  payload: SettlersBankTradePayload
): Promise<SettlersWSResponse> {
  const { gameId, giving, receiving } = payload;

  const result = await callSettlersService('/internal/bank-trade', 'POST', {
    gameId,
    playerId: userId,
    giving,
    receiving,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'BANK_TRADE_FAILED',
      message: result.error,
      originalType: 'settlers:bank_trade',
    };
  }

  return { type: 'settlers:bank_traded' };
}

/**
 * Handle settlers:buy_tech_card - Buy a tech card
 */
export async function handleSettlersBuyTechCard(
  userId: string,
  payload: SettlersBuyTechCardPayload
): Promise<SettlersWSResponse> {
  const { gameId } = payload;

  const result = await callSettlersService('/internal/buy-tech-card', 'POST', {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'BUY_TECH_CARD_FAILED',
      message: result.error,
      originalType: 'settlers:buy_tech_card',
    };
  }

  return { type: 'settlers:tech_card_bought' };
}

/**
 * Handle settlers:play_tech_card - Play a tech card
 */
export async function handleSettlersPlayTechCard(
  userId: string,
  payload: SettlersPlayTechCardPayload
): Promise<SettlersWSResponse> {
  const { gameId, cardId, cardType, data } = payload;

  const result = await callSettlersService('/internal/play-tech-card', 'POST', {
    gameId,
    playerId: userId,
    cardId,
    cardType,
    data,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'PLAY_TECH_CARD_FAILED',
      message: result.error,
      originalType: 'settlers:play_tech_card',
    };
  }

  return { type: 'settlers:tech_card_played' };
}

/**
 * Handle settlers:end_turn - End the current turn
 */
export async function handleSettlersEndTurn(
  userId: string,
  payload: SettlersEndTurnPayload
): Promise<SettlersWSResponse> {
  const { gameId } = payload;

  const result = await callSettlersService('/internal/end-turn', 'POST', {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: 'settlers:error',
      code: 'END_TURN_FAILED',
      message: result.error,
      originalType: 'settlers:end_turn',
    };
  }

  return { type: 'settlers:turn_ended' };
}

/**
 * Handle player disconnect - leave any active Settlers game
 */
export async function handleSettlersDisconnect(userId: string): Promise<void> {
  try {
    // Check if player is in a game
    const result = await callSettlersService<{ game: { id: string } | null }>(
      `/internal/player/${userId}/game`,
      'GET'
    );

    if (result.ok && result.data.game) {
      await callSettlersService('/internal/leave', 'POST', {
        gameId: result.data.game.id,
        playerId: userId,
      });
    }
  } catch (error) {
    console.error('Error handling settlers disconnect:', error);
  }
}
