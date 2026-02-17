// Agent Memory Service (F038)
// Persistent key-value storage per agent user (users.isBot = true).
// Resolution: userId → users.isBot check → CRUD on agent_memory table.

import { db, agentMemory, users } from "@commune/db";
import { eq, and, sql } from "drizzle-orm";
import type { AgentMemoryEntry } from "@commune/types";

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
 * Verify that a user ID belongs to an agent user (users.isBot = true).
 * Returns the userId on success for convenient chaining.
 */
export async function verifyAgentUser(
  userId: string,
): Promise<MemoryResult<string>> {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { id: true, isBot: true, userType: true },
  });

  // F045: Check user_type IN ('bot', 'agent') for broader compatibility
  const isAgent =
    user?.isBot || user?.userType === "bot" || user?.userType === "agent";

  if (!user || !isAgent) {
    return {
      ok: false,
      error: { code: "NOT_A_BOT", message: "User is not an agent" },
    };
  }

  return { ok: true, value: user.id };
}

/**
 * Get a single memory value by key.
 */
export async function getMemoryValue(
  userId: string,
  key: string,
): Promise<MemoryResult<AgentMemoryEntry>> {
  try {
    const entry = await db.query.agentMemory.findFirst({
      where: and(eq(agentMemory.userId, userId), eq(agentMemory.key, key)),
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
  userId: string,
  key: string,
  value: unknown,
): Promise<MemoryResult<AgentMemoryEntry>> {
  try {
    const [entry] = await db
      .insert(agentMemory)
      .values({
        userId,
        key,
        value,
      })
      .onConflictDoUpdate({
        target: [agentMemory.userId, agentMemory.key],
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
  userId: string,
  key: string,
): Promise<MemoryResult<boolean>> {
  try {
    const result = await db
      .delete(agentMemory)
      .where(and(eq(agentMemory.userId, userId), eq(agentMemory.key, key)))
      .returning({ id: agentMemory.id });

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
  userId: string,
  prefix?: string,
): Promise<MemoryResult<string[]>> {
  try {
    const condition = eq(agentMemory.userId, userId);

    let results;
    if (prefix) {
      results = await db
        .select({ key: agentMemory.key })
        .from(agentMemory)
        .where(and(condition, sql`${agentMemory.key} LIKE ${prefix + "%"}`))
        .orderBy(agentMemory.key);
    } else {
      results = await db
        .select({ key: agentMemory.key })
        .from(agentMemory)
        .where(condition)
        .orderBy(agentMemory.key);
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
 * Get all memory entries for an agent user.
 */
export async function getAllMemoryEntries(
  userId: string,
): Promise<MemoryResult<AgentMemoryEntry[]>> {
  try {
    const entries = await db
      .select()
      .from(agentMemory)
      .where(eq(agentMemory.userId, userId))
      .orderBy(agentMemory.key);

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
