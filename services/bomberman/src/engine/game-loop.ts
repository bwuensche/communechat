// Game Loop - Main tick loop processing all active games

import { GAME_CONSTANTS } from "@commune/types";
import type {
  GameState,
  GameStateDelta,
  PlayerState,
  Bomb,
  Explosion,
  PowerUp,
  Direction,
} from "@commune/types";
import {
  sessionManager,
  type GameInstance,
  type PlayerInput,
} from "../sessions/session-manager";
import { mapLoader } from "../maps/map-loader";
import { processMovement, checkPlayerCollisions, isWalkable } from "./physics";
import {
  processBombs,
  createExplosion,
  processExplosions,
} from "./bomb-system";
import { spawnPowerUp, collectPowerUps } from "./powerup-system";
import {
  publishGameStarted,
  publishGameState,
  publishBombPlaced,
  publishExplosion,
  publishPlayerDied,
  publishPowerUpCollected,
  publishGameEnded,
} from "../lib/pubsub";

const { TICK_RATE, BROADCAST_RATE } = GAME_CONSTANTS;
const TICK_INTERVAL = 1000 / TICK_RATE;
const BROADCAST_INTERVAL = 1000 / BROADCAST_RATE;

/**
 * Game Loop - Singleton that runs the main game tick loop
 */
export class GameLoop {
  private running = false;
  private lastTick = 0;
  private lastBroadcast: Map<string, number> = new Map();
  private intervalId: ReturnType<typeof setInterval> | null = null;

  /**
   * Start the game loop
   */
  start(): void {
    if (this.running) {
      return;
    }

    this.running = true;
    this.lastTick = Date.now();
    console.log(`Game loop started at ${TICK_RATE} ticks/second`);

    this.intervalId = setInterval(() => this.tick(), TICK_INTERVAL);
  }

  /**
   * Stop the game loop
   */
  stop(): void {
    if (!this.running) {
      return;
    }

    this.running = false;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    console.log("Game loop stopped");
  }

  /**
   * Main tick function - called TICK_RATE times per second
   */
  private tick(): void {
    const now = Date.now();
    const deltaTime = (now - this.lastTick) / 1000; // Convert to seconds
    this.lastTick = now;

    // Process all active games
    for (const instance of sessionManager.getActiveGames()) {
      if (instance.lobby.status !== "playing" || !instance.state) {
        continue;
      }

      this.processGame(instance, deltaTime, now);
    }
  }

  /**
   * Process a single game instance
   */
  private async processGame(
    instance: GameInstance,
    deltaTime: number,
    now: number,
  ): Promise<void> {
    const state = instance.state!;
    const { serverId } = instance.lobby;

    // 1. Process pending inputs
    this.processInputs(instance);

    // 2. Update player movement
    processMovement(state, deltaTime);

    // 3. Check power-up collection
    const collectedPowerUps = collectPowerUps(state);
    for (const { player, powerUp } of collectedPowerUps) {
      await publishPowerUpCollected(serverId, state.id, player.id, powerUp);
    }

    // 4. Process bombs (countdown)
    const explodedBombs = processBombs(state);

    // 5. Create explosions from exploded bombs
    for (const bomb of explodedBombs) {
      const { explosion, destroyedBlocks, killedPlayers, spawnedPowerUps } =
        createExplosion(state, bomb);

      state.explosions.push(explosion);

      // Spawn power-ups from destroyed blocks
      for (const powerUp of spawnedPowerUps) {
        state.powerUps.push(powerUp);
      }

      // Handle killed players
      for (const playerId of killedPlayers) {
        const player = state.players.find((p) => p.id === playerId);
        if (player && player.alive) {
          player.alive = false;
          await publishPlayerDied(serverId, state.id, playerId, bomb.ownerId);
        }
      }

      await publishExplosion(
        serverId,
        state.id,
        explosion,
        destroyedBlocks,
        killedPlayers,
        spawnedPowerUps,
      );
    }

    // 6. Process active explosions (countdown, player damage)
    const explosionKills = processExplosions(state);
    for (const { playerId, killedBy } of explosionKills) {
      await publishPlayerDied(serverId, state.id, playerId, killedBy);
    }

    // 7. Update time remaining
    if (state.settings.timeLimit > 0) {
      const elapsed = (now - state.startedAt) / 1000;
      state.timeRemaining = Math.max(0, state.settings.timeLimit - elapsed);

      // TODO: Implement sudden death if enabled
    }

    // 8. Check win condition
    const alivePlayers = state.players.filter((p) => p.alive);
    if (alivePlayers.length <= 1) {
      await this.endGame(instance, alivePlayers[0]?.id || null);
      return;
    }

    // Check time limit
    if (state.timeRemaining !== null && state.timeRemaining <= 0) {
      // Time's up - player with most kills wins, or draw
      await this.endGame(instance, null); // Draw for now
      return;
    }

    // 9. Increment tick
    state.tick++;

    // 10. Broadcast state (throttled)
    const lastBroadcast = this.lastBroadcast.get(state.id) || 0;
    if (now - lastBroadcast >= BROADCAST_INTERVAL) {
      const delta = this.createStateDelta(state);
      await publishGameState(serverId, state.id, state.tick, delta);
      this.lastBroadcast.set(state.id, now);
    }
  }

  /**
   * Process queued player inputs
   */
  private processInputs(instance: GameInstance): void {
    const state = instance.state!;
    const inputs = instance.inputQueue.splice(0); // Drain queue

    for (const input of inputs) {
      const player = state.players.find((p) => p.id === input.playerId);
      if (!player || !player.alive) {
        continue;
      }

      switch (input.type) {
        case "move":
          if (input.direction) {
            player.direction = input.direction;
            player.moving = true;
          }
          break;

        case "stop_move":
          if (input.direction === player.direction) {
            player.moving = false;
            player.direction = "none";
          }
          break;

        case "bomb":
          this.placeBomb(instance, player);
          break;
      }
    }
  }

  /**
   * Place a bomb for a player
   */
  private async placeBomb(
    instance: GameInstance,
    player: PlayerState,
  ): Promise<void> {
    const state = instance.state!;

    // Check if player has bombs available
    if (player.bombs <= 0) {
      return;
    }

    // Get grid position (round to nearest cell)
    const gridX = Math.round(player.x);
    const gridY = Math.round(player.y);

    // Check if cell is walkable
    const cell = state.map.cells[gridY]?.[gridX];
    if (cell === undefined || !isWalkable(cell)) {
      return; // Can't place bomb on non-walkable tiles
    }

    // Check if there's already a bomb at this position
    const existingBomb = state.bombs.find(
      (b) => b.x === gridX && b.y === gridY,
    );
    if (existingBomb) {
      return;
    }

    // Create bomb
    const bomb: Bomb = {
      id: crypto.randomUUID(),
      x: gridX,
      y: gridY,
      ownerId: player.id,
      range: player.range,
      ticksRemaining: GAME_CONSTANTS.BOMB_FUSE_TICKS,
      placedAt: Date.now(),
    };

    state.bombs.push(bomb);
    player.bombs--;

    await publishBombPlaced(instance.lobby.serverId, state.id, bomb);
  }

  /**
   * Start a game (transition from lobby to playing)
   */
  async startGame(gameId: string): Promise<void> {
    const instance = sessionManager.getGame(gameId);
    if (!instance) {
      throw new Error("Game not found");
    }

    if (instance.lobby.status !== "waiting") {
      throw new Error("Game is not in waiting state");
    }

    if (!sessionManager.canStartGame(gameId)) {
      throw new Error("Not all players are ready or not enough players");
    }

    // Load the map
    const map = await mapLoader.getMap(instance.lobby.mapId);
    if (!map) {
      throw new Error("Map not found");
    }

    // Create initial game state
    const now = Date.now();
    const players: PlayerState[] = instance.lobby.players.map((lobbyPlayer) => {
      const spawnPoint = map.spawnPoints[lobbyPlayer.spawnIndex]!;
      return {
        id: lobbyPlayer.id,
        username: lobbyPlayer.username,
        avatarUrl: lobbyPlayer.avatarUrl,
        color: lobbyPlayer.color,
        x: spawnPoint.x + 0.5, // Center of tile
        y: spawnPoint.y + 0.5, // Center of tile
        direction: "none" as Direction,
        moving: false,
        alive: true,
        bombs: instance.lobby.settings.initialBombs,
        maxBombs: instance.lobby.settings.initialBombs,
        range: instance.lobby.settings.initialRange,
        speed: 1.0,
        spawnIndex: lobbyPlayer.spawnIndex,
      };
    });

    const state: GameState = {
      id: gameId,
      channelId: instance.lobby.channelId,
      serverId: instance.lobby.serverId,
      status: "playing",
      tick: 0,
      map: mapLoader.cloneMap(map),
      players,
      bombs: [],
      explosions: [],
      powerUps: [],
      settings: instance.lobby.settings,
      startedAt: now,
      timeRemaining:
        instance.lobby.settings.timeLimit > 0
          ? instance.lobby.settings.timeLimit
          : null,
    };

    instance.state = state;
    instance.lobby.status = "playing";

    await publishGameStarted(instance.lobby.serverId, gameId, state);
  }

  /**
   * End a game
   */
  private async endGame(
    instance: GameInstance,
    winnerId: string | null,
  ): Promise<void> {
    const state = instance.state!;
    instance.lobby.status = "ended";
    state.status = "ended";

    const duration = Date.now() - state.startedAt;

    // Calculate stats for each player
    const playerStats = state.players.map((player, index) => {
      const alivePlayers = state.players.filter((p) => p.alive);
      let placement = state.players.length;

      if (player.alive) {
        placement = 1;
      } else {
        // Dead players ranked by survival time (approximated)
        const deadPlayers = state.players.filter((p) => !p.alive);
        placement = alivePlayers.length + deadPlayers.indexOf(player) + 1;
      }

      return {
        playerId: player.id,
        username: player.username,
        placement,
        kills: 0, // TODO: Track kills properly
        deaths: player.alive ? 0 : 1,
        bombsPlaced: 0, // TODO: Track bombs placed
        powerUpsCollected: 0, // TODO: Track power-ups
        blocksDestroyed: 0, // TODO: Track blocks
        survivalTimeMs: player.alive ? duration : duration, // TODO: Track actual survival time
      };
    });

    const stats = {
      duration,
      players: playerStats,
    };

    await publishGameEnded(instance.lobby.serverId, state.id, winnerId, stats);

    // TODO: Save stats to database

    // Clean up after a delay
    setTimeout(() => {
      sessionManager.removeGame(state.id);
      this.lastBroadcast.delete(state.id);
    }, 10000); // Keep game data for 10 seconds for final state queries
  }

  /**
   * Create a delta update for broadcasting
   */
  private createStateDelta(state: GameState): GameStateDelta {
    return {
      tick: state.tick,
      players: state.players.map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        direction: p.direction,
        moving: p.moving,
        alive: p.alive,
        bombs: p.bombs,
      })),
      bombs: state.bombs,
      explosions: state.explosions,
      powerUps: state.powerUps,
      timeRemaining: state.timeRemaining,
    };
  }
}
