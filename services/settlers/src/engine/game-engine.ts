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
  EdgeDirection,
} from "@commune/types";
import {
  EMPTY_RESOURCE_HAND,
  SETTLERS_PLAYER_COLORS,
  BUILDING_COSTS,
  SETTLERS_CONSTANTS,
  TERRAFORM_CONFIG,
} from "@commune/types";
import {
  sessionManager,
  type SettlersGameInstance,
} from "../sessions/session-manager";
import { generateBoard, getBoardByMapId } from "./board-generator";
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
} from "./dice";
import {
  validateOutpostPlacement,
  validateDomePlacement,
  validateTubePlacement,
  validateInitialTubePlacement,
} from "./placement-validator";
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
} from "./state-machine";
import {
  hexEquals,
  vertexEquals,
  edgeKey,
  getVerticesOfEdge,
  getEdgesAtVertex,
  normalizeEdge,
} from "./hex-math";
import { findPlayer } from "./helpers";
import { gameEventEmitter } from "../lib/event-emitter";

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
    return { success: false, error: "Game not found" };
  }

  if (!sessionManager.canStartGame(gameId)) {
    return {
      success: false,
      error: "Cannot start game - not all players ready or not enough players",
    };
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
      type: "temperature" as const,
      current: 0,
      max: TERRAFORM_CONFIG.temperature.max,
      contributions: {},
    },
    oxygen: {
      type: "oxygen" as const,
      current: 0,
      max: TERRAFORM_CONFIG.oxygen.max,
      contributions: {},
    },
    water: {
      type: "water" as const,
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
    status: "playing",
    phase: "setup_initial_placement",
    turn: 0,
    activePlayerId: turnOrder[0]!,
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
  lobby.status = "playing";
  instance.state = state;

  // Publish events
  await gameEventEmitter.emitGameStarted(lobby.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Dice Rolling
// =============================================================================

/**
 * Handle dice roll action
 */
export async function handleRollDice(
  gameId: string,
  playerId: string,
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: "Game not found" };
  }

  const { state } = instance;

  // Validate it's the player's turn and correct phase
  if (state.activePlayerId !== playerId) {
    return { success: false, error: "Not your turn" };
  }

  if (state.phase !== "roll_dice") {
    return { success: false, error: "Cannot roll dice in current phase" };
  }

  // Roll dice
  const dice = rollDice();
  const total = getDiceTotal(dice);
  state.lastDiceRoll = dice;

  // Record action
  sessionManager.recordTurnAction(gameId, {
    type: "roll_dice",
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
    state.phase = "trading";
  }

  // Publish events
  await gameEventEmitter.emitDiceRolled(
    state.serverId,
    gameId,
    dice,
    total,
    resourcesDistributed,
  );
  await gameEventEmitter.emitGameState(state.serverId, gameId, state);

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
  location: VertexCoord | EdgeCoord,
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: "Game not found" };
  }

  const { state } = instance;
  const isSetup = state.phase === "setup_initial_placement";

  // Validate it's the player's turn (unless special build)
  if (
    !isSetup &&
    state.phase !== "special_build" &&
    state.activePlayerId !== playerId
  ) {
    return { success: false, error: "Not your turn" };
  }

  // Validate phase allows building
  if (!isSetup && !canBuild(state.phase)) {
    return { success: false, error: "Cannot build in current phase" };
  }

  // Handle different structure types
  switch (structureType) {
    case "outpost":
      return handleBuildOutpost(
        instance,
        playerId,
        location as VertexCoord,
        isSetup,
      );
    case "dome":
      return handleBuildDome(instance, playerId, location as VertexCoord);
    case "tube":
      return handleBuildTube(
        instance,
        playerId,
        location as EdgeCoord,
        isSetup,
      );
    default:
      return { success: false, error: "Invalid structure type" };
  }
}

/**
 * Handle building an outpost
 */
async function handleBuildOutpost(
  instance: SettlersGameInstance,
  playerId: string,
  vertex: VertexCoord,
  isSetup: boolean,
): Promise<ActionResult> {
  const { state } = instance;
  if (!state) {
    return { success: false, error: "Game not started" };
  }

  // Validate placement
  const validation = validateOutpostPlacement(state, playerId, vertex, isSetup);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = findPlayer(state, playerId);
  if (!player) {
    return { success: false, error: "Player not found" };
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
    const playerOutposts = state.board.outposts.filter(
      (o) => o.ownerId === playerId,
    );
    if (playerOutposts.length === 2) {
      const startingResources = getSecondOutpostResources(state, playerId);
      addResources(player.resources, startingResources);
    }
  }

  // Record action
  sessionManager.recordTurnAction(instance.lobby.id, {
    type: "build",
    playerId,
    timestamp: Date.now(),
    data: { structureType: "outpost", vertex },
  });

  // Check for victory
  checkVictory(instance);

  // Publish events
  await gameEventEmitter.emitStructureBuilt(
    state.serverId,
    instance.lobby.id,
    playerId,
    "outpost",
    outpost,
  );
  await gameEventEmitter.emitGameState(
    state.serverId,
    instance.lobby.id,
    state,
  );

  return { success: true, state };
}

/**
 * Handle building a dome (upgrade from outpost)
 */
async function handleBuildDome(
  instance: SettlersGameInstance,
  playerId: string,
  vertex: VertexCoord,
): Promise<ActionResult> {
  const { state } = instance;
  if (!state) {
    return { success: false, error: "Game not started" };
  }

  // Validate placement
  const validation = validateDomePlacement(state, playerId, vertex);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: "Player not found" };
  }

  // Find and remove the outpost
  const outpostIndex = state.board.outposts.findIndex(
    (o) => o.ownerId === playerId && vertexEquals(o.vertex, vertex),
  );

  if (outpostIndex === -1) {
    return { success: false, error: "Outpost not found" };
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
    type: "build",
    playerId,
    timestamp: Date.now(),
    data: { structureType: "dome", vertex },
  });

  // Check for victory
  checkVictory(instance);

  // Publish events
  await gameEventEmitter.emitStructureBuilt(
    state.serverId,
    instance.lobby.id,
    playerId,
    "dome",
    dome,
  );
  await gameEventEmitter.emitGameState(
    state.serverId,
    instance.lobby.id,
    state,
  );

  return { success: true, state };
}

/**
 * Handle building a tube
 */
async function handleBuildTube(
  instance: SettlersGameInstance,
  playerId: string,
  edge: EdgeCoord,
  isSetup: boolean,
): Promise<ActionResult> {
  const { state } = instance;
  if (!state) {
    return { success: false, error: "Game not started" };
  }

  // Validate placement
  const validation = validateTubePlacement(state, playerId, edge, isSetup);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: "Player not found" };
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
    type: "build",
    playerId,
    timestamp: Date.now(),
    data: { structureType: "tube", edge },
  });

  // Check for victory
  checkVictory(instance);

  // Publish events
  await gameEventEmitter.emitStructureBuilt(
    state.serverId,
    instance.lobby.id,
    playerId,
    "tube",
    tube,
  );
  await gameEventEmitter.emitGameState(
    state.serverId,
    instance.lobby.id,
    state,
  );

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
  stealFromPlayerId?: string,
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: "Game not found" };
  }

  const { state } = instance;

  // Validate it's the player's turn and correct phase
  if (state.activePlayerId !== playerId) {
    return { success: false, error: "Not your turn" };
  }

  if (state.phase !== "dust_storm_move") {
    return { success: false, error: "Cannot move dust storm in current phase" };
  }

  // Validate target hex exists and isn't the current location
  const targetTile = state.board.hexes.find((h) =>
    hexEquals(h.coord, targetHex),
  );
  if (!targetTile) {
    return { success: false, error: "Invalid target hex" };
  }

  if (hexEquals(state.board.dustStorm.hex, targetHex)) {
    return { success: false, error: "Must move dust storm to a different hex" };
  }

  // Move dust storm
  const oldHex = state.board.hexes.find((h) =>
    hexEquals(h.coord, state.board.dustStorm.hex),
  );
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
  state.phase = "trading";

  // Publish events
  await gameEventEmitter.emitDustStormMoved(
    state.serverId,
    gameId,
    targetHex,
    stealFromPlayerId || null,
    stolenResource,
  );
  await gameEventEmitter.emitPhaseChanged(state.serverId, gameId, state.phase);
  await gameEventEmitter.emitGameState(state.serverId, gameId, state);

  return { success: true, state };
}

/**
 * Handle discard action (when rolled 7)
 */
export async function handleDiscard(
  gameId: string,
  playerId: string,
  resources: Partial<SettlersResourceHand>,
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: "Game not found" };
  }

  const { state } = instance;

  if (state.phase !== "dust_storm_discard") {
    return { success: false, error: "Not in discard phase" };
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { success: false, error: "Player not found" };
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
    state.phase = "dust_storm_move";
    await gameEventEmitter.emitPhaseChanged(
      state.serverId,
      gameId,
      state.phase,
    );
  }

  await gameEventEmitter.emitGameState(state.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Turn Management
// =============================================================================

/**
 * Handle end turn action
 */
export async function handleEndTurn(
  gameId: string,
  playerId: string,
): Promise<ActionResult> {
  const instance = sessionManager.getGame(gameId);
  if (!instance?.state) {
    return { success: false, error: "Game not found" };
  }

  const { state } = instance;

  // Validate it's the player's turn
  if (state.activePlayerId !== playerId) {
    return { success: false, error: "Not your turn" };
  }

  // Validate phase allows ending turn
  if (!canTransitionTo(state.phase, "turn_end")) {
    return { success: false, error: "Cannot end turn in current phase" };
  }

  // Clear any pending trade
  state.currentTrade = null;
  sessionManager.setPendingTrade(gameId, null);

  // Advance to next player
  const previousPlayerId = state.activePlayerId;
  const nextPlayerId = getNextPlayer(state);
  state.activePlayerId = nextPlayerId;
  state.turn += 1;
  state.phase = "roll_dice";
  state.lastDiceRoll = null;

  // Clear turn actions
  sessionManager.clearTurnActions(gameId);

  // Publish events
  await gameEventEmitter.emitTurnEnded(
    state.serverId,
    gameId,
    previousPlayerId,
    nextPlayerId,
    state.turn,
  );
  await gameEventEmitter.emitPhaseChanged(state.serverId, gameId, state.phase);
  await gameEventEmitter.emitGameState(state.serverId, gameId, state);

  return { success: true, state };
}

// =============================================================================
// Setup Phase
// =============================================================================

/**
 * Advance the setup phase to the next player
 */
async function advanceSetupPhase(
  instance: SettlersGameInstance,
): Promise<void> {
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
    state.phase = "roll_dice";
    state.turn = 1;
    state.activePlayerId = state.turnOrder[0]!;

    await gameEventEmitter.emitPhaseChanged(
      state.serverId,
      instance.lobby.id,
      state.phase,
    );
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
      state.status = "ended";
      state.phase = "game_over";
      state.winnerId = player.id;

      // Calculate final scores
      const finalScores: Record<
        string,
        { visible: number; hidden: number; total: number }
      > = {};
      for (const p of state.players) {
        finalScores[p.id] = {
          visible: p.victoryPoints,
          hidden: p.hiddenVictoryPoints,
          total: p.victoryPoints + p.hiddenVictoryPoints,
        };
      }

      // Publish victory (async, fire and forget)
      gameEventEmitter.emitVictory(
        state.serverId,
        instance.lobby.id,
        player.id,
        finalScores,
      );
      return;
    }
  }
}

/**
 * Calculate the longest connected road length for a player.
 * Uses DFS to trace all connected paths starting from each tube.
 */
function calculateLongestRoad(
  state: SettlersGameState,
  playerId: string,
): number {
  const playerTubes = state.board.tubes.filter((t) => t.ownerId === playerId);
  if (playerTubes.length === 0) return 0;

  // Build a map of normalized edge keys to tubes
  const tubeByEdgeKey = new Map<string, Tube>();
  for (const tube of playerTubes) {
    const normalizedEdge = normalizeEdge(tube.edge);
    tubeByEdgeKey.set(edgeKey(normalizedEdge), tube);
  }

  // Build adjacency: for each tube, find which other tubes share a vertex
  const adjacency = new Map<string, Set<string>>();
  for (const tube of playerTubes) {
    const normalizedEdge = normalizeEdge(tube.edge);
    const key = edgeKey(normalizedEdge);
    if (!adjacency.has(key)) {
      adjacency.set(key, new Set());
    }

    // Get the two vertices of this edge
    const vertices = getVerticesOfEdge(tube.edge);

    // For each vertex, find edges connected to it
    for (const vertex of vertices) {
      // Check if this vertex is blocked by another player's settlement/city
      const blockedBySettlement = isVertexBlockedByOpponent(
        state,
        vertex,
        playerId,
      );
      if (blockedBySettlement) continue;

      // Get all edges at this vertex
      const connectedEdges = getEdgesAtVertex(vertex);

      // Check each connected edge
      for (const connectedEdge of connectedEdges) {
        const normalizedConnected = normalizeEdge(connectedEdge);
        const connectedKey = edgeKey(normalizedConnected);

        // Skip self and non-owned tubes
        if (connectedKey === key) continue;
        if (!tubeByEdgeKey.has(connectedKey)) continue;

        adjacency.get(key)!.add(connectedKey);
      }
    }
  }

  // DFS to find longest path
  let maxLength = 0;

  function dfs(current: string, visited: Set<string>, length: number): void {
    maxLength = Math.max(maxLength, length);

    const neighbors = adjacency.get(current);
    if (!neighbors) return;

    for (const neighbor of neighbors) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        dfs(neighbor, visited, length + 1);
        visited.delete(neighbor);
      }
    }
  }

  // Start DFS from each tube
  for (const tube of playerTubes) {
    const normalizedEdge = normalizeEdge(tube.edge);
    const startKey = edgeKey(normalizedEdge);
    const visited = new Set<string>([startKey]);
    dfs(startKey, visited, 1);
  }

  return maxLength;
}

/**
 * Check if a vertex is blocked by an opponent's outpost or dome.
 * In Catan, opponent settlements break the road.
 */
function isVertexBlockedByOpponent(
  state: SettlersGameState,
  vertex: VertexCoord,
  playerId: string,
): boolean {
  // Check outposts
  for (const outpost of state.board.outposts) {
    if (outpost.ownerId !== playerId && vertexEquals(outpost.vertex, vertex)) {
      return true;
    }
  }

  // Check domes
  for (const dome of state.board.domes) {
    if (dome.ownerId !== playerId && vertexEquals(dome.vertex, vertex)) {
      return true;
    }
  }

  return false;
}

/**
 * Update longest road tracking
 */
function updateLongestRoad(state: SettlersGameState): void {
  // Calculate longest road for each player using proper path tracing
  for (const player of state.players) {
    player.longestTubeLength = calculateLongestRoad(state, player.id);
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
      const oldHolder = state.players.find(
        (p) => p.id === state.longestRoadHolder,
      );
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
