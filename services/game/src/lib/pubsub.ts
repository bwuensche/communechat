// Redis pub/sub publishing utilities for Game Service
// Game Service publishes events; Gateway subscribes and broadcasts

import { getRedis } from '@commune/utils/redis';
import type {
  GameLobby,
  LobbyPlayer,
  GameState,
  GameStateDelta,
  Bomb,
  Explosion,
  PowerUp,
  SpawnPoint,
  GameEndStats,
} from '@commune/types';

// =============================================================================
// Event Types
// =============================================================================

export interface GameCreatedEvent {
  type: 'game:created';
  game: GameLobby;
}

export interface GamePlayerJoinedEvent {
  type: 'game:player_joined';
  gameId: string;
  player: LobbyPlayer;
}

export interface GamePlayerLeftEvent {
  type: 'game:player_left';
  gameId: string;
  playerId: string;
}

export interface GamePlayerReadyEvent {
  type: 'game:player_ready';
  gameId: string;
  playerId: string;
  ready: boolean;
}

export interface GameStartedEvent {
  type: 'game:started';
  gameId: string;
  state: GameState;
}

export interface GameStateUpdateEvent {
  type: 'game:state';
  gameId: string;
  tick: number;
  delta: GameStateDelta;
}

export interface GameBombPlacedEvent {
  type: 'game:bomb_placed';
  gameId: string;
  bomb: Bomb;
}

export interface GameExplosionEvent {
  type: 'game:explosion';
  gameId: string;
  explosion: Explosion;
  destroyedBlocks: SpawnPoint[];
  killedPlayers: string[];
  spawnedPowerUps: PowerUp[];
}

export interface GamePlayerDiedEvent {
  type: 'game:player_died';
  gameId: string;
  playerId: string;
  killedBy: string;
}

export interface GamePowerUpCollectedEvent {
  type: 'game:powerup_collected';
  gameId: string;
  playerId: string;
  powerUp: PowerUp;
}

export interface GameEndedEvent {
  type: 'game:ended';
  gameId: string;
  winnerId: string | null;
  stats: GameEndStats;
}

export type GameEvent =
  | GameCreatedEvent
  | GamePlayerJoinedEvent
  | GamePlayerLeftEvent
  | GamePlayerReadyEvent
  | GameStartedEvent
  | GameStateUpdateEvent
  | GameBombPlacedEvent
  | GameExplosionEvent
  | GamePlayerDiedEvent
  | GamePowerUpCollectedEvent
  | GameEndedEvent;

// =============================================================================
// Publishing Functions
// =============================================================================

/**
 * Get the Redis channel for game events in a server
 */
function getGameChannel(serverId: string): string {
  return `game:${serverId}:events`;
}

/**
 * Publish a game event to Redis
 */
async function publishGameEvent(serverId: string, event: GameEvent): Promise<void> {
  const redis = getRedis();
  const channel = getGameChannel(serverId);
  await redis.publish(channel, JSON.stringify(event));
}

/**
 * Publish game:created event
 */
export async function publishGameCreated(serverId: string, game: GameLobby): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:created',
    game,
  });
}

/**
 * Publish game:player_joined event
 */
export async function publishPlayerJoined(
  serverId: string,
  gameId: string,
  player: LobbyPlayer
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:player_joined',
    gameId,
    player,
  });
}

/**
 * Publish game:player_left event
 */
export async function publishPlayerLeft(
  serverId: string,
  gameId: string,
  playerId: string
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:player_left',
    gameId,
    playerId,
  });
}

/**
 * Publish game:player_ready event
 */
export async function publishPlayerReady(
  serverId: string,
  gameId: string,
  playerId: string,
  ready: boolean
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:player_ready',
    gameId,
    playerId,
    ready,
  });
}

/**
 * Publish game:started event
 */
export async function publishGameStarted(
  serverId: string,
  gameId: string,
  state: GameState
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:started',
    gameId,
    state,
  });
}

/**
 * Publish game:state update event (tick update)
 */
export async function publishGameState(
  serverId: string,
  gameId: string,
  tick: number,
  delta: GameStateDelta
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:state',
    gameId,
    tick,
    delta,
  });
}

/**
 * Publish game:bomb_placed event
 */
export async function publishBombPlaced(
  serverId: string,
  gameId: string,
  bomb: Bomb
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:bomb_placed',
    gameId,
    bomb,
  });
}

/**
 * Publish game:explosion event
 */
export async function publishExplosion(
  serverId: string,
  gameId: string,
  explosion: Explosion,
  destroyedBlocks: SpawnPoint[],
  killedPlayers: string[],
  spawnedPowerUps: PowerUp[]
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:explosion',
    gameId,
    explosion,
    destroyedBlocks,
    killedPlayers,
    spawnedPowerUps,
  });
}

/**
 * Publish game:player_died event
 */
export async function publishPlayerDied(
  serverId: string,
  gameId: string,
  playerId: string,
  killedBy: string
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:player_died',
    gameId,
    playerId,
    killedBy,
  });
}

/**
 * Publish game:powerup_collected event
 */
export async function publishPowerUpCollected(
  serverId: string,
  gameId: string,
  playerId: string,
  powerUp: PowerUp
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:powerup_collected',
    gameId,
    playerId,
    powerUp,
  });
}

/**
 * Publish game:ended event
 */
export async function publishGameEnded(
  serverId: string,
  gameId: string,
  winnerId: string | null,
  stats: GameEndStats
): Promise<void> {
  await publishGameEvent(serverId, {
    type: 'game:ended',
    gameId,
    winnerId,
    stats,
  });
}
