// Redis pub/sub publishing utilities for Settlers Service
// Settlers Service publishes events; Gateway subscribes and broadcasts

import { getRedis } from '@commune/utils/redis';
import type {
  SettlersGameLobby,
  SettlersLobbyPlayer,
  SettlersGameState,
  SettlersResourceHand,
  SettlersResourceType,
  SettlersStructureType,
  SettlersGamePhase,
  TerraformTrackType,
  Outpost,
  Dome,
  Tube,
  TechCard,
  TradeOffer,
  HexCoord,
  SettlersGameEndStats,
} from '@commune/types';

// =============================================================================
// Event Types
// =============================================================================

export interface SettlersCreatedEvent {
  type: 'settlers:created';
  game: SettlersGameLobby;
}

export interface SettlersPlayerJoinedEvent {
  type: 'settlers:player_joined';
  gameId: string;
  player: SettlersLobbyPlayer;
}

export interface SettlersPlayerLeftEvent {
  type: 'settlers:player_left';
  gameId: string;
  playerId: string;
}

export interface SettlersPlayerReadyEvent {
  type: 'settlers:player_ready';
  gameId: string;
  playerId: string;
  ready: boolean;
}

export interface SettlersStartedEvent {
  type: 'settlers:started';
  gameId: string;
  state: SettlersGameState;
}

export interface SettlersStateUpdateEvent {
  type: 'settlers:state';
  gameId: string;
  state: SettlersGameState;
}

export interface SettlersDiceRolledEvent {
  type: 'settlers:dice_rolled';
  gameId: string;
  dice: [number, number];
  total: number;
  resourcesDistributed: Record<string, Partial<SettlersResourceHand>>;
}

export interface SettlersStructureBuiltEvent {
  type: 'settlers:structure_built';
  gameId: string;
  playerId: string;
  structureType: SettlersStructureType;
  structure: Outpost | Dome | Tube;
}

export interface SettlersDustStormMovedEvent {
  type: 'settlers:dust_storm_moved';
  gameId: string;
  newHex: HexCoord;
  stolenFrom: string | null;
  stolenResource: SettlersResourceType | null;
}

export interface SettlersTechCardBoughtEvent {
  type: 'settlers:tech_card_bought';
  gameId: string;
  playerId: string;
}

export interface SettlersTechCardPlayedEvent {
  type: 'settlers:tech_card_played';
  gameId: string;
  playerId: string;
  card: TechCard;
  effect: unknown;
}

export interface SettlersTradeProposedEvent {
  type: 'settlers:trade_proposed';
  gameId: string;
  trade: TradeOffer;
}

export interface SettlersTradeRespondedEvent {
  type: 'settlers:trade_responded';
  gameId: string;
  tradeId: string;
  playerId: string;
  response: 'accepted' | 'rejected';
}

export interface SettlersTradeCompletedEvent {
  type: 'settlers:trade_completed';
  gameId: string;
  tradeId: string;
  fromPlayerId: string;
  toPlayerId: string;
}

export interface SettlersTradeCancelledEvent {
  type: 'settlers:trade_cancelled';
  gameId: string;
  tradeId: string;
}

export interface SettlersTurnEndedEvent {
  type: 'settlers:turn_ended';
  gameId: string;
  previousPlayerId: string;
  nextPlayerId: string;
  turn: number;
}

export interface SettlersPhaseChangedEvent {
  type: 'settlers:phase_changed';
  gameId: string;
  phase: SettlersGamePhase;
}

export interface SettlersTerraformProgressEvent {
  type: 'settlers:terraform_progress';
  gameId: string;
  track: TerraformTrackType;
  playerId: string;
  newValue: number;
}

export interface SettlersVictoryEvent {
  type: 'settlers:victory';
  gameId: string;
  winnerId: string;
  finalScores: Record<string, { visible: number; hidden: number; total: number }>;
}

export interface SettlersEndedEvent {
  type: 'settlers:ended';
  gameId: string;
  winnerId: string | null;
  stats: SettlersGameEndStats;
}

export type SettlersEvent =
  | SettlersCreatedEvent
  | SettlersPlayerJoinedEvent
  | SettlersPlayerLeftEvent
  | SettlersPlayerReadyEvent
  | SettlersStartedEvent
  | SettlersStateUpdateEvent
  | SettlersDiceRolledEvent
  | SettlersStructureBuiltEvent
  | SettlersDustStormMovedEvent
  | SettlersTechCardBoughtEvent
  | SettlersTechCardPlayedEvent
  | SettlersTradeProposedEvent
  | SettlersTradeRespondedEvent
  | SettlersTradeCompletedEvent
  | SettlersTradeCancelledEvent
  | SettlersTurnEndedEvent
  | SettlersPhaseChangedEvent
  | SettlersTerraformProgressEvent
  | SettlersVictoryEvent
  | SettlersEndedEvent;

// =============================================================================
// Publishing Functions
// =============================================================================

/**
 * Get the Redis channel for settlers events in a server
 */
function getSettlersChannel(serverId: string): string {
  return `settlers:${serverId}:events`;
}

/**
 * Publish a settlers event to Redis
 */
async function publishSettlersEvent(serverId: string, event: SettlersEvent): Promise<void> {
  const redis = getRedis();
  const channel = getSettlersChannel(serverId);
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish settlers:created event
 */
export async function publishGameCreated(serverId: string, game: SettlersGameLobby): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:created',
    game,
  });
}

/**
 * Publish settlers:player_joined event
 */
export async function publishPlayerJoined(
  serverId: string,
  gameId: string,
  player: SettlersLobbyPlayer
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:player_joined',
    gameId,
    player,
  });
}

/**
 * Publish settlers:player_left event
 */
export async function publishPlayerLeft(
  serverId: string,
  gameId: string,
  playerId: string
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:player_left',
    gameId,
    playerId,
  });
}

/**
 * Publish settlers:player_ready event
 */
export async function publishPlayerReady(
  serverId: string,
  gameId: string,
  playerId: string,
  ready: boolean
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:player_ready',
    gameId,
    playerId,
    ready,
  });
}

/**
 * Publish settlers:started event
 */
export async function publishGameStarted(
  serverId: string,
  gameId: string,
  state: SettlersGameState
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:started',
    gameId,
    state,
  });
}

/**
 * Publish settlers:state update event
 */
export async function publishGameState(
  serverId: string,
  gameId: string,
  state: SettlersGameState
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:state',
    gameId,
    state,
  });
}

/**
 * Publish settlers:dice_rolled event
 */
export async function publishDiceRolled(
  serverId: string,
  gameId: string,
  dice: [number, number],
  total: number,
  resourcesDistributed: Record<string, Partial<SettlersResourceHand>>
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:dice_rolled',
    gameId,
    dice,
    total,
    resourcesDistributed,
  });
}

/**
 * Publish settlers:structure_built event
 */
export async function publishStructureBuilt(
  serverId: string,
  gameId: string,
  playerId: string,
  structureType: SettlersStructureType,
  structure: Outpost | Dome | Tube
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:structure_built',
    gameId,
    playerId,
    structureType,
    structure,
  });
}

/**
 * Publish settlers:dust_storm_moved event
 */
export async function publishDustStormMoved(
  serverId: string,
  gameId: string,
  newHex: HexCoord,
  stolenFrom: string | null,
  stolenResource: SettlersResourceType | null
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:dust_storm_moved',
    gameId,
    newHex,
    stolenFrom,
    stolenResource,
  });
}

/**
 * Publish settlers:tech_card_bought event
 */
export async function publishTechCardBought(
  serverId: string,
  gameId: string,
  playerId: string
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:tech_card_bought',
    gameId,
    playerId,
  });
}

/**
 * Publish settlers:tech_card_played event
 */
export async function publishTechCardPlayed(
  serverId: string,
  gameId: string,
  playerId: string,
  card: TechCard,
  effect: unknown
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:tech_card_played',
    gameId,
    playerId,
    card,
    effect,
  });
}

/**
 * Publish settlers:trade_proposed event
 */
export async function publishTradeProposed(
  serverId: string,
  gameId: string,
  trade: TradeOffer
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:trade_proposed',
    gameId,
    trade,
  });
}

/**
 * Publish settlers:trade_responded event
 */
export async function publishTradeResponded(
  serverId: string,
  gameId: string,
  tradeId: string,
  playerId: string,
  response: 'accepted' | 'rejected'
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:trade_responded',
    gameId,
    tradeId,
    playerId,
    response,
  });
}

/**
 * Publish settlers:trade_completed event
 */
export async function publishTradeCompleted(
  serverId: string,
  gameId: string,
  tradeId: string,
  fromPlayerId: string,
  toPlayerId: string
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:trade_completed',
    gameId,
    tradeId,
    fromPlayerId,
    toPlayerId,
  });
}

/**
 * Publish settlers:trade_cancelled event
 */
export async function publishTradeCancelled(
  serverId: string,
  gameId: string,
  tradeId: string
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:trade_cancelled',
    gameId,
    tradeId,
  });
}

/**
 * Publish settlers:turn_ended event
 */
export async function publishTurnEnded(
  serverId: string,
  gameId: string,
  previousPlayerId: string,
  nextPlayerId: string,
  turn: number
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:turn_ended',
    gameId,
    previousPlayerId,
    nextPlayerId,
    turn,
  });
}

/**
 * Publish settlers:phase_changed event
 */
export async function publishPhaseChanged(
  serverId: string,
  gameId: string,
  phase: SettlersGamePhase
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:phase_changed',
    gameId,
    phase,
  });
}

/**
 * Publish settlers:terraform_progress event
 */
export async function publishTerraformProgress(
  serverId: string,
  gameId: string,
  track: TerraformTrackType,
  playerId: string,
  newValue: number
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:terraform_progress',
    gameId,
    track,
    playerId,
    newValue,
  });
}

/**
 * Publish settlers:victory event
 */
export async function publishVictory(
  serverId: string,
  gameId: string,
  winnerId: string,
  finalScores: Record<string, { visible: number; hidden: number; total: number }>
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:victory',
    gameId,
    winnerId,
    finalScores,
  });
}

/**
 * Publish settlers:ended event
 */
export async function publishGameEnded(
  serverId: string,
  gameId: string,
  winnerId: string | null,
  stats: SettlersGameEndStats
): Promise<void> {
  await publishSettlersEvent(serverId, {
    type: 'settlers:ended',
    gameId,
    winnerId,
    stats,
  });
}
