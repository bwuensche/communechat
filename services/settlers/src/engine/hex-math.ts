// Hex Math Utilities for Settlers of Mars
// Uses axial coordinate system (q, r)

import type {
  HexCoord,
  VertexCoord,
  EdgeCoord,
  VertexDirection,
  EdgeDirection,
} from "@commune/types";

// =============================================================================
// Hex Coordinate Utilities
// =============================================================================

/**
 * Convert axial coordinates to cube coordinates
 */
export function axialToCube(hex: HexCoord): {
  x: number;
  y: number;
  z: number;
} {
  return {
    x: hex.q,
    z: hex.r,
    y: -hex.q - hex.r,
  };
}

/**
 * Convert cube coordinates to axial coordinates
 */
export function cubeToAxial(cube: {
  x: number;
  y: number;
  z: number;
}): HexCoord {
  return { q: cube.x, r: cube.z };
}

/**
 * Get the distance between two hexes
 */
export function hexDistance(a: HexCoord, b: HexCoord): number {
  const ac = axialToCube(a);
  const bc = axialToCube(b);
  return Math.max(
    Math.abs(ac.x - bc.x),
    Math.abs(ac.y - bc.y),
    Math.abs(ac.z - bc.z),
  );
}

/**
 * Check if two hex coordinates are equal
 */
export function hexEquals(a: HexCoord, b: HexCoord): boolean {
  return a.q === b.q && a.r === b.r;
}

/**
 * Get hex key for use in maps/sets
 */
export function hexKey(hex: HexCoord): string {
  return `${hex.q},${hex.r}`;
}

/**
 * Parse hex key back to coordinates
 */
export function parseHexKey(key: string): HexCoord {
  const parts = key.split(",").map(Number);
  return { q: parts[0]!, r: parts[1]! };
}

// =============================================================================
// Neighbor Directions
// =============================================================================

/**
 * Axial direction vectors for the 6 neighboring hexes
 */
export const HEX_DIRECTIONS: Record<EdgeDirection, HexCoord> = {
  NE: { q: 1, r: -1 },
  E: { q: 1, r: 0 },
  SE: { q: 0, r: 1 },
  SW: { q: -1, r: 1 },
  W: { q: -1, r: 0 },
  NW: { q: 0, r: -1 },
};

/**
 * Get neighboring hex in a direction
 */
export function getNeighbor(hex: HexCoord, direction: EdgeDirection): HexCoord {
  const dir = HEX_DIRECTIONS[direction];
  return { q: hex.q + dir.q, r: hex.r + dir.r };
}

/**
 * Get all 6 neighboring hexes
 */
export function getNeighbors(hex: HexCoord): HexCoord[] {
  return Object.values(HEX_DIRECTIONS).map((dir) => ({
    q: hex.q + dir.q,
    r: hex.r + dir.r,
  }));
}

// =============================================================================
// Vertex Utilities
// =============================================================================

/**
 * Get vertex key for use in maps/sets
 */
export function vertexKey(vertex: VertexCoord): string {
  return `${vertex.hex.q},${vertex.hex.r}:${vertex.direction}`;
}

/**
 * Check if two vertex coordinates are equal (accounting for shared vertices)
 */
export function vertexEquals(a: VertexCoord, b: VertexCoord): boolean {
  const normA = normalizeVertex(a);
  const normB = normalizeVertex(b);
  return (
    normA.hex.q === normB.hex.q &&
    normA.hex.r === normB.hex.r &&
    normA.direction === normB.direction
  );
}

/**
 * Normalize a vertex to its canonical representation.
 * Each vertex is shared by 3 hexes, so we pick a canonical hex.
 */
export function normalizeVertex(vertex: VertexCoord): VertexCoord {
  // We use the convention that vertices are stored relative to the
  // hex that has them in N or S position (top or bottom of hex)
  const { hex, direction } = vertex;

  switch (direction) {
    case "N":
    case "S":
      // Already canonical
      return vertex;
    case "NE":
      // Same as N of the E neighbor
      return { hex: getNeighbor(hex, "E"), direction: "NW" };
    case "SE":
      // Same as S of the E neighbor
      return { hex: getNeighbor(hex, "E"), direction: "SW" };
    case "SW":
      // Same as S of the W neighbor's SE direction -> normalize to S
      return { hex: getNeighbor(hex, "SW"), direction: "N" };
    case "NW":
      // Same as N of the W neighbor's NE direction -> normalize to N
      return { hex: getNeighbor(hex, "NW"), direction: "S" };
    default:
      return vertex;
  }
}

/**
 * Get the 3 hexes that touch a vertex
 */
export function getHexesAtVertex(vertex: VertexCoord): HexCoord[] {
  const { hex, direction } = vertex;

  switch (direction) {
    case "N":
      return [hex, getNeighbor(hex, "NW"), getNeighbor(hex, "NE")];
    case "NE":
      return [hex, getNeighbor(hex, "NE"), getNeighbor(hex, "E")];
    case "SE":
      return [hex, getNeighbor(hex, "E"), getNeighbor(hex, "SE")];
    case "S":
      return [hex, getNeighbor(hex, "SE"), getNeighbor(hex, "SW")];
    case "SW":
      return [hex, getNeighbor(hex, "SW"), getNeighbor(hex, "W")];
    case "NW":
      return [hex, getNeighbor(hex, "W"), getNeighbor(hex, "NW")];
    default:
      return [hex];
  }
}

/**
 * Get the 3 adjacent vertices to a vertex (for checking settlement distance rule)
 */
export function getAdjacentVertices(vertex: VertexCoord): VertexCoord[] {
  const { hex, direction } = vertex;

  // Each vertex connects to 3 other vertices via edges
  switch (direction) {
    case "N":
      return [
        { hex, direction: "NW" },
        { hex, direction: "NE" },
        { hex: getNeighbor(hex, "NW"), direction: "NE" },
      ];
    case "NE":
      return [
        { hex, direction: "N" },
        { hex, direction: "SE" },
        { hex: getNeighbor(hex, "E"), direction: "N" },
      ];
    case "SE":
      return [
        { hex, direction: "NE" },
        { hex, direction: "S" },
        { hex: getNeighbor(hex, "E"), direction: "S" },
      ];
    case "S":
      return [
        { hex, direction: "SE" },
        { hex, direction: "SW" },
        { hex: getNeighbor(hex, "SE"), direction: "SW" },
      ];
    case "SW":
      return [
        { hex, direction: "S" },
        { hex, direction: "NW" },
        { hex: getNeighbor(hex, "W"), direction: "S" },
      ];
    case "NW":
      return [
        { hex, direction: "SW" },
        { hex, direction: "N" },
        { hex: getNeighbor(hex, "W"), direction: "N" },
      ];
    default:
      return [];
  }
}

// =============================================================================
// Edge Utilities
// =============================================================================

/**
 * Get edge key for use in maps/sets
 */
export function edgeKey(edge: EdgeCoord): string {
  return `${edge.hex.q},${edge.hex.r}:${edge.direction}`;
}

/**
 * Check if two edge coordinates are equal (accounting for shared edges)
 */
export function edgeEquals(a: EdgeCoord, b: EdgeCoord): boolean {
  const normA = normalizeEdge(a);
  const normB = normalizeEdge(b);
  return (
    normA.hex.q === normB.hex.q &&
    normA.hex.r === normB.hex.r &&
    normA.direction === normB.direction
  );
}

/**
 * Normalize an edge to its canonical representation.
 * Each edge is shared by 2 hexes, so we pick a canonical hex.
 */
export function normalizeEdge(edge: EdgeCoord): EdgeCoord {
  const { hex, direction } = edge;

  // Use convention: edges are stored with NE, E, SE directions only
  switch (direction) {
    case "NE":
    case "E":
    case "SE":
      return edge;
    case "SW":
      // Same as NE of SW neighbor
      return { hex: getNeighbor(hex, "SW"), direction: "NE" };
    case "W":
      // Same as E of W neighbor
      return { hex: getNeighbor(hex, "W"), direction: "E" };
    case "NW":
      // Same as SE of NW neighbor
      return { hex: getNeighbor(hex, "NW"), direction: "SE" };
    default:
      return edge;
  }
}

/**
 * Get the 2 vertices at the ends of an edge
 */
export function getVerticesOfEdge(edge: EdgeCoord): [VertexCoord, VertexCoord] {
  const { hex, direction } = edge;

  switch (direction) {
    case "NE":
      return [
        { hex, direction: "N" },
        { hex, direction: "NE" },
      ];
    case "E":
      return [
        { hex, direction: "NE" },
        { hex, direction: "SE" },
      ];
    case "SE":
      return [
        { hex, direction: "SE" },
        { hex, direction: "S" },
      ];
    case "SW":
      return [
        { hex, direction: "S" },
        { hex, direction: "SW" },
      ];
    case "W":
      return [
        { hex, direction: "SW" },
        { hex, direction: "NW" },
      ];
    case "NW":
      return [
        { hex, direction: "NW" },
        { hex, direction: "N" },
      ];
    default:
      throw new Error(`Invalid edge direction: ${direction}`);
  }
}

/**
 * Get the edges connected to a vertex
 */
export function getEdgesAtVertex(vertex: VertexCoord): EdgeCoord[] {
  const { hex, direction } = vertex;

  switch (direction) {
    case "N":
      return [
        { hex, direction: "NE" },
        { hex, direction: "NW" },
        { hex: getNeighbor(hex, "NW"), direction: "E" },
      ];
    case "NE":
      return [
        { hex, direction: "NE" },
        { hex, direction: "E" },
        { hex: getNeighbor(hex, "NE"), direction: "SE" },
      ];
    case "SE":
      return [
        { hex, direction: "E" },
        { hex, direction: "SE" },
        { hex: getNeighbor(hex, "E"), direction: "SW" },
      ];
    case "S":
      return [
        { hex, direction: "SE" },
        { hex, direction: "SW" },
        { hex: getNeighbor(hex, "SE"), direction: "W" },
      ];
    case "SW":
      return [
        { hex, direction: "SW" },
        { hex, direction: "W" },
        { hex: getNeighbor(hex, "SW"), direction: "NW" },
      ];
    case "NW":
      return [
        { hex, direction: "W" },
        { hex, direction: "NW" },
        { hex: getNeighbor(hex, "W"), direction: "NE" },
      ];
    default:
      return [];
  }
}

// =============================================================================
// Board Layout Utilities
// =============================================================================

/**
 * Generate hex coordinates for a standard Catan-style board
 * Returns coordinates for a hexagonal grid with the given radius
 */
export function generateHexGrid(radius: number): HexCoord[] {
  const hexes: HexCoord[] = [];

  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      hexes.push({ q, r });
    }
  }

  return hexes;
}

/**
 * Get all valid vertex positions on a hex grid
 */
export function getAllVertices(hexes: HexCoord[]): VertexCoord[] {
  const hexSet = new Set(hexes.map(hexKey));
  const vertexSet = new Set<string>();
  const vertices: VertexCoord[] = [];

  const directions: VertexDirection[] = ["N", "NE", "SE", "S", "SW", "NW"];

  for (const hex of hexes) {
    for (const dir of directions) {
      const vertex: VertexCoord = { hex, direction: dir };
      const normalized = normalizeVertex(vertex);
      const key = vertexKey(normalized);

      // Only include vertices where all touching hexes are on the board
      const touchingHexes = getHexesAtVertex(vertex);
      const allOnBoard = touchingHexes.every((h) => hexSet.has(hexKey(h)));

      if (!vertexSet.has(key) && allOnBoard) {
        vertexSet.add(key);
        vertices.push(normalized);
      }
    }
  }

  return vertices;
}

/**
 * Get all valid edge positions on a hex grid
 */
export function getAllEdges(hexes: HexCoord[]): EdgeCoord[] {
  const hexSet = new Set(hexes.map(hexKey));
  const edgeSet = new Set<string>();
  const edges: EdgeCoord[] = [];

  const directions: EdgeDirection[] = ["NE", "E", "SE", "SW", "W", "NW"];

  for (const hex of hexes) {
    for (const dir of directions) {
      const edge: EdgeCoord = { hex, direction: dir };
      const normalized = normalizeEdge(edge);
      const key = edgeKey(normalized);

      // Only include edges where both hexes are on the board
      const neighbor = getNeighbor(hex, dir);
      const neighborOnBoard = hexSet.has(hexKey(neighbor));

      if (!edgeSet.has(key) && neighborOnBoard) {
        edgeSet.add(key);
        edges.push(normalized);
      }
    }
  }

  return edges;
}

// =============================================================================
// Pixel Conversion (for rendering)
// =============================================================================

/**
 * Hex size constants
 */
export const HEX_SIZE = 60; // Radius of hex (center to vertex)

/**
 * Convert hex coordinates to pixel position (pointy-top orientation)
 */
export function hexToPixel(
  hex: HexCoord,
  size: number = HEX_SIZE,
): { x: number; y: number } {
  const x = size * (Math.sqrt(3) * hex.q + (Math.sqrt(3) / 2) * hex.r);
  const y = size * ((3 / 2) * hex.r);
  return { x, y };
}

/**
 * Convert pixel position to hex coordinates (rounded)
 */
export function pixelToHex(
  x: number,
  y: number,
  size: number = HEX_SIZE,
): HexCoord {
  const q = ((Math.sqrt(3) / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  return roundHex({ q, r });
}

/**
 * Round fractional hex coordinates to nearest hex
 */
export function roundHex(hex: HexCoord): HexCoord {
  const cube = axialToCube(hex);

  let rx = Math.round(cube.x);
  let ry = Math.round(cube.y);
  let rz = Math.round(cube.z);

  const xDiff = Math.abs(rx - cube.x);
  const yDiff = Math.abs(ry - cube.y);
  const zDiff = Math.abs(rz - cube.z);

  if (xDiff > yDiff && xDiff > zDiff) {
    rx = -ry - rz;
  } else if (yDiff > zDiff) {
    ry = -rx - rz;
  } else {
    rz = -rx - ry;
  }

  return cubeToAxial({ x: rx, y: ry, z: rz });
}
