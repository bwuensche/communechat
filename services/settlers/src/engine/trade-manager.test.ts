// Trade Manager tests for Settlers of Mars
// Tests player-to-player trading logic

import { describe, it, expect } from 'vitest';
import {
  createTradeOffer,
  respondToTrade,
  completeTrade,
  cancelTrade,
  getAcceptingPlayers,
  allPlayersResponded,
} from './trade-manager';
import {
  createTestGameState,
  createTestPlayer,
  createTestTradeOffer,
} from '../test-utils';
import { SETTLERS_PLAYER_COLORS } from '@commune/types';

describe('Trade Manager', () => {
  describe('createTradeOffer', () => {
    it('should create a trade offer with valid resources', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({
            id: 'player-1',
            resources: { water: 5, minerals: 3 },
          }),
          createTestPlayer({
            id: 'player-2',
            color: SETTLERS_PLAYER_COLORS[1],
          }),
        ],
      });

      const result = createTradeOffer(
        state,
        'player-1',
        { water: 2 },
        { minerals: 1 }
      );

      expect(result.success).toBe(true);
      expect(result.trade).toBeDefined();
      expect(result.trade?.fromPlayerId).toBe('player-1');
      expect(result.trade?.offering).toEqual({ water: 2 });
      expect(result.trade?.requesting).toEqual({ minerals: 1 });
      expect(result.trade?.status).toBe('open');
    });

    it('should fail if player does not have offered resources', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({
            id: 'player-1',
            resources: { water: 1 },
          }),
          createTestPlayer({
            id: 'player-2',
            color: SETTLERS_PLAYER_COLORS[1],
          }),
        ],
      });

      const result = createTradeOffer(
        state,
        'player-1',
        { water: 5 }, // Player only has 1
        { minerals: 1 }
      );

      expect(result.success).toBe(false);
      expect(result.error).toContain('do not have');
    });

    it('should fail if player is not found', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
        ],
      });

      const result = createTradeOffer(
        state,
        'non-existent',
        { water: 1 },
        { minerals: 1 }
      );

      expect(result.success).toBe(false);
      expect(result.error).toBe('Player not found');
    });

    it('should fail if trade is empty', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
          createTestPlayer({ id: 'player-2', color: SETTLERS_PLAYER_COLORS[1] }),
        ],
      });

      const result = createTradeOffer(state, 'player-1', {}, {});

      expect(result.success).toBe(false);
      expect(result.error).toContain('empty');
    });

    it('should initialize responses for all other players', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1', resources: { water: 5 } }),
          createTestPlayer({ id: 'player-2', color: SETTLERS_PLAYER_COLORS[1] }),
          createTestPlayer({ id: 'player-3', color: SETTLERS_PLAYER_COLORS[2] }),
        ],
      });

      const result = createTradeOffer(
        state,
        'player-1',
        { water: 1 },
        { minerals: 1 }
      );

      expect(result.success).toBe(true);
      expect(result.trade?.responses['player-2']).toBe('pending');
      expect(result.trade?.responses['player-3']).toBe('pending');
      expect(result.trade?.responses['player-1']).toBeUndefined();
    });
  });

  describe('respondToTrade', () => {
    it('should accept a trade if responder has resources', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({
            id: 'player-1',
            resources: { water: 5 },
          }),
          createTestPlayer({
            id: 'player-2',
            resources: { minerals: 5 },
            color: SETTLERS_PLAYER_COLORS[1],
          }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        offering: { water: 2 },
        requesting: { minerals: 2 },
        responses: { 'player-2': 'pending' },
      });

      const result = respondToTrade(state, trade, 'player-2', true);

      expect(result.success).toBe(true);
      expect(result.trade?.responses['player-2']).toBe('accepted');
    });

    it('should reject a trade', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
          createTestPlayer({ id: 'player-2', color: SETTLERS_PLAYER_COLORS[1] }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        responses: { 'player-2': 'pending' },
      });

      const result = respondToTrade(state, trade, 'player-2', false);

      expect(result.success).toBe(true);
      expect(result.trade?.responses['player-2']).toBe('rejected');
    });

    it('should fail if responder lacks resources to accept', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
          createTestPlayer({
            id: 'player-2',
            resources: { minerals: 0 },
            color: SETTLERS_PLAYER_COLORS[1],
          }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        requesting: { minerals: 5 },
        responses: { 'player-2': 'pending' },
      });

      const result = respondToTrade(state, trade, 'player-2', true);

      expect(result.success).toBe(false);
      expect(result.error).toContain('do not have the requested resources');
    });

    it('should fail if trade is not open', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
          createTestPlayer({ id: 'player-2', color: SETTLERS_PLAYER_COLORS[1] }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        status: 'completed',
        responses: { 'player-2': 'pending' },
      });

      const result = respondToTrade(state, trade, 'player-2', true);

      expect(result.success).toBe(false);
      expect(result.error).toContain('no longer open');
    });

    it('should fail if responder is the trade creator', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
      });

      const result = respondToTrade(state, trade, 'player-1', true);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Cannot respond to your own trade');
    });
  });

  describe('completeTrade', () => {
    it('should transfer resources between players', () => {
      const player1 = createTestPlayer({
        id: 'player-1',
        resources: { water: 5, minerals: 0 },
      });
      const player2 = createTestPlayer({
        id: 'player-2',
        resources: { water: 0, minerals: 5 },
        color: SETTLERS_PLAYER_COLORS[1],
      });

      const state = createTestGameState({
        players: [player1, player2],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        offering: { water: 2 },
        requesting: { minerals: 3 },
        responses: { 'player-2': 'accepted' },
      });

      const result = completeTrade(state, trade, 'player-2');

      expect(result.success).toBe(true);
      expect(player1.resources.water).toBe(3); // 5 - 2
      expect(player1.resources.minerals).toBe(3); // 0 + 3
      expect(player2.resources.water).toBe(2); // 0 + 2
      expect(player2.resources.minerals).toBe(2); // 5 - 3
    });

    it('should fail if accepting player has not accepted', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({ id: 'player-1' }),
          createTestPlayer({ id: 'player-2', color: SETTLERS_PLAYER_COLORS[1] }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        responses: { 'player-2': 'pending' },
      });

      const result = completeTrade(state, trade, 'player-2');

      expect(result.success).toBe(false);
      expect(result.error).toContain('has not accepted');
    });

    it('should set trade status to completed', () => {
      const state = createTestGameState({
        players: [
          createTestPlayer({
            id: 'player-1',
            resources: { water: 5 },
          }),
          createTestPlayer({
            id: 'player-2',
            resources: { minerals: 5 },
            color: SETTLERS_PLAYER_COLORS[1],
          }),
        ],
      });

      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        offering: { water: 1 },
        requesting: { minerals: 1 },
        responses: { 'player-2': 'accepted' },
      });

      const result = completeTrade(state, trade, 'player-2');

      expect(result.success).toBe(true);
      expect(trade.status).toBe('completed');
    });
  });

  describe('cancelTrade', () => {
    it('should cancel an open trade', () => {
      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        status: 'open',
      });

      const result = cancelTrade(trade, 'player-1');

      expect(result.success).toBe(true);
      expect(trade.status).toBe('cancelled');
    });

    it('should fail if not the trade creator', () => {
      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        status: 'open',
      });

      const result = cancelTrade(trade, 'player-2');

      expect(result.success).toBe(false);
      expect(result.error).toContain('Only the trade creator can cancel');
    });

    it('should fail if trade is not open', () => {
      const trade = createTestTradeOffer({
        fromPlayerId: 'player-1',
        status: 'completed',
      });

      const result = cancelTrade(trade, 'player-1');

      expect(result.success).toBe(false);
      expect(result.error).toContain('no longer open');
    });
  });

  describe('getAcceptingPlayers', () => {
    it('should return players who accepted', () => {
      const trade = createTestTradeOffer({
        responses: {
          'player-2': 'accepted',
          'player-3': 'rejected',
          'player-4': 'accepted',
        },
      });

      const accepting = getAcceptingPlayers(trade);

      expect(accepting).toHaveLength(2);
      expect(accepting).toContain('player-2');
      expect(accepting).toContain('player-4');
      expect(accepting).not.toContain('player-3');
    });

    it('should return empty array if no one accepted', () => {
      const trade = createTestTradeOffer({
        responses: {
          'player-2': 'rejected',
          'player-3': 'pending',
        },
      });

      const accepting = getAcceptingPlayers(trade);

      expect(accepting).toHaveLength(0);
    });
  });

  describe('allPlayersResponded', () => {
    it('should return true when all have responded', () => {
      const trade = createTestTradeOffer({
        responses: {
          'player-2': 'accepted',
          'player-3': 'rejected',
        },
      });

      expect(allPlayersResponded(trade)).toBe(true);
    });

    it('should return false when some are pending', () => {
      const trade = createTestTradeOffer({
        responses: {
          'player-2': 'accepted',
          'player-3': 'pending',
        },
      });

      expect(allPlayersResponded(trade)).toBe(false);
    });
  });
});
