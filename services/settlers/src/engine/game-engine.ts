// Game Engine for Settlers of Mars
// Main game orchestration and action handling

import type {
  SettlersGameState,
  SettlersGameLobby,
  SettlersPlayerState,
  SettlersResourceHand,
  SettlersResourceType,
  SettlersStructureType,
  SettlersGamePhase,
  HexCoord,
  VertexCoord,
  EdgeCoord,
  Outpost,
  Dome,
  Tube,
  TechCard,
  TradeOffer,
  SetupState,
} from '@commune/types';
import {
  EMPTY_RESOURCE_HAND,
  SETTLERS_PLAYER_COLORS,
  BUILDING_COSTS,
  SETTLERS_CONSTANTS,
  TERRAFORM_CONFIG,
} from '@commune/types';
import { sessionManager, type SettlersGameInstance } from '../sessions/session-manager';
import { generateBoard, getBoardByMapId } from './board-generator';
import {
  rollDice,
  getDiceTotal,
  calculateResourceDistribution,
  applyResourceDistribution,
  getSecondOutpostResources,
  hasResources,
  deductResources,
  addResources,
  createEmptyHand,
  mustDiscard,
  validateDiscard,
  stealRandomResource,
  getTotalResources,
} from './dice';
import {
  validateOutpostPlacement,
  validateDomePlacement,
  validateTubePlacement,
  validateInitialTubePlacement,
} from './placement-validator';
import {
  canTransitionTo,
  getPhaseAfterDiceRoll,
  isDiscardPhaseComplete,
  isSetupComplete,
  createSetupState,
  getNextSetupPlayer,
  getNextPlayer,
  initializeTurnOrder,
  canTrade,
  canBuild,
} from './state-machine';
import { hexEquals, vertexEquals } from './hex-math';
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
} from '../lib/pubsub';

// =============================================================================
// Result Types
// =============================================================================

export interface ActionResult {
  success: boolean;
  error?: string;
  state?: SettlersGameState;
}

// =============================================================================
// Game Initialization
// =============================================================================

/**
 * Initialize a new game from a lobby
 */
export async function startGame(gameId: string): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance) {
    return { success: false, error: 'Game not found' };
  }

  if (!sessionManager.canStartGame(gameId)) {
    return { success: false, error: 'Cannot start game - not all players ready or not enough players' };
  }

  const { lobby } = instance;

  // Generate board based on player count
  const board = getBoardByMapId(lobby.mapId, lobby.players.length);

  // Initialize turn order
  const turnOrder = initializeTurnOrder(lobby.players.map((p) => p.id));

  // Initialize players
  const players: SettlersPlayerState[] = lobby.players.map((p, i) => ({
    id: p.id,
    username: p.username,
    avatarUrl: p.avatarUrl,
    color: p.color,
    resources: createEmptyHand(),
    techCards: [],
    playedPioneers: 0,
    longestTubeLength: 0,
    victoryPoints: 0,
    hiddenVictoryPoints: 0,
    connected: true,
  }));

  // Initialize terraforming tracks
  const terraformTracks = {
    temperature: {
      type: 'temperature' as const,
      current: 0,
      max: TERRAFORM_CONFIG.temperature.max,
      contributions: {},
    },
    oxygen: {
      type: 'oxygen' as const,
      current: 0,
      max: TERRAFORM_CONFIG.oxygen.max,
      contributions: {},
    },
    water: {
      type: 'water' as const,
      current: 0,
      max: TERRAFORM_CONFIG.water.max,
      contributions: {},
    },
  };

  // Create initial game state
  const state: SettlersGameState = {
    id: gameId,
    channelId: lobby.channelId,
    serverId: lobby.serverId,
    status: 'playing',
    phase: 'setup_initial_placement',
    turn: 0,
    activePlayerId: turnOrder[0],
    turnOrder,
    board,
    players,
    terraformTracks,
    techCardDeck: 25, // Standard dev card count
    lastDiceRoll: null,
    currentTrade: null,
    setupState: createSetupState(),
    largestArmyHolder: null,
    longestRoadHolder: null,
    settings: lobby.settings,
    startedAt: Date.now(),
    winnerId: null,
  };

  // Update lobby and instance
  lobby.status = 'playing';
  instance.state = state;

  // Publish events
  await publishGameStarted(lobby.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Dice Rolling
// =============================================================================

/**
 * Handle dice roll action
 */
export async function handleRollDice(gameId: string, playerId: string): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: 'Game not found' };
  }

  const { state } = instance;

  // Validate it's the player's turn and correct phase
  if (state.activePlayerId !== playerId) {
    return { success: false, error: 'Not your turn' };
  }

  if (state.phase !== 'roll_dice') {
    return { success: false, error: 'Cannot roll dice in current phase' };
  }

  // Roll dice
  const dice = rollDice();
  const total = getDiceTotal(dice);
  state.lastDiceRoll = dice;

  // Record action
  sessionManager.recordTurnAction(gameId, {
    type: 'roll_dice',
    playerId,
    timestamp: Date.now(),
    data: { dice, total },
  });

  // Determine next phase
  const nextPhase = getPhaseAfterDiceRoll(state, total);
  state.phase = nextPhase;

  // If not a 7, distribute resources
  let resourcesDistributed: Record<string, Partial<SettlersResourceHand>> = {};
  if (total !== 7) {
    resourcesDistributed = calculateResourceDistribution(state, total);
    applyResourceDistribution(state, resourcesDistributed);

    // Move to trading/building phase
    state.phase = 'trading';
  }

  // Publish events
  await publishDiceRolled(
    state.serverId,
    gameId,
    dice,
    total,
    resourcesDistributed
  );
  await publishGameState(state.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Building Actions
// =============================================================================

/**
 * Handle build action
 */
export async function handleBuild(
  gameId: string,
  playerId: string,
  structureType: SettlersStructureType,
  location: VertexCoord | EdgeCoord
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: 'Game not found' };
  }

  const { state } = instance;
  const isSetup = state.phase === 'setup_initial_placement';

  // Validate it's the player's turn (unless special build)
  if (!isSetup && state.phase !== 'special_build' && state.activePlayerId !== playerId) {
    return { success: false, error: 'Not your turn' };
  }

  // Validate phase allows building
  if (!isSetup && !canBuild(state.phase)) {
    return { success: false, error: 'Cannot build in current phase' };
  }

  // Handle different structure types
  switch (structureType) {
    case 'outpost':
      return handleBuildOutpost(instance, playerId, location as VertexCoord, isSetup);
    case 'dome':
      return handleBuildDome(instance, playerId, location as VertexCoord);
    case 'tube':
      return handleBuildTube(instance, playerId, location as EdgeCoord, isSetup);
    default:
      return { success: false, error: 'Invalid structure type' };
  }
}

/**
 * Handle building an outpost
 */
async function handleBuildOutpost(
  instance: SettlersGameInstance,
  playerId: string,
  vertex: VertexCoord,
  isSetup: boolean
): Promise<ActionResult> {
  const { state } = instance;
  if (!state) {
    return { success: false, error: 'Game not started' };
  }

  // Validate placement
  const validation = validateOutpostPlacement(state, playerId, vertex, isSetup);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: 'Player not found' };
  }

  // Deduct resources (unless setup)
  if (!isSetup) {
    deductResources(player.resources, BUILDING_COSTS.outpost);
  }

  // Create outpost
  const outpost: Outpost = {
    id: crypto.randomUUID(),
    vertex,
    ownerId: playerId,
  };

  state.board.outposts.push(outpost);

  // Update VP
  player.victoryPoints += 1;

  // Handle setup phase state
  if (isSetup && state.setupState) {
    state.setupState.placedOutpost = true;

    // If this is the second outpost (round 2), give starting resources
    const playerOutposts = state.board.outposts.filter((o) => o.ownerId === playerId);
    if (playerOutposts.length === 2) {
      const startingResources = getSecondOutpostResources(state, playerId);
      addResources(player.resources, startingResources);
    }
  }

  // Record action
  sessionManager.recordTurnAction(instance.lobby.id, {
    type: 'build',
    playerId,
    timestamp: Date.now(),
    data: { structureType: 'outpost', vertex },
  });

  // Check for victory
  checkVictory(instance);

  // Publish events
  await publishStructureBuilt(
    state.serverId,
    instance.lobby.id,
    playerId,
    'outpost',
    outpost
  );
  await publishGameState(state.serverId, instance.lobby.id, state);

  return { success: true, state };
}

/**
 * Handle building a dome (upgrade from outpost)
 */
async function handleBuildDome(
  instance: SettlersGameInstance,
  playerId: string,
  vertex: VertexCoord
): Promise<ActionResult> {
  const { state } = instance;
  if (!state) {
    return { success: false, error: 'Game not started' };
  }

  // Validate placement
  const validation = validateDomePlacement(state, playerId, vertex);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: 'Player not found' };
  }

  // Find and remove the outpost
  const outpostIndex = state.board.outposts.findIndex(
    (o) => o.ownerId === playerId && vertexEquals(o.vertex, vertex)
  );

  if (outpostIndex === -1) {
    return { success: false, error: 'Outpost not found' };
  }

  state.board.outposts.splice(outpostIndex, 1);

  // Deduct resources
  deductResources(player.resources, BUILDING_COSTS.dome);

  // Create dome
  const dome: Dome = {
    id: crypto.randomUUID(),
    vertex,
    ownerId: playerId,
  };

  state.board.domes.push(dome);

  // Update VP (dome = 2, but we already had 1 from outpost)
  player.victoryPoints += 1;

  // Record action
  sessionManager.recordTurnAction(instance.lobby.id, {
    type: 'build',
    playerId,
    timestamp: Date.now(),
    data: { structureType: 'dome', vertex },
  });

  // Check for victory
  checkVictory(instance);

  // Publish events
  await publishStructureBuilt(
    state.serverId,
    instance.lobby.id,
    playerId,
    'dome',
    dome
  );
  await publishGameState(state.serverId, instance.lobby.id, state);

  return { success: true, state };
}

/**
 * Handle building a tube
 */
async function handleBuildTube(
  instance: SettlersGameInstance,
  playerId: string,
  edge: EdgeCoord,
  isSetup: boolean
): Promise<ActionResult> {
  const { state } = instance;
  if (!state) {
    return { success: false, error: 'Game not started' };
  }

  // Validate placement
  const validation = validateTubePlacement(state, playerId, edge, isSetup);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: 'Player not found' };
  }

  // Deduct resources (unless setup)
  if (!isSetup) {
    deductResources(player.resources, BUILDING_COSTS.tube);
  }

  // Create tube
  const tube: Tube = {
    id: crypto.randomUUID(),
    edge,
    ownerId: playerId,
  };

  state.board.tubes.push(tube);

  // Update longest road calculation
  updateLongestRoad(state);

  // Handle setup phase state
  if (isSetup && state.setupState) {
    state.setupState.placedTube = true;

    // Move to next player in setup
    await advanceSetupPhase(instance);
  }

  // Record action
  sessionManager.recordTurnAction(instance.lobby.id, {
    type: 'build',
    playerId,
    timestamp: Date.now(),
    data: { structureType: 'tube', edge },
  });

  // Check for victory
  checkVictory(instance);

  // Publish events
  await publishStructureBuilt(
    state.serverId,
    instance.lobby.id,
    playerId,
    'tube',
    tube
  );
  await publishGameState(state.serverId, instance.lobby.id, state);

  return { success: true, state };
}

// =============================================================================
// Dust Storm (Robber)
// =============================================================================

/**
 * Handle moving the dust storm
 */
export async function handleMoveDustStorm(
  gameId: string,
  playerId: string,
  targetHex: HexCoord,
  stealFromPlayerId?: string
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: 'Game not found' };
  }

  const { state } = instance;

  // Validate it's the player's turn and correct phase
  if (state.activePlayerId !== playerId) {
    return { success: false, error: 'Not your turn' };
  }

  if (state.phase !== 'dust_storm_move') {
    return { success: false, error: 'Cannot move dust storm in current phase' };
  }

  // Validate target hex exists and isn't the current location
  const targetTile = state.board.hexes.find((h) => hexEquals(h.coord, targetHex));
  if (!targetTile) {
    return { success: false, error: 'Invalid target hex' };
  }

  if (hexEquals(state.board.dustStorm.hex, targetHex)) {
    return { success: false, error: 'Must move dust storm to a different hex' };
  }

  // Move dust storm
  const oldHex = state.board.hexes.find((h) => hexEquals(h.coord, state.board.dustStorm.hex));
  if (oldHex) {
    oldHex.hasDustStorm = false;
  }

  state.board.dustStorm.hex = targetHex;
  targetTile.hasDustStorm = true;

  // Handle stealing
  let stolenResource: SettlersResourceType | null = null;
  if (stealFromPlayerId) {
    const victim = state.players.find((p) => p.id === stealFromPlayerId);
    const thief = state.players.find((p) => p.id === playerId);

    if (victim && thief && getTotalResources(victim.resources) > 0) {
      stolenResource = stealRandomResource(victim.resources);
      if (stolenResource) {
        thief.resources[stolenResource]++;
      }
    }
  }

  // Move to trading phase
  state.phase = 'trading';

  // Publish events
  await publishDustStormMoved(
    state.serverId,
    gameId,
    targetHex,
    stealFromPlayerId || null,
    stolenResource
  );
  await publishPhaseChanged(state.serverId, gameId, state.phase);
  await publishGameState(state.serverId, gameId, state);

  return { success: true, state };
}

/**
 * Handle discard action (when rolled 7)
 */
export async function handleDiscard(
  gameId: string,
  playerId: string,
  resources: Partial<SettlersResourceHand>
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: 'Game not found' };
  }

  const { state } = instance;

  if (state.phase !== 'dust_storm_discard') {
    return { success: false, error: 'Not in discard phase' };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: 'Player not found' };
  }

  // Validate discard
  const validation = validateDiscard(player.resources, resources);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  // Apply discard
  deductResources(player.resources, resources);

  // Check if discard phase is complete
  if (isDiscardPhaseComplete(state)) {
    state.phase = 'dust_storm_move';
    await publishPhaseChanged(state.serverId, gameId, state.phase);
  }

  await publishGameState(state.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Turn Management
// =============================================================================

/**
 * Handle end turn action
 */
export async function handleEndTurn(gameId: string, playerId: string): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: 'Game not found' };
  }

  const { state } = instance;

  // Validate it's the player's turn
  if (state.activePlayerId !== playerId) {
    return { success: false, error: 'Not your turn' };
  }

  // Validate phase allows ending turn
  if (!canTransitionTo(state.phase, 'turn_end')) {
    return { success: false, error: 'Cannot end turn in current phase' };
  }

  // Clear any pending trade
  state.currentTrade = null;
  sessionManager.setPendingTrade(gameId, null);

  // Advance to next player
  const previousPlayerId = state.activePlayerId;
  const nextPlayerId = getNextPlayer(state);
  state.activePlayerId = nextPlayerId;
  state.turn += 1;
  state.phase = 'roll_dice';
  state.lastDiceRoll = null;

  // Clear turn actions
  sessionManager.clearTurnActions(gameId);

  // Publish events
  await publishTurnEnded(
    state.serverId,
    gameId,
    previousPlayerId,
    nextPlayerId,
    state.turn
  );
  await publishPhaseChanged(state.serverId, gameId, state.phase);
  await publishGameState(state.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Setup Phase
// =============================================================================

/**
 * Advance the setup phase to the next player
 */
async function advanceSetupPhase(instance: SettlersGameInstance): Promise<void> {
  const { state } = instance;
  if (!state || !state.setupState) return;

  // Check if current player has placed both structures
  if (!state.setupState.placedOutpost || !state.setupState.placedTube) {
    return;
  }

  // Get next player in setup order
  const next = getNextSetupPlayer(state);

  if (!next) {
    // Setup complete - start normal play
    state.setupState = null;
    state.phase = 'roll_dice';
    state.turn = 1;
    state.activePlayerId = state.turnOrder[0];

    await publishPhaseChanged(state.serverId, instance.lobby.id, state.phase);
    return;
  }

  // Update setup state
  state.setupState = {
    round: next.round,
    direction: next.direction,
    currentPlayerIndex: state.turnOrder.indexOf(next.playerId),
    placedOutpost: false,
    placedTube: false,
  };
  state.activePlayerId = next.playerId;
}

// =============================================================================
// Victory Checking
// =============================================================================

/**
 * Check if any player has won
 */
function checkVictory(instance: SettlersGameInstance): void {
  const { state } = instance;
  if (!state) return;

  const targetVP = state.settings.victoryPoints;

  for (const player of state.players) {
    const totalVP = player.victoryPoints + player.hiddenVictoryPoints;

    if (totalVP >= targetVP) {
      // Player wins!
      state.status = 'ended';
      state.phase = 'game_over';
      state.winnerId = player.id;

      // Calculate final scores
      const finalScores: Record<string, { visible: number; hidden: number; total: number }> = {};
      for (const p of state.players) {
        finalScores[p.id] = {
          visible: p.victoryPoints,
          hidden: p.hiddenVictoryPoints,
          total: p.victoryPoints + p.hiddenVictoryPoints,
        };
      }

      // Publish victory (async, fire and forget)
      publishVictory(state.serverId, instance.lobby.id, player.id, finalScores);
      return;
    }
  }
}

/**
 * Update longest road tracking
 */
function updateLongestRoad(state: SettlersGameState): void {
  // Calculate longest road for each player
  for (const player of state.players) {
    const playerTubes = state.board.tubes.filter((t) => t.ownerId === player.id);
    // Simplified: just count tubes (proper implementation would trace connected paths)
    player.longestTubeLength = playerTubes.length;
  }

  // Find player with longest road (minimum 5)
  let longestLength = SETTLERS_CONSTANTS.LONGEST_ROAD_MIN - 1;
  let longestPlayerId: string | null = null;

  for (const player of state.players) {
    if (player.longestTubeLength > longestLength) {
      longestLength = player.longestTubeLength;
      longestPlayerId = player.id;
    }
  }

  // Update bonus VP
  if (longestPlayerId !== state.longestRoadHolder) {
    // Remove VP from old holder
    if (state.longestRoadHolder) {
      const oldHolder = state.players.find((p) => p.id === state.longestRoadHolder);
      if (oldHolder) {
        oldHolder.victoryPoints -= SETTLERS_CONSTANTS.LONGEST_ROAD_VP;
      }
    }

    // Add VP to new holder
    if (longestPlayerId) {
      const newHolder = state.players.find((p) => p.id === longestPlayerId);
      if (newHolder) {
        newHolder.victoryPoints += SETTLERS_CONSTANTS.LONGEST_ROAD_VP;
      }
    }

    state.longestRoadHolder = longestPlayerId;
  }
}

// =============================================================================
// Export Game Engine
// =============================================================================

export const gameEngine = {
  startGame,
  handleRollDice,
  handleBuild,
  handleMoveDustStorm,
  handleDiscard,
  handleEndTurn,
};
