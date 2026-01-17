// Internal Routes - Called by Gateway to manage Settlers games

import { Hono } from 'hono';
import { sessionManager } from '../sessions/session-manager';
import { gameEngine } from '../engine/game-engine';
import {
  createTradeOffer,
  respondToTrade,
  completeTrade,
  cancelTrade,
} from '../engine/trade-manager';
import { executeBankTrade } from '../engine/trading-post';
import {
  buyTechCard,
  playPioneerCard,
  playTerraformCard,
  playMonopolyCard,
  playYearOfPlentyCard,
  playRoadBuildingCard,
  createTechDeck,
} from '../engine/technology-deck';
import { publishGameState, publishTradeProposed, publishTradeResponded, publishTradeCompleted, publishTradeCancelled } from '../lib/pubsub';
import type {
  SettlersGameSettings,
  SettlersStructureType,
  VertexCoord,
  EdgeCoord,
  HexCoord,
  SettlersResourceHand,
  SettlersResourceType,
} from '@commune/types';

export const internalRoutes = new Hono();

// Tech deck storage (in production, this would be in the game state)
const techDecks: Map<string, ReturnType<typeof createTechDeck>> = new Map();

/**
 * POST /internal/create
 * Create a new Settlers game
 */
internalRoutes.post('/create', async (c) => {
  const body = await c.req.json<{
    channelId: string;
    serverId: string;
    hostId: string;
    hostUsername: string;
    hostAvatarUrl: string | null;
    mapId?: string;
    settings?: Partial<SettlersGameSettings>;
  }>();

  try {
    const lobby = await sessionManager.createGame(
      body.channelId,
      body.serverId,
      body.hostId,
      body.hostUsername,
      body.hostAvatarUrl,
      body.mapId,
      body.settings
    );

    return c.json({ ok: true, game: lobby });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create game';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/join
 * Join an existing Settlers game
 */
internalRoutes.post('/join', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    username: string;
    avatarUrl: string | null;
  }>();

  try {
    const player = await sessionManager.joinGame(
      body.gameId,
      body.playerId,
      body.username,
      body.avatarUrl
    );

    return c.json({ ok: true, player });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to join game';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/leave
 * Leave a Settlers game
 */
internalRoutes.post('/leave', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    await sessionManager.leaveGame(body.gameId, body.playerId);
    return c.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to leave game';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/ready
 * Set player ready status
 */
internalRoutes.post('/ready', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    ready: boolean;
  }>();

  try {
    await sessionManager.setPlayerReady(body.gameId, body.playerId, body.ready);
    return c.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to set ready status';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/start
 * Start a Settlers game
 */
internalRoutes.post('/start', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    // Only host can start
    if (instance.lobby.hostId !== body.playerId) {
      return c.json({ ok: false, error: 'Only host can start the game' }, 403);
    }

    // Create tech deck for this game
    techDecks.set(body.gameId, createTechDeck());

    const result = await gameEngine.startGame(body.gameId);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json({ ok: true, state: result.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to start game';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/roll-dice
 * Roll dice for the active player
 */
internalRoutes.post('/roll-dice', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    const result = await gameEngine.handleRollDice(body.gameId, body.playerId);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json({ ok: true, state: result.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to roll dice';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/build
 * Build a structure
 */
internalRoutes.post('/build', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    structureType: SettlersStructureType;
    location: VertexCoord | EdgeCoord;
  }>();

  try {
    const result = await gameEngine.handleBuild(
      body.gameId,
      body.playerId,
      body.structureType,
      body.location
    );

    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json({ ok: true, state: result.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to build';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/move-dust-storm
 * Move the dust storm (robber)
 */
internalRoutes.post('/move-dust-storm', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    targetHex: HexCoord;
    stealFromPlayerId?: string;
  }>();

  try {
    const result = await gameEngine.handleMoveDustStorm(
      body.gameId,
      body.playerId,
      body.targetHex,
      body.stealFromPlayerId
    );

    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json({ ok: true, state: result.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to move dust storm';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/discard
 * Discard resources (when rolled 7)
 */
internalRoutes.post('/discard', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    resources: Partial<SettlersResourceHand>;
  }>();

  try {
    const result = await gameEngine.handleDiscard(
      body.gameId,
      body.playerId,
      body.resources
    );

    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json({ ok: true, state: result.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to discard';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/trade/propose
 * Propose a trade to other players
 */
internalRoutes.post('/trade/propose', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    offering: Partial<SettlersResourceHand>;
    requesting: Partial<SettlersResourceHand>;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    const result = createTradeOffer(
      instance.state,
      body.playerId,
      body.offering,
      body.requesting
    );

    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    instance.state.currentTrade = result.trade!;
    sessionManager.setPendingTrade(body.gameId, result.trade!);

    await publishTradeProposed(instance.state.serverId, body.gameId, result.trade!);
    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true, trade: result.trade });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to propose trade';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/trade/respond
 * Accept or reject a trade
 */
internalRoutes.post('/trade/respond', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    tradeId: string;
    accept: boolean;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    const trade = instance.state.currentTrade;
    if (!trade || trade.id !== body.tradeId) {
      return c.json({ ok: false, error: 'Trade not found' }, 404);
    }

    const result = respondToTrade(instance.state, trade, body.playerId, body.accept);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    await publishTradeResponded(
      instance.state.serverId,
      body.gameId,
      body.tradeId,
      body.playerId,
      body.accept ? 'accepted' : 'rejected'
    );
    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true, trade: result.trade });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to respond to trade';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/trade/complete
 * Complete a trade with an accepting player
 */
internalRoutes.post('/trade/complete', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    tradeId: string;
    acceptingPlayerId: string;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    const trade = instance.state.currentTrade;
    if (!trade || trade.id !== body.tradeId) {
      return c.json({ ok: false, error: 'Trade not found' }, 404);
    }

    // Only the trade creator can complete it
    if (trade.fromPlayerId !== body.playerId) {
      return c.json({ ok: false, error: 'Only trade creator can complete' }, 403);
    }

    const result = completeTrade(instance.state, trade, body.acceptingPlayerId);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    instance.state.currentTrade = null;
    sessionManager.setPendingTrade(body.gameId, null);

    await publishTradeCompleted(
      instance.state.serverId,
      body.gameId,
      body.tradeId,
      body.playerId,
      body.acceptingPlayerId
    );
    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to complete trade';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/trade/cancel
 * Cancel a pending trade
 */
internalRoutes.post('/trade/cancel', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    tradeId: string;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    const trade = instance.state.currentTrade;
    if (!trade || trade.id !== body.tradeId) {
      return c.json({ ok: false, error: 'Trade not found' }, 404);
    }

    const result = cancelTrade(trade, body.playerId);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    instance.state.currentTrade = null;
    sessionManager.setPendingTrade(body.gameId, null);

    await publishTradeCancelled(instance.state.serverId, body.gameId, body.tradeId);
    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to cancel trade';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/bank-trade
 * Trade with the bank
 */
internalRoutes.post('/bank-trade', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    giving: Partial<SettlersResourceHand>;
    receiving: Partial<SettlersResourceHand>;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    const result = executeBankTrade(
      instance.state,
      body.playerId,
      body.giving,
      body.receiving
    );

    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true, state: instance.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to bank trade';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/buy-tech-card
 * Buy a technology card
 */
internalRoutes.post('/buy-tech-card', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    const deck = techDecks.get(body.gameId);
    if (!deck) {
      return c.json({ ok: false, error: 'Tech deck not found' }, 500);
    }

    const result = buyTechCard(instance.state, body.playerId, deck);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    // Update deck count in state
    instance.state.techCardDeck = deck.length;

    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true, cardType: result.card?.type });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to buy tech card';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/play-tech-card
 * Play a technology card
 */
internalRoutes.post('/play-tech-card', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    cardId: string;
    cardType: string;
    data?: {
      targetResource?: SettlersResourceType;
      resources?: [SettlersResourceType, SettlersResourceType];
    };
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance?.state) {
      return c.json({ ok: false, error: 'Game not found' }, 404);
    }

    let result;

    switch (body.cardType) {
      case 'pioneer':
        result = playPioneerCard(instance.state, body.playerId, body.cardId);
        break;
      case 'terraform_temp':
      case 'terraform_oxygen':
      case 'terraform_water':
        result = playTerraformCard(instance.state, body.playerId, body.cardId);
        break;
      case 'monopoly':
        if (!body.data?.targetResource) {
          return c.json({ ok: false, error: 'Target resource required' }, 400);
        }
        result = playMonopolyCard(
          instance.state,
          body.playerId,
          body.cardId,
          body.data.targetResource
        );
        break;
      case 'year_of_plenty':
        if (!body.data?.resources) {
          return c.json({ ok: false, error: 'Resources required' }, 400);
        }
        result = playYearOfPlentyCard(
          instance.state,
          body.playerId,
          body.cardId,
          body.data.resources
        );
        break;
      case 'road_building':
        result = playRoadBuildingCard(instance.state, body.playerId, body.cardId);
        break;
      default:
        return c.json({ ok: false, error: 'Invalid card type' }, 400);
    }

    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    await publishGameState(instance.state.serverId, body.gameId, instance.state);

    return c.json({ ok: true, effect: result.effect });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to play tech card';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/end-turn
 * End the current player's turn
 */
internalRoutes.post('/end-turn', async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    const result = await gameEngine.handleEndTurn(body.gameId, body.playerId);
    if (!result.success) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json({ ok: true, state: result.state });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to end turn';
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * GET /internal/game/:id
 * Get game state
 */
internalRoutes.get('/game/:id', async (c) => {
  const gameId = c.req.param('id');

  const instance = sessionManager.getGame(gameId);
  if (!instance) {
    return c.json({ ok: false, error: 'Game not found' }, 404);
  }

  return c.json({
    ok: true,
    lobby: instance.lobby,
    state: instance.state,
  });
});

/**
 * GET /internal/channel/:channelId/games
 * Get active Settlers games in a channel
 */
internalRoutes.get('/channel/:channelId/games', async (c) => {
  const channelId = c.req.param('channelId');

  const games = sessionManager.getGamesInChannel(channelId);
  return c.json({
    ok: true,
    games: games.map((g) => ({
      id: g.lobby.id,
      status: g.lobby.status,
      playerCount: g.lobby.players.length,
      maxPlayers: g.lobby.settings.maxPlayers,
      mapName: g.lobby.mapName,
      hostUsername: g.lobby.players.find((p) => p.id === g.lobby.hostId)?.username,
    })),
  });
});

/**
 * GET /internal/player/:playerId/game
 * Get the Settlers game a player is currently in
 */
internalRoutes.get('/player/:playerId/game', async (c) => {
  const playerId = c.req.param('playerId');

  const instance = sessionManager.getGameByPlayer(playerId);
  if (!instance) {
    return c.json({ ok: true, game: null });
  }

  return c.json({
    ok: true,
    game: {
      id: instance.lobby.id,
      status: instance.lobby.status,
      channelId: instance.lobby.channelId,
    },
  });
});
