// Generic Plugin Lobby Types
// Shared types for game lobbies (Bomberman, Settlers, etc.)

/**
 * Plugin types that support lobbies
 */
export type PluginLobbyType = "bomberman" | "settlers";

/**
 * Status of a game lobby
 */
export type PluginLobbyStatus = "waiting" | "starting" | "playing" | "ended";

/**
 * Generic lobby information for any game plugin
 */
export interface PluginLobbyInfo {
  /** Unique lobby/game ID */
  id: string;
  /** Type of game plugin */
  pluginType: PluginLobbyType;
  /** Channel where the game is hosted */
  channelId: string;
  /** Server where the game is hosted */
  serverId: string;
  /** Host user ID */
  hostId: string;
  /** Host display name */
  hostName: string;
  /** Host avatar URL */
  hostAvatarUrl: string | null;
  /** Current lobby status */
  status: PluginLobbyStatus;
  /** Current number of players */
  playerCount: number;
  /** Maximum players allowed */
  maxPlayers: number;
  /** Map name (if applicable) */
  mapName?: string;
  /** When the lobby was created (timestamp) */
  createdAt: number;
}

/**
 * Payload for listing lobbies via WebSocket
 */
export interface ListLobbiesPayload {
  type: "plugin:list_lobbies";
  pluginType: PluginLobbyType;
  channelId: string;
}

/**
 * Response for listing lobbies
 */
export interface ListLobbiesResponse {
  type: "plugin:lobbies";
  pluginType: PluginLobbyType;
  lobbies: PluginLobbyInfo[];
}
