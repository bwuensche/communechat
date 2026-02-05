// Trigger detection service - listens for messages via Redis and dispatches to webhooks

import type { BotRecord } from "@commune/db/schema";
import {
  subscribeToServer,
  type MessageNewEvent,
  type RedisEvent,
} from "../lib/pubsub";
import { dispatchToBot } from "./webhook-service";
import * as botService from "./bot-service";

// In-memory state
const serverBots = new Map<string, Map<string, BotRecord>>(); // serverId -> (botId -> bot)
const botUserIds = new Set<string>(); // All bot user IDs for loop prevention
const serverUnsubscribers = new Map<string, () => void>(); // serverId -> unsubscribe fn

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Check if a message triggers a bot via keyword match.
 */
function matchesKeyword(content: string, keywords: string[]): boolean {
  for (const keyword of keywords) {
    const pattern = new RegExp(`\\b${escapeRegex(keyword)}\\b`, "i");
    if (pattern.test(content)) {
      return true;
    }
  }
  return false;
}

/**
 * Handle a message:new event from Redis.
 */
function handleMessageEvent(serverId: string, event: RedisEvent): void {
  if (event.type !== "message:new") return;

  const msgEvent = event as MessageNewEvent;
  const authorId = msgEvent.message.author.id;

  // Loop prevention: skip messages from bots
  if (botUserIds.has(authorId)) return;

  const botsForServer = serverBots.get(serverId);
  if (!botsForServer || botsForServer.size === 0) return;

  for (const bot of botsForServer.values()) {
    if (!bot.enabled) continue;

    const triggers = bot.config?.triggers;
    if (!triggers) continue;

    let triggerType: "mention" | "keyword" | null = null;

    // Check mention trigger
    if (
      triggers.onMention &&
      msgEvent.message.mentionsUserIds?.includes(bot.userId)
    ) {
      triggerType = "mention";
    }

    // Check keyword trigger
    if (
      !triggerType &&
      triggers.keywords &&
      triggers.keywords.length > 0 &&
      matchesKeyword(msgEvent.message.content, triggers.keywords)
    ) {
      triggerType = "keyword";
    }

    if (triggerType) {
      // Dispatch asynchronously - don't block the Redis handler
      dispatchToBot(bot, msgEvent, serverId, triggerType).catch((err) => {
        console.error(`[bots] Dispatch failed for bot ${bot.id}:`, err);
      });
    }
  }
}

/**
 * Subscribe to Redis for a specific server.
 */
async function subscribeServer(serverId: string): Promise<void> {
  if (serverUnsubscribers.has(serverId)) return;

  const unsubscribe = await subscribeToServer(serverId, (event) => {
    handleMessageEvent(serverId, event);
  });

  serverUnsubscribers.set(serverId, unsubscribe);
}

/**
 * Unsubscribe from a server if no bots remain.
 */
function maybeUnsubscribeServer(serverId: string): void {
  const botsForServer = serverBots.get(serverId);
  if (!botsForServer || botsForServer.size === 0) {
    const unsubscribe = serverUnsubscribers.get(serverId);
    if (unsubscribe) {
      unsubscribe();
      serverUnsubscribers.delete(serverId);
    }
    serverBots.delete(serverId);
  }
}

/**
 * Start the trigger service: load all enabled bots and subscribe to their servers.
 */
async function start(): Promise<void> {
  console.log("[bots] Starting trigger service...");

  const allBots = await botService.getAllEnabledBots();

  for (const bot of allBots) {
    // Track bot
    if (!serverBots.has(bot.serverId)) {
      serverBots.set(bot.serverId, new Map());
    }
    serverBots.get(bot.serverId)!.set(bot.id, bot);
    botUserIds.add(bot.userId);
  }

  // Subscribe to all servers that have bots
  const serverIds = [...serverBots.keys()];
  await Promise.all(serverIds.map(subscribeServer));

  console.log(
    `[bots] Trigger service started: ${allBots.length} bots across ${serverIds.length} servers`,
  );
}

/**
 * Add a bot to the trigger service (called after CRUD create).
 */
function addBot(bot: BotRecord): void {
  if (!serverBots.has(bot.serverId)) {
    serverBots.set(bot.serverId, new Map());
  }
  serverBots.get(bot.serverId)!.set(bot.id, bot);
  botUserIds.add(bot.userId);

  // Subscribe to server if not already
  subscribeServer(bot.serverId).catch((err) => {
    console.error(`[bots] Failed to subscribe to server ${bot.serverId}:`, err);
  });
}

/**
 * Update a bot in the trigger service (called after CRUD update).
 */
function updateBot(bot: BotRecord): void {
  const botsForServer = serverBots.get(bot.serverId);
  if (botsForServer) {
    botsForServer.set(bot.id, bot);
  }
}

/**
 * Remove a bot from the trigger service (called after CRUD delete).
 */
function removeBot(botId: string, serverId: string, userId: string): void {
  const botsForServer = serverBots.get(serverId);
  if (botsForServer) {
    botsForServer.delete(botId);
  }
  botUserIds.delete(userId);
  maybeUnsubscribeServer(serverId);
}

export const triggerService = {
  start,
  addBot,
  updateBot,
  removeBot,
};
