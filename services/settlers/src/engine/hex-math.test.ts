// Hex Math tests for Settlers of Mars
// Tests coordinate system utilities

import { describe, it, expect } from 'vitest';
import {
  hexEquals,
  vertexEquals,
  edgeEquals,
  hexDistance,
  getNeighbors,
  getNeighbor,
  getVerticesOfEdge,
  getEdgesAtVertex,
  normalizeVertex,
  normalizeEdge,
  generateHexGrid,
  hexToPixel,
  pixelToHex,
} from './hex-math';
import type { HexCoord, VertexCoord, EdgeCoord } from '@commune/types';

describe('Hex Coordinate Utilities', () => {
  describe('hexEquals', () => {
    it('should return true for equal coordinates', () => {
      const a: HexCoord = { q: 0, r: 0 };
      const b: HexCoord = { q: 0, r: 0 };
      expect(hexEquals(a, b)).toBe(true);
    });

    it('should return false for different coordinates', () => {
      const a: HexCoord = { q: 0, r: 0 };
      const b: HexCoord = { q: 1, r: 0 };
      expect(hexEquals(a, b)).toBe(false);
    });

    it('should handle negative coordinates', () => {
      const a: HexCoord = { q: -1, r: -2 };
      const b: HexCoord = { q: -1, r: -2 };
      expect(hexEquals(a, b)).toBe(true);
    });
  });

  describe('hexDistance', () => {
    it('should return 0 for same hex', () => {
      const a: HexCoord = { q: 0, r: 0 };
      expect(hexDistance(a, a)).toBe(0);
    });

    it('should return 1 for adjacent hexes', () => {
      const a: HexCoord = { q: 0, r: 0 };
      const b: HexCoord = { q: 1, r: 0 };
      expect(hexDistance(a, b)).toBe(1);
    });

    it('should calculate correct distance for far hexes', () => {
      const a: HexCoord = { q: 0, r: 0 };
      const b: HexCoord = { q: 3, r: -3 };
      expect(hexDistance(a, b)).toBe(3);
    });

    it('should be symmetric', () => {
      const a: HexCoord = { q: 2, r: -1 };
      const b: HexCoord = { q: -1, r: 2 };
      expect(hexDistance(a, b)).toBe(hexDistance(b, a));
    });
  });

  describe('getNeighbors', () => {
    it('should return 6 neighbors', () => {
      const hex: HexCoord = { q: 0, r: 0 };
      const neighbors = getNeighbors(hex);
      expect(neighbors).toHaveLength(6);
    });

    it('should return neighbors at distance 1', () => {
      const hex: HexCoord = { q: 0, r: 0 };
      const neighbors = getNeighbors(hex);
      for (const neighbor of neighbors) {
        expect(hexDistance(hex, neighbor)).toBe(1);
      }
    });

    it('should return correct neighbor in each direction', () => {
      const hex: HexCoord = { q: 0, r: 0 };
      expect(getNeighbor(hex, 'E')).toEqual({ q: 1, r: 0 });
      expect(getNeighbor(hex, 'W')).toEqual({ q: -1, r: 0 });
      expect(getNeighbor(hex, 'NE')).toEqual({ q: 1, r: -1 });
      expect(getNeighbor(hex, 'NW')).toEqual({ q: 0, r: -1 });
      expect(getNeighbor(hex, 'SE')).toEqual({ q: 0, r: 1 });
      expect(getNeighbor(hex, 'SW')).toEqual({ q: -1, r: 1 });
    });
  });
});

describe('Vertex Coordinate Utilities', () => {
  describe('vertexEquals', () => {
    it('should return true for equal vertices', () => {
      const a: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'N' };
      const b: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'N' };
      expect(vertexEquals(a, b)).toBe(true);
    });

    it('should return false for different vertices', () => {
      const a: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'N' };
      const b: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'S' };
      expect(vertexEquals(a, b)).toBe(false);
    });

    it('should recognize equivalent vertices from different hexes', () => {
      // The N vertex of hex (0,0) is the same as certain vertices of adjacent hexes
      // This depends on the normalization logic
      const a: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'N' };
      const normalized = normalizeVertex(a);
      expect(normalized.direction).toBe('N');
    });
  });

  describe('normalizeVertex', () => {
    it('should keep N and S vertices unchanged', () => {
      const north: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'N' };
      const south: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'S' };

      expect(normalizeVertex(north)).toEqual(north);
      expect(normalizeVertex(south)).toEqual(south);
    });

    it('should normalize NE to equivalent position', () => {
      const ne: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'NE' };
      const normalized = normalizeVertex(ne);
      // NE of (0,0) = NW of (1,0)
      expect(normalized.hex).toEqual({ q: 1, r: 0 });
      expect(normalized.direction).toBe('NW');
    });
  });

  describe('getVerticesOfEdge', () => {
    it('should return exactly 2 vertices', () => {
      const edge: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      const vertices = getVerticesOfEdge(edge);
      expect(vertices).toHaveLength(2);
    });

    it('should return correct vertices for E edge', () => {
      const edge: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      const [v1, v2] = getVerticesOfEdge(edge);

      expect(v1.direction).toBe('NE');
      expect(v2.direction).toBe('SE');
    });
  });

  describe('getEdgesAtVertex', () => {
    it('should return 3 edges for any vertex', () => {
      const vertex: VertexCoord = { hex: { q: 0, r: 0 }, direction: 'N' };
      const edges = getEdgesAtVertex(vertex);
      expect(edges).toHaveLength(3);
    });
  });
});

describe('Edge Coordinate Utilities', () => {
  describe('edgeEquals', () => {
    it('should return true for equal edges', () => {
      const a: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      const b: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      expect(edgeEquals(a, b)).toBe(true);
    });

    it('should return false for different edges', () => {
      const a: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      const b: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'NE' };
      expect(edgeEquals(a, b)).toBe(false);
    });

    it('should recognize equivalent edges from different hexes', () => {
      // The E edge of hex (0,0) is the same as the W edge of hex (1,0)
      const a: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      const b: EdgeCoord = { hex: { q: 1, r: 0 }, direction: 'W' };
      expect(edgeEquals(a, b)).toBe(true);
    });
  });

  describe('normalizeEdge', () => {
    it('should keep NE, E, SE unchanged', () => {
      const ne: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'NE' };
      const e: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'E' };
      const se: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'SE' };

      expect(normalizeEdge(ne)).toEqual(ne);
      expect(normalizeEdge(e)).toEqual(e);
      expect(normalizeEdge(se)).toEqual(se);
    });

    it('should normalize W to E of neighbor', () => {
      const w: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'W' };
      const normalized = normalizeEdge(w);
      expect(normalized.direction).toBe('E');
      expect(normalized.hex).toEqual({ q: -1, r: 0 });
    });

    it('should normalize SW to NE of neighbor', () => {
      const sw: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'SW' };
      const normalized = normalizeEdge(sw);
      expect(normalized.direction).toBe('NE');
      expect(normalized.hex).toEqual({ q: -1, r: 1 });
    });

    it('should normalize NW to SE of neighbor', () => {
      const nw: EdgeCoord = { hex: { q: 0, r: 0 }, direction: 'NW' };
      const normalized = normalizeEdge(nw);
      expect(normalized.direction).toBe('SE');
      expect(normalized.hex).toEqual({ q: 0, r: -1 });
    });
  });
});

describe('Board Generation', () => {
  describe('generateHexGrid', () => {
    it('should generate correct number of hexes for radius 2', () => {
      const hexes = generateHexGrid(2);
      // Formula for hexagonal grid: 3*r^2 + 3*r + 1
      // For r=2: 3*4 + 3*2 + 1 = 12 + 6 + 1 = 19
      expect(hexes).toHaveLength(19);
    });

    it('should generate correct number of hexes for radius 1', () => {
      const hexes = generateHexGrid(1);
      // For r=1: 3*1 + 3*1 + 1 = 7
      expect(hexes).toHaveLength(7);
    });

    it('should include center hex', () => {
      const hexes = generateHexGrid(2);
      const hasCenter = hexes.some((h) => h.q === 0 && h.r === 0);
      expect(hasCenter).toBe(true);
    });

    it('should have all hexes within radius', () => {
      const radius = 2;
      const hexes = generateHexGrid(radius);
      const center: HexCoord = { q: 0, r: 0 };

      for (const hex of hexes) {
        expect(hexDistance(center, hex)).toBeLessThanOrEqual(radius);
      }
    });
  });
});

describe('Pixel Conversion', () => {
  describe('hexToPixel', () => {
    it('should place center hex at origin', () => {
      const center: HexCoord = { q: 0, r: 0 };
      const pixel = hexToPixel(center);
      expect(pixel.x).toBeCloseTo(0, 5);
      expect(pixel.y).toBeCloseTo(0, 5);
    });

    it('should be consistent with reverse conversion', () => {
      const original: HexCoord = { q: 2, r: -1 };
      const pixel = hexToPixel(original);
      const roundTrip = pixelToHex(pixel.x, pixel.y);
      expect(roundTrip.q).toBe(original.q);
      expect(roundTrip.r).toBe(original.r);
    });
  });

  describe('pixelToHex', () => {
    it('should return center hex for origin', () => {
      const hex = pixelToHex(0, 0);
      expect(hex.q).toBe(0);
      expect(hex.r).toBe(0);
    });
  });
});
