// WebSocket game event handlers (F029 - Bomberman)
// Handles game:* events and routes them to the Game Service

import { db, channels, members } from "@commune/db";
import { eq, and } from "drizzle-orm";
import type {
  BombermanGameSettings,
  Direction,
  GameLobby,
  LobbyPlayer,
  PluginLobbyInfo,
  PluginLobbyType,
} from "@commune/types";

// Game Service URLs
const GAME_SERVICE_URL =
  process.env.GAME_SERVICE_URL || "http://localhost:3005";
const SETTLERS_SERVICE_URL =
  process.env.SETTLERS_SERVICE_URL || "http://localhost:3006";

// =============================================================================
// Client -> Server Event Types (Payloads)
// =============================================================================

export interface GameCreatePayload {
  type: "game:create";
  channelId: string;
  mapId?: string;
  settings?: Partial<BombermanGameSettings>;
}

export interface GameJoinPayload {
  type: "game:join";
  gameId: string;
}

export interface GameLeavePayload {
  type: "game:leave";
  gameId: string;
}

export interface GameReadyPayload {
  type: "game:ready";
  gameId: string;
  ready: boolean;
}

export interface GameChangeMapPayload {
  type: "game:change_map";
  gameId: string;
  mapId: string;
}

export interface GameStartPayload {
  type: "game:start";
  gameId: string;
}

export interface GameMovePayload {
  type: "game:move";
  gameId: string;
  direction: Direction;
  sequence: number;
}

export interface GameStopMovePayload {
  type: "game:stop_move";
  gameId: string;
  direction: Direction;
  sequence: number;
}

export interface GameBombPayload {
  type: "game:bomb";
  gameId: string;
  sequence: number;
}

export interface PluginListLobbiesPayload {
  type: "plugin:list_lobbies";
  pluginType: PluginLobbyType;
  channelId: string;
}

// =============================================================================
// Server -> Client Event Types (Responses)
// =============================================================================

export interface GameCreatedResponse {
  type: "game:created";
  game: GameLobby;
}

export interface GameJoinedResponse {
  type: "game:joined";
  player: LobbyPlayer;
  game: GameLobby;
}

export interface GameErrorResponse {
  type: "game:error";
  code: string;
  message: string;
  originalType?: string;
}

export interface PluginLobbiesResponse {
  type: "plugin:lobbies";
  pluginType: PluginLobbyType;
  lobbies: PluginLobbyInfo[];
}

export type GameWSResponse =
  | GameCreatedResponse
  | GameJoinedResponse
  | GameErrorResponse
  | PluginLobbiesResponse
  | { type: "game:left" }
  | { type: "game:ready_set"; ready: boolean }
  | { type: "game:map_changed"; mapId: string; mapName: string }
  | { type: "game:starting" }
  | { type: "game:input_ack"; sequence: number };

// =============================================================================
// Internal HTTP client to Game Service
// =============================================================================

async function callGameService<T>(
  endpoint: string,
  method: "GET" | "POST" = "POST",
  body?: unknown,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const response = await fetch(`${GAME_SERVICE_URL}${endpoint}`, {
      method,
      headers: {
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    // Check if response is JSON
    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      console.error(`Game service returned non-JSON response for ${endpoint}`);
      return { ok: false, error: "Game service unavailable" };
    }

    const data = (await response.json()) as { ok: boolean; error?: string };

    if (!data.ok) {
      return { ok: false, error: data.error || "Unknown error" };
    }

    return { ok: true, data: data as T };
  } catch (error) {
    // Silently handle connection errors (game service not running)
    // Only log if it's not a connection refused error
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (
      !errorMessage.includes("ECONNREFUSED") &&
      !errorMessage.includes("fetch failed")
    ) {
      console.error(`Error calling game service ${endpoint}:`, error);
    }
    return { ok: false, error: "Failed to connect to game service" };
  }
}

// =============================================================================
// Helper Functions
// =============================================================================

async function getUserInfo(userId: string): Promise<{
  username: string;
  avatarUrl: string | null;
} | null> {
  const user = await db.query.users.findFirst({
    where: (users, { eq }) => eq(users.id, userId),
  });

  if (!user) {
    return null;
  }

  return {
    username: user.username,
    avatarUrl: user.avatarUrl,
  };
}

async function getChannelServer(
  channelId: string,
): Promise<{ serverId: string } | null> {
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return null;
  }

  return { serverId: channel.serverId };
}

async function isUserInServer(
  userId: string,
  serverId: string,
): Promise<boolean> {
  const member = await db.query.members.findFirst({
    where: and(eq(members.userId, userId), eq(members.serverId, serverId)),
  });

  return !!member;
}

// =============================================================================
// Event Handlers
// =============================================================================

/**
 * Handle game:create - Create a new game lobby
 */
export async function handleGameCreate(
  userId: string,
  payload: GameCreatePayload,
): Promise<GameWSResponse> {
  const { channelId, mapId, settings } = payload;

  // Get channel's server
  const channelInfo = await getChannelServer(channelId);
  if (!channelInfo) {
    return {
      type: "game:error",
      code: "CHANNEL_NOT_FOUND",
      message: "Channel not found",
      originalType: "game:create",
    };
  }

  // Check user is in server
  if (!(await isUserInServer(userId, channelInfo.serverId))) {
    return {
      type: "game:error",
      code: "NOT_IN_SERVER",
      message: "You are not a member of this server",
      originalType: "game:create",
    };
  }

  // Get user info
  const userInfo = await getUserInfo(userId);
  if (!userInfo) {
    return {
      type: "game:error",
      code: "USER_NOT_FOUND",
      message: "User not found",
      originalType: "game:create",
    };
  }

  // Call game service
  const result = await callGameService<{ game: GameLobby }>(
    "/internal/create",
    "POST",
    {
      channelId,
      serverId: channelInfo.serverId,
      hostId: userId,
      hostUsername: userInfo.username,
      hostAvatarUrl: userInfo.avatarUrl,
      mapId,
      settings,
    },
  );

  if (!result.ok) {
    return {
      type: "game:error",
      code: "CREATE_FAILED",
      message: result.error,
      originalType: "game:create",
    };
  }

  return {
    type: "game:created",
    game: result.data.game,
  };
}

/**
 * Handle game:join - Join an existing game lobby
 */
export async function handleGameJoin(
  userId: string,
  payload: GameJoinPayload,
): Promise<GameWSResponse> {
  const { gameId } = payload;

  // Get user info
  const userInfo = await getUserInfo(userId);
  if (!userInfo) {
    return {
      type: "game:error",
      code: "USER_NOT_FOUND",
      message: "User not found",
      originalType: "game:join",
    };
  }

  // Call game service
  const result = await callGameService<{ player: LobbyPlayer }>(
    "/internal/join",
    "POST",
    {
      gameId,
      playerId: userId,
      username: userInfo.username,
      avatarUrl: userInfo.avatarUrl,
    },
  );

  if (!result.ok) {
    return {
      type: "game:error",
      code: "JOIN_FAILED",
      message: result.error,
      originalType: "game:join",
    };
  }

  // Get updated game state
  const gameResult = await callGameService<{ lobby: GameLobby }>(
    `/internal/game/${gameId}`,
    "GET",
  );

  return {
    type: "game:joined",
    player: result.data.player,
    game: gameResult.ok ? gameResult.data.lobby : ({} as GameLobby),
  };
}

/**
 * Handle game:leave - Leave a game
 */
export async function handleGameLeave(
  userId: string,
  payload: GameLeavePayload,
): Promise<GameWSResponse> {
  const { gameId } = payload;

  const result = await callGameService("/internal/leave", "POST", {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: "game:error",
      code: "LEAVE_FAILED",
      message: result.error,
      originalType: "game:leave",
    };
  }

  return { type: "game:left" };
}

/**
 * Handle game:ready - Set ready status
 */
export async function handleGameReady(
  userId: string,
  payload: GameReadyPayload,
): Promise<GameWSResponse> {
  const { gameId, ready } = payload;

  const result = await callGameService("/internal/ready", "POST", {
    gameId,
    playerId: userId,
    ready,
  });

  if (!result.ok) {
    return {
      type: "game:error",
      code: "READY_FAILED",
      message: result.error,
      originalType: "game:ready",
    };
  }

  return { type: "game:ready_set", ready };
}

/**
 * Handle game:change_map - Change the map (host only)
 */
export async function handleGameChangeMap(
  userId: string,
  payload: GameChangeMapPayload,
): Promise<GameWSResponse> {
  const { gameId, mapId } = payload;

  const result = await callGameService<{ mapId: string; mapName: string }>(
    "/internal/change-map",
    "POST",
    {
      gameId,
      playerId: userId,
      mapId,
    },
  );

  if (!result.ok) {
    return {
      type: "game:error",
      code: "CHANGE_MAP_FAILED",
      message: result.error,
      originalType: "game:change_map",
    };
  }

  return {
    type: "game:map_changed",
    mapId: result.data.mapId,
    mapName: result.data.mapName,
  };
}

/**
 * Handle game:start - Start the game (host only)
 */
export async function handleGameStart(
  userId: string,
  payload: GameStartPayload,
): Promise<GameWSResponse> {
  const { gameId } = payload;

  const result = await callGameService("/internal/start", "POST", {
    gameId,
    playerId: userId,
  });

  if (!result.ok) {
    return {
      type: "game:error",
      code: "START_FAILED",
      message: result.error,
      originalType: "game:start",
    };
  }

  return { type: "game:starting" };
}

/**
 * Handle game:move - Player movement input
 */
export async function handleGameMove(
  userId: string,
  payload: GameMovePayload,
): Promise<GameWSResponse> {
  const { gameId, direction, sequence } = payload;

  const result = await callGameService("/internal/input", "POST", {
    gameId,
    playerId: userId,
    type: "move",
    direction,
    sequence,
  });

  if (!result.ok) {
    return {
      type: "game:error",
      code: "INPUT_FAILED",
      message: result.error,
      originalType: "game:move",
    };
  }

  return { type: "game:input_ack", sequence };
}

/**
 * Handle game:stop_move - Stop movement input
 */
export async function handleGameStopMove(
  userId: string,
  payload: GameStopMovePayload,
): Promise<GameWSResponse> {
  const { gameId, direction, sequence } = payload;

  const result = await callGameService("/internal/input", "POST", {
    gameId,
    playerId: userId,
    type: "stop_move",
    direction,
    sequence,
  });

  if (!result.ok) {
    return {
      type: "game:error",
      code: "INPUT_FAILED",
      message: result.error,
      originalType: "game:stop_move",
    };
  }

  return { type: "game:input_ack", sequence };
}

/**
 * Handle game:bomb - Place bomb input
 */
export async function handleGameBomb(
  userId: string,
  payload: GameBombPayload,
): Promise<GameWSResponse> {
  const { gameId, sequence } = payload;

  const result = await callGameService("/internal/input", "POST", {
    gameId,
    playerId: userId,
    type: "bomb",
    sequence,
  });

  if (!result.ok) {
    return {
      type: "game:error",
      code: "INPUT_FAILED",
      message: result.error,
      originalType: "game:bomb",
    };
  }

  return { type: "game:input_ack", sequence };
}

/**
 * Handle player disconnect - leave any active game
 */
export async function handleGameDisconnect(userId: string): Promise<void> {
  try {
    // Check if player is in a game
    const result = await callGameService<{ game: { id: string } | null }>(
      `/internal/player/${userId}/game`,
      "GET",
    );

    if (result.ok && result.data.game) {
      await callGameService("/internal/leave", "POST", {
        gameId: result.data.game.id,
        playerId: userId,
      });
    }
  } catch (error) {
    console.error("Error handling game disconnect:", error);
  }
}

/**
 * Handle plugin:list_lobbies - Get open lobbies for a channel
 * Routes to appropriate game service based on pluginType
 */
export async function handlePluginListLobbies(
  userId: string,
  payload: PluginListLobbiesPayload,
): Promise<GameWSResponse> {
  const { pluginType, channelId } = payload;

  // Get channel's server
  const channelInfo = await getChannelServer(channelId);
  if (!channelInfo) {
    return {
      type: "game:error",
      code: "CHANNEL_NOT_FOUND",
      message: "Channel not found",
      originalType: "plugin:list_lobbies",
    };
  }

  // Check user is in server
  if (!(await isUserInServer(userId, channelInfo.serverId))) {
    return {
      type: "game:error",
      code: "NOT_IN_SERVER",
      message: "You are not a member of this server",
      originalType: "plugin:list_lobbies",
    };
  }

  // Route to appropriate service based on plugin type
  let serviceUrl: string;
  switch (pluginType) {
    case "bomberman":
      serviceUrl = GAME_SERVICE_URL;
      break;
    case "settlers":
      serviceUrl = SETTLERS_SERVICE_URL;
      break;
    default:
      return {
        type: "game:error",
        code: "INVALID_PLUGIN_TYPE",
        message: `Unknown plugin type: ${pluginType}`,
        originalType: "plugin:list_lobbies",
      };
  }

  try {
    const response = await fetch(
      `${serviceUrl}/internal/channel/${channelId}/lobbies`,
      {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      },
    );

    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      return {
        type: "plugin:lobbies",
        pluginType,
        lobbies: [],
      };
    }

    const data = (await response.json()) as {
      ok: boolean;
      lobbies?: PluginLobbyInfo[];
      error?: string;
    };

    if (!data.ok) {
      return {
        type: "game:error",
        code: "LIST_LOBBIES_FAILED",
        message: data.error || "Failed to list lobbies",
        originalType: "plugin:list_lobbies",
      };
    }

    return {
      type: "plugin:lobbies",
      pluginType,
      lobbies: data.lobbies || [],
    };
  } catch (error) {
    // Service might not be running - return empty list
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (
      !errorMessage.includes("ECONNREFUSED") &&
      !errorMessage.includes("fetch failed")
    ) {
      console.error(`Error listing ${pluginType} lobbies:`, error);
    }
    return {
      type: "plugin:lobbies",
      pluginType,
      lobbies: [],
    };
  }
}
