// Placement Validator for Settlers of Mars
// Validates structure placement according to game rules

import type {
  SettlersGameState,
  SettlersBoardState,
  SettlersStructureType,
  VertexCoord,
  EdgeCoord,
  HexCoord,
  Outpost,
  Dome,
  Tube,
} from '@commune/types';
import { BUILDING_COSTS, SETTLERS_CONSTANTS } from '@commune/types';
import {
  vertexEquals,
  edgeEquals,
  normalizeVertex,
  normalizeEdge,
  getAdjacentVertices,
  getVerticesOfEdge,
  getEdgesAtVertex,
  getHexesAtVertex,
  hexKey,
  vertexKey,
  edgeKey,
} from './hex-math';
import { hasResources } from './dice';

// =============================================================================
// Types
// =============================================================================

export interface PlacementResult {
  valid: boolean;
  error?: string;
}

// =============================================================================
// Vertex Validation (Outposts and Domes)
// =============================================================================

/**
 * Check if a vertex is on the board (touches at least one hex)
 */
function isVertexOnBoard(board: SettlersBoardState, vertex: VertexCoord): boolean {
  const hexSet = new Set(board.hexes.map((h) => hexKey(h.coord)));
  const touchingHexes = getHexesAtVertex(vertex);
  return touchingHexes.some((h) => hexSet.has(hexKey(h)));
}

/**
 * Check if a vertex already has a structure
 */
function getStructureAtVertex(
  board: SettlersBoardState,
  vertex: VertexCoord
): Outpost | Dome | null {
  // Check outposts
  for (const outpost of board.outposts) {
    if (vertexEquals(outpost.vertex, vertex)) {
      return outpost;
    }
  }

  // Check domes
  for (const dome of board.domes) {
    if (vertexEquals(dome.vertex, vertex)) {
      return dome;
    }
  }

  return null;
}

/**
 * Check if any adjacent vertex has a structure (distance rule)
 */
function hasAdjacentStructure(board: SettlersBoardState, vertex: VertexCoord): boolean {
  const adjacentVertices = getAdjacentVertices(vertex);

  for (const adjVertex of adjacentVertices) {
    if (getStructureAtVertex(board, adjVertex)) {
      return true;
    }
  }

  return false;
}

/**
 * Check if vertex is connected to player's tube network
 */
function isConnectedToNetwork(
  board: SettlersBoardState,
  vertex: VertexCoord,
  playerId: string
): boolean {
  // Check if any edge touching this vertex has a tube owned by this player
  const edges = getEdgesAtVertex(vertex);

  for (const edge of edges) {
    for (const tube of board.tubes) {
      if (tube.ownerId === playerId && edgeEquals(tube.edge, edge)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Check if player has an outpost at this vertex (for dome upgrade)
 */
function getPlayerOutpostAtVertex(
  board: SettlersBoardState,
  vertex: VertexCoord,
  playerId: string
): Outpost | null {
  for (const outpost of board.outposts) {
    if (outpost.ownerId === playerId && vertexEquals(outpost.vertex, vertex)) {
      return outpost;
    }
  }
  return null;
}

// =============================================================================
// Edge Validation (Tubes)
// =============================================================================

/**
 * Check if an edge is on the board (both hexes exist)
 */
function isEdgeOnBoard(board: SettlersBoardState, edge: EdgeCoord): boolean {
  const hexSet = new Set(board.hexes.map((h) => hexKey(h.coord)));
  // Edge is on board if the hex it's associated with is on board
  return hexSet.has(hexKey(edge.hex));
}

/**
 * Check if an edge already has a tube
 */
function getTubeAtEdge(board: SettlersBoardState, edge: EdgeCoord): Tube | null {
  for (const tube of board.tubes) {
    if (edgeEquals(tube.edge, edge)) {
      return tube;
    }
  }
  return null;
}

/**
 * Check if tube connects to player's existing network (structure or tube)
 */
function tubeConnectsToNetwork(
  board: SettlersBoardState,
  edge: EdgeCoord,
  playerId: string
): boolean {
  const [vertex1, vertex2] = getVerticesOfEdge(edge);

  // Check if either vertex has player's structure
  for (const v of [vertex1, vertex2]) {
    const structure = getStructureAtVertex(board, v);
    if (structure && structure.ownerId === playerId) {
      return true;
    }

    // Check if vertex is connected to another of player's tubes
    const edges = getEdgesAtVertex(v);
    for (const e of edges) {
      // Skip the edge we're trying to place
      if (edgeEquals(e, edge)) continue;

      for (const tube of board.tubes) {
        if (tube.ownerId === playerId && edgeEquals(tube.edge, e)) {
          return true;
        }
      }
    }
  }

  return false;
}

// =============================================================================
// Count Structures
// =============================================================================

/**
 * Count structures owned by a player
 */
function countPlayerStructures(
  board: SettlersBoardState,
  playerId: string
): { outposts: number; domes: number; tubes: number } {
  return {
    outposts: board.outposts.filter((o) => o.ownerId === playerId).length,
    domes: board.domes.filter((d) => d.ownerId === playerId).length,
    tubes: board.tubes.filter((t) => t.ownerId === playerId).length,
  };
}

// =============================================================================
// Main Validation Functions
// =============================================================================

/**
 * Validate outpost placement
 */
export function validateOutpostPlacement(
  state: SettlersGameState,
  playerId: string,
  vertex: VertexCoord,
  isInitialPlacement: boolean = false
): PlacementResult {
  const { board } = state;
  const player = state.players.find((p) => p.id === playerId);

  if (!player) {
    return { valid: false, error: 'Player not found' };
  }

  // Check if vertex is on the board
  if (!isVertexOnBoard(board, vertex)) {
    return { valid: false, error: 'Location is not on the board' };
  }

  // Check if vertex already has a structure
  if (getStructureAtVertex(board, vertex)) {
    return { valid: false, error: 'Location already has a structure' };
  }

  // Check distance rule (no adjacent structures)
  if (hasAdjacentStructure(board, vertex)) {
    return { valid: false, error: 'Too close to another structure' };
  }

  // Check structure limit
  const counts = countPlayerStructures(board, playerId);
  if (counts.outposts >= SETTLERS_CONSTANTS.MAX_OUTPOSTS) {
    return { valid: false, error: 'Maximum outposts reached' };
  }

  if (!isInitialPlacement) {
    // Must be connected to tube network
    if (!isConnectedToNetwork(board, vertex, playerId)) {
      return { valid: false, error: 'Must be connected to your tube network' };
    }

    // Check resources
    if (!hasResources(player.resources, BUILDING_COSTS.outpost)) {
      return { valid: false, error: 'Insufficient resources' };
    }
  }

  return { valid: true };
}

/**
 * Validate dome placement (upgrade from outpost)
 */
export function validateDomePlacement(
  state: SettlersGameState,
  playerId: string,
  vertex: VertexCoord
): PlacementResult {
  const { board } = state;
  const player = state.players.find((p) => p.id === playerId);

  if (!player) {
    return { valid: false, error: 'Player not found' };
  }

  // Check if player has an outpost at this location
  const outpost = getPlayerOutpostAtVertex(board, vertex, playerId);
  if (!outpost) {
    return { valid: false, error: 'Must upgrade an existing outpost' };
  }

  // Check structure limit
  const counts = countPlayerStructures(board, playerId);
  if (counts.domes >= SETTLERS_CONSTANTS.MAX_DOMES) {
    return { valid: false, error: 'Maximum domes reached' };
  }

  // Check resources
  if (!hasResources(player.resources, BUILDING_COSTS.dome)) {
    return { valid: false, error: 'Insufficient resources' };
  }

  return { valid: true };
}

/**
 * Validate tube placement
 */
export function validateTubePlacement(
  state: SettlersGameState,
  playerId: string,
  edge: EdgeCoord,
  isInitialPlacement: boolean = false
): PlacementResult {
  const { board } = state;
  const player = state.players.find((p) => p.id === playerId);

  if (!player) {
    return { valid: false, error: 'Player not found' };
  }

  // Check if edge is on the board
  if (!isEdgeOnBoard(board, edge)) {
    return { valid: false, error: 'Location is not on the board' };
  }

  // Check if edge already has a tube
  if (getTubeAtEdge(board, edge)) {
    return { valid: false, error: 'Location already has a tube' };
  }

  // Check structure limit
  const counts = countPlayerStructures(board, playerId);
  if (counts.tubes >= SETTLERS_CONSTANTS.MAX_TUBES) {
    return { valid: false, error: 'Maximum tubes reached' };
  }

  if (!isInitialPlacement) {
    // Must connect to existing network
    if (!tubeConnectsToNetwork(board, edge, playerId)) {
      return { valid: false, error: 'Must connect to your existing network' };
    }

    // Check resources
    if (!hasResources(player.resources, BUILDING_COSTS.tube)) {
      return { valid: false, error: 'Insufficient resources' };
    }
  }

  return { valid: true };
}

/**
 * Validate initial placement tube (must connect to just-placed outpost)
 */
export function validateInitialTubePlacement(
  board: SettlersBoardState,
  playerId: string,
  outpostVertex: VertexCoord,
  edge: EdgeCoord
): PlacementResult {
  // Check if edge is on the board
  if (!isEdgeOnBoard(board, edge)) {
    return { valid: false, error: 'Location is not on the board' };
  }

  // Check if edge already has a tube
  if (getTubeAtEdge(board, edge)) {
    return { valid: false, error: 'Location already has a tube' };
  }

  // Tube must connect to the just-placed outpost
  const [v1, v2] = getVerticesOfEdge(edge);
  if (!vertexEquals(v1, outpostVertex) && !vertexEquals(v2, outpostVertex)) {
    return { valid: false, error: 'Tube must connect to your outpost' };
  }

  return { valid: true };
}

// =============================================================================
// Available Placements
// =============================================================================

/**
 * Get all valid vertex locations for outpost placement
 */
export function getValidOutpostLocations(
  state: SettlersGameState,
  playerId: string,
  isInitialPlacement: boolean = false
): VertexCoord[] {
  const validLocations: VertexCoord[] = [];
  const { board } = state;

  // Get all vertices on the board
  const allVertices = new Set<string>();

  for (const hex of board.hexes) {
    const directions = ['N', 'NE', 'SE', 'S', 'SW', 'NW'] as const;
    for (const dir of directions) {
      const vertex: VertexCoord = { hex: hex.coord, direction: dir };
      const normalized = normalizeVertex(vertex);
      const key = vertexKey(normalized);

      if (!allVertices.has(key)) {
        allVertices.add(key);

        const result = validateOutpostPlacement(state, playerId, normalized, isInitialPlacement);
        if (result.valid) {
          validLocations.push(normalized);
        }
      }
    }
  }

  return validLocations;
}

/**
 * Get all valid edge locations for tube placement
 */
export function getValidTubeLocations(
  state: SettlersGameState,
  playerId: string,
  isInitialPlacement: boolean = false
): EdgeCoord[] {
  const validLocations: EdgeCoord[] = [];
  const { board } = state;

  // Get all edges on the board
  const allEdges = new Set<string>();

  for (const hex of board.hexes) {
    const directions = ['NE', 'E', 'SE', 'SW', 'W', 'NW'] as const;
    for (const dir of directions) {
      const edge: EdgeCoord = { hex: hex.coord, direction: dir };
      const normalized = normalizeEdge(edge);
      const key = edgeKey(normalized);

      if (!allEdges.has(key)) {
        allEdges.add(key);

        const result = validateTubePlacement(state, playerId, normalized, isInitialPlacement);
        if (result.valid) {
          validLocations.push(normalized);
        }
      }
    }
  }

  return validLocations;
}

/**
 * Get all valid vertex locations for dome placement (upgrade)
 */
export function getValidDomeLocations(
  state: SettlersGameState,
  playerId: string
): VertexCoord[] {
  const validLocations: VertexCoord[] = [];
  const { board } = state;

  // Domes can only be placed where player has outposts
  for (const outpost of board.outposts) {
    if (outpost.ownerId === playerId) {
      const result = validateDomePlacement(state, playerId, outpost.vertex);
      if (result.valid) {
        validLocations.push(outpost.vertex);
      }
    }
  }

  return validLocations;
}
