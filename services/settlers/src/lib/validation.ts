// Validation schemas for Settlers of Mars API
// Uses Zod for runtime type checking

import { z } from 'zod';
import type { Context } from 'hono';

// =============================================================================
// Shared Schemas
// =============================================================================

/**
 * Hex coordinate schema (axial coordinates)
 */
export const hexCoordSchema = z.object({
  q: z.number().int(),
  r: z.number().int(),
});

/**
 * Vertex direction enum
 */
const vertexDirectionSchema = z.enum(['N', 'NE', 'SE', 'S', 'SW', 'NW']);

/**
 * Edge direction enum
 */
const edgeDirectionSchema = z.enum(['NE', 'E', 'SE', 'SW', 'W', 'NW']);

/**
 * Vertex coordinate schema
 */
export const vertexCoordSchema = z.object({
  hex: hexCoordSchema,
  direction: vertexDirectionSchema,
});

/**
 * Edge coordinate schema
 */
export const edgeCoordSchema = z.object({
  hex: hexCoordSchema,
  direction: edgeDirectionSchema,
});

/**
 * Resource type enum (Mars themed: water, energy, minerals, oxygen, carbon)
 */
const resourceTypeSchema = z.enum(['water', 'energy', 'minerals', 'oxygen', 'carbon']);

/**
 * Structure type enum
 */
const structureTypeSchema = z.enum(['outpost', 'dome', 'tube']);

/**
 * Resource hand schema (partial, allows missing keys)
 */
export const resourceHandSchema = z.object({
  water: z.number().int().min(0).optional(),
  energy: z.number().int().min(0).optional(),
  minerals: z.number().int().min(0).optional(),
  oxygen: z.number().int().min(0).optional(),
  carbon: z.number().int().min(0).optional(),
}).partial();

// =============================================================================
// Request Body Schemas
// =============================================================================

export const createGameSchema = z.object({
  channelId: z.string().min(1),
  serverId: z.string().min(1),
  hostId: z.string().min(1),
  hostUsername: z.string().min(1),
  hostAvatarUrl: z.string().nullable(),
  mapId: z.string().optional(),
  settings: z.object({
    maxPlayers: z.number().int().min(2).max(6).optional(),
    victoryPoints: z.number().int().min(5).max(15).optional(),
    enableSpecialBuild: z.boolean().optional(),
    friendlyRobber: z.boolean().optional(),
    speedMultiplier: z.number().min(0.5).max(2).optional(),
  }).partial().optional(),
});

export const joinGameSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  username: z.string().min(1),
  avatarUrl: z.string().nullable(),
});

export const leaveGameSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
});

export const readySchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  ready: z.boolean(),
});

export const startGameSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
});

export const rollDiceSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
});

export const buildSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  structureType: structureTypeSchema,
  location: z.union([vertexCoordSchema, edgeCoordSchema]),
});

export const moveDustStormSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  targetHex: hexCoordSchema,
  stealFromPlayerId: z.string().optional(),
});

export const discardSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  resources: resourceHandSchema,
});

export const tradeProposeSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  offering: resourceHandSchema,
  requesting: resourceHandSchema,
});

export const tradeRespondSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  tradeId: z.string().min(1),
  accept: z.boolean(),
});

export const tradeCompleteSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  tradeId: z.string().min(1),
  acceptingPlayerId: z.string().min(1),
});

export const tradeCancelSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  tradeId: z.string().min(1),
});

export const bankTradeSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  giving: resourceHandSchema,
  receiving: resourceHandSchema,
});

export const buyTechCardSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
});

export const playTechCardSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
  cardId: z.string().min(1),
  cardType: z.string().min(1),
  data: z.object({
    targetResource: resourceTypeSchema.optional(),
    resources: z.tuple([resourceTypeSchema, resourceTypeSchema]).optional(),
  }).optional(),
});

export const endTurnSchema = z.object({
  gameId: z.string().min(1),
  playerId: z.string().min(1),
});

// =============================================================================
// Validation Helper
// =============================================================================

/**
 * Validate request body against a Zod schema.
 * Returns parsed data or throws a formatted error response.
 */
export async function validateBody<T extends z.ZodType>(
  c: Context,
  schema: T
): Promise<z.infer<T>> {
  const body = await c.req.json();
  const result = schema.safeParse(body);

  if (!result.success) {
    const errors = result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`);
    throw new ValidationError(errors.join(', '));
  }

  return result.data;
}

/**
 * Custom error class for validation failures
 */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}
