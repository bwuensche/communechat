// Agent Memory Service (F038)
// Persistent key-value storage per agent user (actors.actor_type = 'agent').
// Resolution: userId -> user_type check -> CRUD on agent_memory table.

import { db, agentMemory, actors } from "@commune/db";
import { eq, and, sql } from "drizzle-orm";
import type { AgentMemoryEntry } from "@commune/types";
import { type Result, ok, err } from "../../platform/result";
import { getLogger } from "@commune/utils/logger";
import { escapeLikePattern } from "@commune/gateway-shared";
import type { MetricsCounter } from "@commune/gateway-shared";

const log = getLogger(["commune", "gateway", "agents"]);

let agentMemoryOpsCounter: MetricsCounter | null = null;
export function setAgentMemoryMetrics(c: MetricsCounter): void {
  agentMemoryOpsCounter = c;
}

// Error types
export type MemoryErrorCode =
  | "NOT_AN_AGENT"
  | "KEY_NOT_FOUND"
  | "INVALID_INPUT";

export type MemoryResult<T> = Result<T, MemoryErrorCode>;

/**
 * Verify that a user ID belongs to an agent user (user_type = 'agent').
 * Returns the userId on success for convenient chaining.
 */
export async function verifyAgentUser(
  userId: string,
): Promise<MemoryResult<string>> {
  const user = await db.query.users.findFirst({
    where: eq(actors.id, userId),
    columns: { id: true, actorType: true },
  });

  const isAgent = user?.actorType === "agent";

  if (!user || !isAgent) {
    return err("NOT_AN_AGENT", "User is not an agent");
  }

  return ok(user.id);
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
      return err("KEY_NOT_FOUND", `Key "${key}" not found`);
    }

    agentMemoryOpsCounter?.inc({ type: "get" });
    log.debug("Agent memory key read", { userId, key });
    return ok({
      key: entry.key,
      value: entry.value,
      createdAt: entry.createdAt?.toISOString() ?? new Date().toISOString(),
      updatedAt: entry.updatedAt?.toISOString() ?? new Date().toISOString(),
    });
  } catch (error) {
    log.error("Failed to get memory value", { error });
    return err("INVALID_INPUT", "Failed to get memory value");
  }
}

/**
 * Set a memory value (upsert -- create or update).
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
      return err("INVALID_INPUT", "Failed to set memory value");
    }

    agentMemoryOpsCounter?.inc({ type: "set" });
    log.debug("Agent memory key set", { userId, key });
    return ok({
      key: entry.key,
      value: entry.value,
      createdAt: entry.createdAt?.toISOString() ?? new Date().toISOString(),
      updatedAt: entry.updatedAt?.toISOString() ?? new Date().toISOString(),
    });
  } catch (error) {
    log.error("Failed to set memory value", { error });
    return err("INVALID_INPUT", "Failed to set memory value");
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
      return err("KEY_NOT_FOUND", `Key "${key}" not found`);
    }

    agentMemoryOpsCounter?.inc({ type: "delete" });
    log.debug("Agent memory key deleted", { userId, key });
    return ok(true);
  } catch (error) {
    log.error("Failed to delete memory value", { error });
    return err("INVALID_INPUT", "Failed to delete memory value");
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
        .where(
          and(
            condition,
            sql`${agentMemory.key} LIKE ${escapeLikePattern(prefix) + "%"} ESCAPE '\\'`,
          ),
        )
        .orderBy(agentMemory.key);
    } else {
      results = await db
        .select({ key: agentMemory.key })
        .from(agentMemory)
        .where(condition)
        .orderBy(agentMemory.key);
    }

    agentMemoryOpsCounter?.inc({ type: "list" });
    log.debug("Agent memory keys listed", { userId, prefix });
    return ok(results.map((r) => r.key));
  } catch (error) {
    log.error("Failed to list memory keys", { error });
    return err("INVALID_INPUT", "Failed to list memory keys");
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

    return ok(
      entries.map((e) => ({
        key: e.key,
        value: e.value,
        createdAt: e.createdAt?.toISOString() ?? new Date().toISOString(),
        updatedAt: e.updatedAt?.toISOString() ?? new Date().toISOString(),
      })),
    );
  } catch (error) {
    log.error("Failed to get all memory entries", { error });
    return err("INVALID_INPUT", "Failed to get all memory entries");
  }
}
