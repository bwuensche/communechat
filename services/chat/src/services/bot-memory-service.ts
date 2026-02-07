// Bot Memory Service (F038)
// Persistent key-value storage per bot, accessible via JWT auth.
// Resolution: userId → bots table → botId → CRUD on bot_memory table.

import { db, bots, botMemory } from "@commune/db";
import { eq, and, sql } from "drizzle-orm";
import type { BotMemoryEntry } from "@commune/types";

// Error types
export type MemoryErrorCode = "NOT_A_BOT" | "KEY_NOT_FOUND" | "INVALID_INPUT";

export interface MemoryError {
  code: MemoryErrorCode;
  message: string;
}

export type MemoryResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: MemoryError };

/**
 * Resolve a user ID to a bot ID.
 * Bots authenticate with JWTs that contain their user account's userId.
 * We look up the bots table to find the corresponding botId.
 */
export async function getBotIdForUser(
  userId: string,
): Promise<MemoryResult<string>> {
  const bot = await db.query.bots.findFirst({
    where: eq(bots.userId, userId),
  });

  if (!bot) {
    return {
      ok: false,
      error: { code: "NOT_A_BOT", message: "User is not a bot" },
    };
  }

  return { ok: true, value: bot.id };
}

/**
 * Get a single memory value by key.
 */
export async function getMemoryValue(
  botId: string,
  key: string,
): Promise<MemoryResult<BotMemoryEntry>> {
  try {
    const entry = await db.query.botMemory.findFirst({
      where: and(eq(botMemory.botId, botId), eq(botMemory.key, key)),
    });

    if (!entry) {
      return {
        ok: false,
        error: { code: "KEY_NOT_FOUND", message: `Key "${key}" not found` },
      };
    }

    return {
      ok: true,
      value: {
        key: entry.key,
        value: entry.value,
        createdAt: entry.createdAt?.toISOString() ?? new Date().toISOString(),
        updatedAt: entry.updatedAt?.toISOString() ?? new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error("Failed to get memory value:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to get memory value" },
    };
  }
}

/**
 * Set a memory value (upsert — create or update).
 */
export async function setMemoryValue(
  botId: string,
  key: string,
  value: unknown,
): Promise<MemoryResult<BotMemoryEntry>> {
  try {
    const [entry] = await db
      .insert(botMemory)
      .values({
        botId,
        key,
        value,
      })
      .onConflictDoUpdate({
        target: [botMemory.botId, botMemory.key],
        set: {
          value,
          updatedAt: sql`now()`,
        },
      })
      .returning();

    if (!entry) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to set memory value" },
      };
    }

    return {
      ok: true,
      value: {
        key: entry.key,
        value: entry.value,
        createdAt: entry.createdAt?.toISOString() ?? new Date().toISOString(),
        updatedAt: entry.updatedAt?.toISOString() ?? new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error("Failed to set memory value:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to set memory value" },
    };
  }
}

/**
 * Delete a memory value by key.
 */
export async function deleteMemoryValue(
  botId: string,
  key: string,
): Promise<MemoryResult<boolean>> {
  try {
    const result = await db
      .delete(botMemory)
      .where(and(eq(botMemory.botId, botId), eq(botMemory.key, key)))
      .returning({ id: botMemory.id });

    if (result.length === 0) {
      return {
        ok: false,
        error: { code: "KEY_NOT_FOUND", message: `Key "${key}" not found` },
      };
    }

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to delete memory value:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to delete memory value",
      },
    };
  }
}

/**
 * List memory keys, optionally filtered by prefix.
 * Uses the varchar_pattern_ops index for efficient LIKE 'prefix%' queries.
 */
export async function listMemoryKeys(
  botId: string,
  prefix?: string,
): Promise<MemoryResult<string[]>> {
  try {
    const condition = eq(botMemory.botId, botId);

    let results;
    if (prefix) {
      results = await db
        .select({ key: botMemory.key })
        .from(botMemory)
        .where(and(condition, sql`${botMemory.key} LIKE ${prefix + "%"}`))
        .orderBy(botMemory.key);
    } else {
      results = await db
        .select({ key: botMemory.key })
        .from(botMemory)
        .where(condition)
        .orderBy(botMemory.key);
    }

    return { ok: true, value: results.map((r) => r.key) };
  } catch (error) {
    console.error("Failed to list memory keys:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to list memory keys" },
    };
  }
}

/**
 * Get all memory entries for a bot.
 */
export async function getAllMemoryEntries(
  botId: string,
): Promise<MemoryResult<BotMemoryEntry[]>> {
  try {
    const entries = await db
      .select()
      .from(botMemory)
      .where(eq(botMemory.botId, botId))
      .orderBy(botMemory.key);

    return {
      ok: true,
      value: entries.map((e) => ({
        key: e.key,
        value: e.value,
        createdAt: e.createdAt?.toISOString() ?? new Date().toISOString(),
        updatedAt: e.updatedAt?.toISOString() ?? new Date().toISOString(),
      })),
    };
  } catch (error) {
    console.error("Failed to get all memory entries:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to get all memory entries",
      },
    };
  }
}
