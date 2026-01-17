// Settlers of Mars Game Types
// A turn-based multiplayer adaptation of Settlers of Catan themed for Mars colonization

// =============================================================================
// Resource Types
// =============================================================================

/**
 * Mars resources (replacing Wood/Brick/Wheat/Sheep/Ore)
 */
export type SettlersResourceType = 'water' | 'energy' | 'minerals' | 'oxygen' | 'carbon';

/**
 * Resource mapping to terrain
 */
export const RESOURCE_TERRAIN_MAP: Record<SettlersResourceType, SettlersTerrainType> = {
  water: 'ice_caps',
  energy: 'solar_fields',
  minerals: 'mineral_deposits',
  oxygen: 'oxygen_farms',
  carbon: 'methane_vents',
} as const;

/**
 * Resource display configuration
 */
export const RESOURCE_CONFIG: Record<SettlersResourceType, { emoji: string; label: string; color: string }> = {
  water: { emoji: '💧', label: 'Water', color: '#3B82F6' },
  energy: { emoji: '⚡', label: 'Energy', color: '#F59E0B' },
  minerals: { emoji: '💎', label: 'Minerals', color: '#6B7280' },
  oxygen: { emoji: '🌬️', label: 'Oxygen', color: '#10B981' },
  carbon: { emoji: '⚫', label: 'Carbon', color: '#374151' },
} as const;

/**
 * Player resource inventory
 */
export interface SettlersResourceHand {
  water: number;
  energy: number;
  minerals: number;
  oxygen: number;
  carbon: number;
}

/**
 * Create an empty resource hand
 */
export const EMPTY_RESOURCE_HAND: SettlersResourceHand = {
  water: 0,
  energy: 0,
  minerals: 0,
  oxygen: 0,
  carbon: 0,
};

// =============================================================================
// Terrain Types
// =============================================================================

/**
 * Terrain types for hex tiles
 */
export type SettlersTerrainType =
  | 'ice_caps'        // Water
  | 'solar_fields'    // Energy
  | 'mineral_deposits' // Minerals
  | 'oxygen_farms'    // Oxygen
  | 'methane_vents'   // Carbon
  | 'barren_crater';  // Desert (no resource)

/**
 * Terrain display configuration
 */
export const TERRAIN_CONFIG: Record<SettlersTerrainType, { label: string; color: string; resource: SettlersResourceType | null }> = {
  ice_caps: { label: 'Ice Caps', color: '#BFDBFE', resource: 'water' },
  solar_fields: { label: 'Solar Fields', color: '#FDE68A', resource: 'energy' },
  mineral_deposits: { label: 'Mineral Deposits', color: '#9CA3AF', resource: 'minerals' },
  oxygen_farms: { label: 'Oxygen Farms', color: '#A7F3D0', resource: 'oxygen' },
  methane_vents: { label: 'Methane Vents', color: '#4B5563', resource: 'carbon' },
  barren_crater: { label: 'Barren Crater', color: '#D97706', resource: null },
} as const;

// =============================================================================
// Hex Coordinate System (Axial)
// =============================================================================

/**
 * Axial hex coordinate
 */
export interface HexCoord {
  q: number; // Column
  r: number; // Row
}

/**
 * Vertex directions (corners of hexes)
 * N = North, S = South, NE = Northeast, etc.
 */
export type VertexDirection = 'N' | 'NE' | 'SE' | 'S' | 'SW' | 'NW';

/**
 * Vertex coordinate (where structures are built)
 */
export interface VertexCoord {
  hex: HexCoord;
  direction: VertexDirection;
}

/**
 * Edge directions (sides of hexes)
 */
export type EdgeDirection = 'NE' | 'E' | 'SE' | 'SW' | 'W' | 'NW';

/**
 * Edge coordinate (where tubes are built)
 */
export interface EdgeCoord {
  hex: HexCoord;
  direction: EdgeDirection;
}

// =============================================================================
// Board Elements
// =============================================================================

/**
 * Hex tile on the board
 */
export interface SettlersHexTile {
  coord: HexCoord;
  terrain: SettlersTerrainType;
  diceNumber: number | null; // 2-12, null for desert
  hasDustStorm: boolean;
}

/**
 * Trading post types (ports)
 */
export type TradingPostType = '3:1' | 'water' | 'energy' | 'minerals' | 'oxygen' | 'carbon';

/**
 * Trading post (port) on the board
 */
export interface TradingPost {
  vertex: VertexCoord;
  type: TradingPostType;
}

/**
 * Trading post configuration
 */
export const TRADING_POST_CONFIG: Record<TradingPostType, { ratio: number; resource: SettlersResourceType | null; label: string }> = {
  '3:1': { ratio: 3, resource: null, label: '3:1 Any' },
  'water': { ratio: 2, resource: 'water', label: '2:1 Water' },
  'energy': { ratio: 2, resource: 'energy', label: '2:1 Energy' },
  'minerals': { ratio: 2, resource: 'minerals', label: '2:1 Minerals' },
  'oxygen': { ratio: 2, resource: 'oxygen', label: '2:1 Oxygen' },
  'carbon': { ratio: 2, resource: 'carbon', label: '2:1 Carbon' },
} as const;

// =============================================================================
// Structures
// =============================================================================

/**
 * Structure types
 */
export type SettlersStructureType = 'outpost' | 'dome' | 'tube';

/**
 * Outpost (Settlement) - 1 VP
 */
export interface Outpost {
  id: string;
  vertex: VertexCoord;
  ownerId: string;
}

/**
 * Dome (City) - 2 VP, upgraded from Outpost
 */
export interface Dome {
  id: string;
  vertex: VertexCoord;
  ownerId: string;
}

/**
 * Tube (Road) - connects structures
 */
export interface Tube {
  id: string;
  edge: EdgeCoord;
  ownerId: string;
}

/**
 * Building costs
 */
export const BUILDING_COSTS: Record<SettlersStructureType, Partial<SettlersResourceHand>> = {
  tube: { water: 1, energy: 1 },
  outpost: { water: 1, energy: 1, minerals: 1, oxygen: 1 },
  dome: { minerals: 2, carbon: 3 },
} as const;

/**
 * Structure configuration
 */
export const STRUCTURE_CONFIG: Record<SettlersStructureType, { label: string; vp: number }> = {
  outpost: { label: 'Outpost', vp: 1 },
  dome: { label: 'Dome', vp: 2 },
  tube: { label: 'Tube', vp: 0 },
} as const;

// =============================================================================
// Technology Cards (Development Cards)
// =============================================================================

/**
 * Technology card types
 */
export type TechCardType =
  | 'pioneer'           // Knight equivalent - move dust storm, +1 to largest army
  | 'terraform_temp'    // Terraforming - advance temperature track
  | 'terraform_oxygen'  // Terraforming - advance oxygen track
  | 'terraform_water'   // Terraforming - advance water track
  | 'monopoly'          // Take all of one resource from players
  | 'year_of_plenty'    // Take 2 resources from bank
  | 'road_building'     // Build 2 free tubes
  | 'victory_point';    // 1 VP (various themed names)

/**
 * Technology card instance
 */
export interface TechCard {
  id: string;
  type: TechCardType;
  name: string;
  description: string;
  playedThisTurn: boolean;
}

/**
 * Tech card configuration
 */
export const TECH_CARD_CONFIG: Record<TechCardType, { count: number; name: string; description: string }> = {
  pioneer: {
    count: 14,
    name: 'Pioneer',
    description: 'Move the Dust Storm. Steal 1 resource from a player at the new location.',
  },
  terraform_temp: {
    count: 2,
    name: 'Temperature Control',
    description: 'Advance the Temperature track by 1. Gain 1 VP if you complete it.',
  },
  terraform_oxygen: {
    count: 2,
    name: 'Oxygen Generator',
    description: 'Advance the Oxygen track by 1. Gain 1 VP if you complete it.',
  },
  terraform_water: {
    count: 2,
    name: 'Water Extraction',
    description: 'Advance the Water track by 1. Gain 1 VP if you complete it.',
  },
  monopoly: {
    count: 2,
    name: 'Monopoly',
    description: 'Name a resource. All other players give you all of that resource.',
  },
  year_of_plenty: {
    count: 2,
    name: 'Supply Drop',
    description: 'Take any 2 resources from the bank.',
  },
  road_building: {
    count: 2,
    name: 'Construction Team',
    description: 'Build 2 Tubes for free.',
  },
  victory_point: {
    count: 5,
    name: 'Colony Achievement',
    description: 'Worth 1 Victory Point. Keep hidden until game end.',
  },
} as const;

/**
 * Tech card cost
 */
export const TECH_CARD_COST: Partial<SettlersResourceHand> = {
  oxygen: 1,
  minerals: 1,
  carbon: 1,
};

// =============================================================================
// Terraforming Track
// =============================================================================

/**
 * Terraforming track types
 */
export type TerraformTrackType = 'temperature' | 'oxygen' | 'water';

/**
 * Terraforming track state
 */
export interface TerraformTrack {
  type: TerraformTrackType;
  current: number;
  max: number;
  contributions: Record<string, number>; // playerId -> contribution count
}

/**
 * Terraforming configuration
 */
export const TERRAFORM_CONFIG: Record<TerraformTrackType, { max: number; label: string; emoji: string }> = {
  temperature: { max: 8, label: 'Temperature', emoji: '🌡️' },
  oxygen: { max: 8, label: 'Atmosphere', emoji: '🌬️' },
  water: { max: 8, label: 'Hydration', emoji: '💧' },
} as const;

/**
 * VP awarded per terraforming contribution
 */
export const TERRAFORM_VP_PER_CONTRIBUTION = 1;

// =============================================================================
// Dust Storm (Robber)
// =============================================================================

/**
 * Dust storm state
 */
export interface DustStorm {
  hex: HexCoord;
}

// =============================================================================
// Trading
// =============================================================================

/**
 * Trade offer between players
 */
export interface TradeOffer {
  id: string;
  fromPlayerId: string;
  offering: Partial<SettlersResourceHand>;
  requesting: Partial<SettlersResourceHand>;
  responses: Record<string, 'pending' | 'accepted' | 'rejected'>; // playerId -> response
  status: 'open' | 'completed' | 'cancelled';
  createdAt: number;
}

// =============================================================================
// Game Phases
// =============================================================================

/**
 * Turn-based game phases
 */
export type SettlersGamePhase =
  | 'setup_initial_placement' // Initial outpost + tube placement (snake draft)
  | 'turn_start'              // Beginning of turn
  | 'roll_dice'               // Player must roll dice
  | 'dust_storm_discard'      // Players discard half resources (on 7)
  | 'dust_storm_move'         // Active player moves dust storm
  | 'resource_collection'     // Resources distributed based on roll
  | 'trading'                 // Trading phase (optional)
  | 'building'                // Building phase (optional)
  | 'special_build'           // 5-6 player variant: others can build
  | 'turn_end'                // End of turn
  | 'game_over';              // Game ended

/**
 * Initial placement round tracking
 */
export interface SetupState {
  round: 1 | 2;
  direction: 'forward' | 'reverse';
  currentPlayerIndex: number;
  placedOutpost: boolean;
  placedTube: boolean;
}

// =============================================================================
// Game Settings
// =============================================================================

/**
 * Settlers game configuration
 */
export interface SettlersGameSettings {
  victoryPoints: number;       // 10 for 3-4 players, 12 for 5-6
  enableSpecialBuild: boolean; // 5-6 player variant
  maxPlayers: number;          // 3-6
  turnTimeLimit: number;       // Seconds per turn (0 = unlimited)
}

/**
 * Default game settings
 */
export const DEFAULT_SETTLERS_SETTINGS: SettlersGameSettings = {
  victoryPoints: 10,
  enableSpecialBuild: false,
  maxPlayers: 4,
  turnTimeLimit: 0,
};

// =============================================================================
// Player State
// =============================================================================

/**
 * Player colors for up to 6 players
 */
export const SETTLERS_PLAYER_COLORS = [
  '#DC2626', // Red
  '#2563EB', // Blue
  '#16A34A', // Green
  '#CA8A04', // Yellow
  '#9333EA', // Purple
  '#EA580C', // Orange
] as const;

export type SettlersPlayerColor = (typeof SETTLERS_PLAYER_COLORS)[number];

/**
 * Player state during gameplay
 */
export interface SettlersPlayerState {
  id: string;
  username: string;
  avatarUrl: string | null;
  color: SettlersPlayerColor;
  resources: SettlersResourceHand;
  techCards: TechCard[];
  playedPioneers: number;      // For largest pioneer army
  longestTubeLength: number;   // For longest tube network
  victoryPoints: number;       // Visible VP
  hiddenVictoryPoints: number; // VP from tech cards (hidden)
  connected: boolean;
}

/**
 * Lobby player (before game starts)
 */
export interface SettlersLobbyPlayer {
  id: string;
  username: string;
  avatarUrl: string | null;
  color: SettlersPlayerColor;
  ready: boolean;
  isHost: boolean;
}

// =============================================================================
// Board State
// =============================================================================

/**
 * Complete board state
 */
export interface SettlersBoardState {
  hexes: SettlersHexTile[];
  tradingPosts: TradingPost[];
  outposts: Outpost[];
  domes: Dome[];
  tubes: Tube[];
  dustStorm: DustStorm;
}

// =============================================================================
// Game Lobby
// =============================================================================

/**
 * Game lobby status
 */
export type SettlersLobbyStatus = 'waiting' | 'starting' | 'playing' | 'ended';

/**
 * Game lobby state (pre-game)
 */
export interface SettlersGameLobby {
  id: string;
  channelId: string;
  serverId: string;
  hostId: string;
  status: SettlersLobbyStatus;
  players: SettlersLobbyPlayer[];
  settings: SettlersGameSettings;
  mapId: string;
  mapName: string;
  createdAt: number;
}

// =============================================================================
// Full Game State
// =============================================================================

/**
 * Complete game state during gameplay
 */
export interface SettlersGameState {
  id: string;
  channelId: string;
  serverId: string;
  status: SettlersLobbyStatus;
  phase: SettlersGamePhase;
  turn: number;
  activePlayerId: string;
  turnOrder: string[]; // Player IDs in turn order
  board: SettlersBoardState;
  players: SettlersPlayerState[];
  terraformTracks: {
    temperature: TerraformTrack;
    oxygen: TerraformTrack;
    water: TerraformTrack;
  };
  techCardDeck: number;         // Cards remaining in deck
  lastDiceRoll: [number, number] | null;
  currentTrade: TradeOffer | null;
  setupState: SetupState | null; // Only during setup phase
  largestArmyHolder: string | null;
  longestRoadHolder: string | null;
  settings: SettlersGameSettings;
  startedAt: number;
  winnerId: string | null;
}

// =============================================================================
// Game Events (WebSocket)
// =============================================================================

// Client -> Server Events

export interface SettlersCreateEvent {
  type: 'settlers:create';
  channelId: string;
  mapId?: string;
  settings?: Partial<SettlersGameSettings>;
}

export interface SettlersJoinEvent {
  type: 'settlers:join';
  gameId: string;
}

export interface SettlersLeaveEvent {
  type: 'settlers:leave';
  gameId: string;
}

export interface SettlersReadyEvent {
  type: 'settlers:ready';
  gameId: string;
  ready: boolean;
}

export interface SettlersStartEvent {
  type: 'settlers:start';
  gameId: string;
}

export interface SettlersRollDiceEvent {
  type: 'settlers:roll_dice';
  gameId: string;
}

export interface SettlersBuildEvent {
  type: 'settlers:build';
  gameId: string;
  structureType: SettlersStructureType;
  location: VertexCoord | EdgeCoord;
}

export interface SettlersMoveDustStormEvent {
  type: 'settlers:move_dust_storm';
  gameId: string;
  targetHex: HexCoord;
  stealFromPlayerId?: string;
}

export interface SettlersBuyTechCardEvent {
  type: 'settlers:buy_tech_card';
  gameId: string;
}

export interface SettlersPlayTechCardEvent {
  type: 'settlers:play_tech_card';
  gameId: string;
  cardId: string;
  data?: {
    targetResource?: SettlersResourceType;     // For monopoly
    resources?: [SettlersResourceType, SettlersResourceType]; // For year of plenty
  };
}

export interface SettlersTradeProposeEvent {
  type: 'settlers:trade_propose';
  gameId: string;
  offering: Partial<SettlersResourceHand>;
  requesting: Partial<SettlersResourceHand>;
}

export interface SettlersTradeRespondEvent {
  type: 'settlers:trade_respond';
  gameId: string;
  tradeId: string;
  response: 'accept' | 'reject';
}

export interface SettlersTradeCancelEvent {
  type: 'settlers:trade_cancel';
  gameId: string;
  tradeId: string;
}

export interface SettlersBankTradeEvent {
  type: 'settlers:bank_trade';
  gameId: string;
  giving: Partial<SettlersResourceHand>;
  receiving: Partial<SettlersResourceHand>;
}

export interface SettlersEndTurnEvent {
  type: 'settlers:end_turn';
  gameId: string;
}

export interface SettlersDiscardEvent {
  type: 'settlers:discard';
  gameId: string;
  resources: Partial<SettlersResourceHand>;
}

// Server -> Client Events

export interface SettlersCreatedEvent {
  type: 'settlers:created';
  game: SettlersGameLobby;
}

export interface SettlersPlayerJoinedEvent {
  type: 'settlers:player_joined';
  gameId: string;
  player: SettlersLobbyPlayer;
}

export interface SettlersPlayerLeftEvent {
  type: 'settlers:player_left';
  gameId: string;
  playerId: string;
}

export interface SettlersPlayerReadyEvent {
  type: 'settlers:player_ready';
  gameId: string;
  playerId: string;
  ready: boolean;
}

export interface SettlersStartedEvent {
  type: 'settlers:started';
  gameId: string;
  state: SettlersGameState;
}

export interface SettlersStateUpdateEvent {
  type: 'settlers:state';
  gameId: string;
  state: SettlersGameState;
}

export interface SettlersDiceRolledEvent {
  type: 'settlers:dice_rolled';
  gameId: string;
  dice: [number, number];
  total: number;
  resourcesDistributed: Record<string, Partial<SettlersResourceHand>>;
}

export interface SettlersStructureBuiltEvent {
  type: 'settlers:structure_built';
  gameId: string;
  playerId: string;
  structureType: SettlersStructureType;
  structure: Outpost | Dome | Tube;
}

export interface SettlersDustStormMovedEvent {
  type: 'settlers:dust_storm_moved';
  gameId: string;
  newHex: HexCoord;
  stolenFrom: string | null;
  stolenResource: SettlersResourceType | null;
}

export interface SettlersTechCardBoughtEvent {
  type: 'settlers:tech_card_bought';
  gameId: string;
  playerId: string;
  // Card details hidden until played (or game end for VP cards)
}

export interface SettlersTechCardPlayedEvent {
  type: 'settlers:tech_card_played';
  gameId: string;
  playerId: string;
  card: TechCard;
  effect: unknown; // Depends on card type
}

export interface SettlersTradeProposedEvent {
  type: 'settlers:trade_proposed';
  gameId: string;
  trade: TradeOffer;
}

export interface SettlersTradeRespondedEvent {
  type: 'settlers:trade_responded';
  gameId: string;
  tradeId: string;
  playerId: string;
  response: 'accepted' | 'rejected';
}

export interface SettlersTradeCompletedEvent {
  type: 'settlers:trade_completed';
  gameId: string;
  tradeId: string;
  fromPlayerId: string;
  toPlayerId: string;
}

export interface SettlersTradeCancelledEvent {
  type: 'settlers:trade_cancelled';
  gameId: string;
  tradeId: string;
}

export interface SettlersTurnEndedEvent {
  type: 'settlers:turn_ended';
  gameId: string;
  previousPlayerId: string;
  nextPlayerId: string;
  turn: number;
}

export interface SettlersPhaseChangedEvent {
  type: 'settlers:phase_changed';
  gameId: string;
  phase: SettlersGamePhase;
}

export interface SettlersTerraformProgressEvent {
  type: 'settlers:terraform_progress';
  gameId: string;
  track: TerraformTrackType;
  playerId: string;
  newValue: number;
}

export interface SettlersVictoryEvent {
  type: 'settlers:victory';
  gameId: string;
  winnerId: string;
  finalScores: Record<string, { visible: number; hidden: number; total: number }>;
}

export interface SettlersErrorEvent {
  type: 'settlers:error';
  gameId?: string;
  code: string;
  message: string;
}

// =============================================================================
// Game Constants
// =============================================================================

export const SETTLERS_CONSTANTS = {
  /** Minimum players to start */
  MIN_PLAYERS: 3,

  /** Maximum players */
  MAX_PLAYERS: 6,

  /** Victory points for 3-4 players */
  VP_STANDARD: 10,

  /** Victory points for 5-6 players */
  VP_EXTENDED: 12,

  /** Cards in hand that triggers discard on 7 */
  DISCARD_THRESHOLD: 7,

  /** Default bank trade ratio */
  DEFAULT_TRADE_RATIO: 4,

  /** Points for longest tube network (min 5 tubes) */
  LONGEST_ROAD_VP: 2,

  /** Minimum tubes for longest road */
  LONGEST_ROAD_MIN: 5,

  /** Points for largest pioneer army (min 3 pioneers) */
  LARGEST_ARMY_VP: 2,

  /** Minimum pioneers for largest army */
  LARGEST_ARMY_MIN: 3,

  /** Maximum outposts per player */
  MAX_OUTPOSTS: 5,

  /** Maximum domes per player */
  MAX_DOMES: 4,

  /** Maximum tubes per player */
  MAX_TUBES: 15,
} as const;

// =============================================================================
// Map Types
// =============================================================================

/**
 * Map definition for Settlers
 */
export interface SettlersMapDefinition {
  id: string;
  name: string;
  hexes: Array<{
    coord: HexCoord;
    terrain: SettlersTerrainType;
    diceNumber: number | null;
  }>;
  tradingPosts: Array<{
    vertex: VertexCoord;
    type: TradingPostType;
  }>;
  maxPlayers: number;
  isDefault: boolean;
}

/**
 * Map selection info (for lobby)
 */
export interface SettlersMapInfo {
  id: string;
  name: string;
  maxPlayers: number;
  isDefault: boolean;
}

// =============================================================================
// End Game Stats
// =============================================================================

/**
 * Player statistics at end of game
 */
export interface SettlersPlayerEndStats {
  playerId: string;
  username: string;
  placement: number;
  victoryPoints: number;
  outpostsBuilt: number;
  domesBuilt: number;
  tubesBuilt: number;
  resourcesCollected: number;
  tradesCompleted: number;
  pioneersPlayed: number;
  terraformContributions: number;
  longestRoadLength: number;
  hadLongestRoad: boolean;
  hadLargestArmy: boolean;
}

/**
 * Game end statistics
 */
export interface SettlersGameEndStats {
  duration: number;
  turns: number;
  players: SettlersPlayerEndStats[];
}
