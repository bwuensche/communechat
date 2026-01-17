// Event Emitter for Settlers of Mars
// Decouples game logic from pub/sub implementation
// Allows mocking in tests

import type {
  SettlersGameState,
  SettlersGamePhase,
  SettlersStructureType,
  SettlersResourceHand,
  SettlersResourceType,
  SettlersGameEndStats,
  HexCoord,
  Outpost,
  Dome,
  Tube,
} from '@commune/types';
import {
  publishGameStarted,
  publishGameState,
  publishDiceRolled,
  publishStructureBuilt,
  publishDustStormMoved,
  publishPhaseChanged,
  publishTurnEnded,
  publishVictory,
  publishGameEnded,
} from './pubsub';

/**
 * Event handler interface matching the publish function signatures
 */
export interface GameEventHandler {
  emitGameStarted(serverId: string, gameId: string, state: SettlersGameState): Promise<void>;
  emitGameState(serverId: string, gameId: string, state: SettlersGameState): Promise<void>;
  emitDiceRolled(
    serverId: string,
    gameId: string,
    dice: [number, number],
    total: number,
    resourcesDistributed: Record<string, Partial<SettlersResourceHand>>
  ): Promise<void>;
  emitStructureBuilt(
    serverId: string,
    gameId: string,
    playerId: string,
    structureType: SettlersStructureType,
    structure: Outpost | Dome | Tube
  ): Promise<void>;
  emitDustStormMoved(
    serverId: string,
    gameId: string,
    newHex: HexCoord,
    stolenFrom: string | null,
    stolenResource: SettlersResourceType | null
  ): Promise<void>;
  emitPhaseChanged(serverId: string, gameId: string, phase: SettlersGamePhase): Promise<void>;
  emitTurnEnded(
    serverId: string,
    gameId: string,
    previousPlayerId: string,
    nextPlayerId: string,
    turn: number
  ): Promise<void>;
  emitVictory(
    serverId: string,
    gameId: string,
    winnerId: string,
    finalScores: Record<string, { visible: number; hidden: number; total: number }>
  ): Promise<void>;
  emitGameEnded(
    serverId: string,
    gameId: string,
    winnerId: string | null,
    stats: SettlersGameEndStats
  ): Promise<void>;
}

/**
 * Default event handler that publishes to Redis pub/sub
 */
const defaultHandler: GameEventHandler = {
  emitGameStarted: publishGameStarted,
  emitGameState: publishGameState,
  emitDiceRolled: publishDiceRolled,
  emitStructureBuilt: publishStructureBuilt,
  emitDustStormMoved: publishDustStormMoved,
  emitPhaseChanged: publishPhaseChanged,
  emitTurnEnded: publishTurnEnded,
  emitVictory: publishVictory,
  emitGameEnded: publishGameEnded,
};

/**
 * Game event emitter class that delegates to a handler
 * In production, uses Redis pub/sub. In tests, can use a mock handler.
 */
class GameEventEmitter implements GameEventHandler {
  private handler: GameEventHandler = defaultHandler;

  /**
   * Set a custom event handler (useful for testing)
   */
  setHandler(handler: GameEventHandler): void {
    this.handler = handler;
  }

  /**
   * Reset to default handler
   */
  resetHandler(): void {
    this.handler = defaultHandler;
  }

  async emitGameStarted(serverId: string, gameId: string, state: SettlersGameState): Promise<void> {
    await this.handler.emitGameStarted(serverId, gameId, state);
  }

  async emitGameState(serverId: string, gameId: string, state: SettlersGameState): Promise<void> {
    await this.handler.emitGameState(serverId, gameId, state);
  }

  async emitDiceRolled(
    serverId: string,
    gameId: string,
    dice: [number, number],
    total: number,
    resourcesDistributed: Record<string, Partial<SettlersResourceHand>>
  ): Promise<void> {
    await this.handler.emitDiceRolled(serverId, gameId, dice, total, resourcesDistributed);
  }

  async emitStructureBuilt(
    serverId: string,
    gameId: string,
    playerId: string,
    structureType: SettlersStructureType,
    structure: Outpost | Dome | Tube
  ): Promise<void> {
    await this.handler.emitStructureBuilt(serverId, gameId, playerId, structureType, structure);
  }

  async emitDustStormMoved(
    serverId: string,
    gameId: string,
    newHex: HexCoord,
    stolenFrom: string | null,
    stolenResource: SettlersResourceType | null
  ): Promise<void> {
    await this.handler.emitDustStormMoved(serverId, gameId, newHex, stolenFrom, stolenResource);
  }

  async emitPhaseChanged(serverId: string, gameId: string, phase: SettlersGamePhase): Promise<void> {
    await this.handler.emitPhaseChanged(serverId, gameId, phase);
  }

  async emitTurnEnded(
    serverId: string,
    gameId: string,
    previousPlayerId: string,
    nextPlayerId: string,
    turn: number
  ): Promise<void> {
    await this.handler.emitTurnEnded(serverId, gameId, previousPlayerId, nextPlayerId, turn);
  }

  async emitVictory(
    serverId: string,
    gameId: string,
    winnerId: string,
    finalScores: Record<string, { visible: number; hidden: number; total: number }>
  ): Promise<void> {
    await this.handler.emitVictory(serverId, gameId, winnerId, finalScores);
  }

  async emitGameEnded(
    serverId: string,
    gameId: string,
    winnerId: string | null,
    stats: SettlersGameEndStats
  ): Promise<void> {
    await this.handler.emitGameEnded(serverId, gameId, winnerId, stats);
  }
}

/**
 * Singleton event emitter instance
 */
export const gameEventEmitter = new GameEventEmitter();
