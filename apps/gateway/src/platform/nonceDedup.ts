// Message nonce dedup helper (F062)
//
// Backs the idempotency contract on message POST paths. A retried POST that
// carries the same (scope_type, scope_id, author_id, nonce) triple hits the
// `message_nonces` table's unique index and resolves to the originally stored
// message row instead of inserting a duplicate.
//
// See docs/features/f062-message-nonce-idempotency.md for the full contract
// and the Phase 0 discovery notes in docs/plans/F062-*.md for why `thread` is
// a distinct scope from `channel`.
//
// Callers use this helper via two entry points:
//   1. `lookupMessageNonce(...)` — cheap pre-check on the send path. If the
//      result is `{ kind: "hit", messageId }`, the caller fetches that message
//      row and returns it as the create result, skipping all the expensive
//      work (permission check, mention extraction, link previews).
//   2. `insertMessageNonce(...)` — recorded at the end of a successful insert.
//      If two near-simultaneous requests race into the same nonce, the unique
//      constraint rejects the second one, this helper catches that, and
//      returns `{ kind: "raced" }` so the caller can re-run `lookupMessageNonce`
//      to pick up the winner's `messageId`.

import { createHash } from "node:crypto";
import { db, messageNonces } from "@commune/db";
import { and, eq } from "drizzle-orm";
import type { Logger } from "@commune/utils/logger";
import { pubsubLog } from "./logger";

/**
 * Narrow executor shape compatible with both `db` and a drizzle `tx`.
 * Both expose `.insert(table).values(row)` with compatible runtime behavior,
 * even though their Drizzle types are parameterized differently.
 */
type NonceInsertExecutor = Pick<typeof db, "insert">;

export type MessageNonceScope = "channel" | "dm" | "thread";

export interface NonceDedupLookupResult {
  /** "hit" = an existing message_id was found for this nonce. "miss" = none. */
  kind: "hit" | "miss";
  /** Populated only when `kind === "hit"`. */
  messageId?: string;
}

export interface NonceDedupInsertResult {
  /**
   * "inserted" = we stored the nonce row.
   * "raced" = another request beat us to the unique index; the caller should
   * re-run `lookupMessageNonce` to pick up the winner.
   */
  kind: "inserted" | "raced";
}

export interface NonceDedupKey {
  scopeType: MessageNonceScope;
  scopeId: string;
  authorId: string;
  nonce: string;
}

export type InsertMessageNonceParams = NonceDedupKey & {
  messageId: string;
};

/**
 * Look up a stored message id by nonce. Cheap; one indexed read.
 */
export async function lookupMessageNonce(
  key: NonceDedupKey,
): Promise<NonceDedupLookupResult> {
  const rows = await db
    .select({ messageId: messageNonces.messageId })
    .from(messageNonces)
    .where(
      and(
        eq(messageNonces.scopeType, key.scopeType),
        eq(messageNonces.scopeId, key.scopeId),
        eq(messageNonces.authorId, key.authorId),
        eq(messageNonces.nonce, key.nonce),
      ),
    )
    .limit(1);

  const found = rows[0];
  if (!found) return { kind: "miss" };
  return { kind: "hit", messageId: found.messageId };
}

/**
 * Record the nonce → message_id mapping. Returns "raced" if the unique
 * constraint rejects the insert (another request beat us).
 *
 * The optional `executor` lets the caller participate in an existing drizzle
 * transaction — pass the `tx` handle from `db.transaction(async (tx) => …)`
 * so the message insert and nonce insert commit atomically. Defaults to the
 * top-level `db` for callers that don't need transactional guarantees.
 */
export async function insertMessageNonce(
  params: InsertMessageNonceParams,
  executor: NonceInsertExecutor = db,
): Promise<NonceDedupInsertResult> {
  try {
    await executor.insert(messageNonces).values({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      authorId: params.authorId,
      nonce: params.nonce,
      messageId: params.messageId,
    });
    return { kind: "inserted" };
  } catch (error) {
    if (isUniqueConstraintViolation(error)) {
      pubsubLog.debug("Nonce insert raced", {
        scopeType: params.scopeType,
        scopeId: params.scopeId,
        authorId: params.authorId,
        // Nonce itself is safe to log at debug — it is a client-generated
        // dedup token, not a credential.
        nonce: params.nonce,
      });
      return { kind: "raced" };
    }
    throw error;
  }
}

/**
 * Thrown by `assertNonceInsert` when the unique constraint fires inside a
 * transaction. Callers catch it outside the transaction, re-run
 * `lookupMessageNonce` to find the winner's `message_id`, and resolve.
 */
export class NonceRaceError extends Error {
  override readonly name = "NonceRaceError";
  constructor(public readonly key: NonceDedupKey) {
    super(
      `Nonce race detected for ${key.scopeType}:${key.scopeId}:${key.authorId}`,
    );
  }
}

/**
 * Insert a nonce row inside a transaction. Throws `NonceRaceError` on unique
 * violation so the caller's `db.transaction(...)` block is rolled back by
 * drizzle. Re-throws any other error unchanged.
 *
 * Use this inside `db.transaction(async (tx) => …)` alongside the message
 * insert. Use `insertMessageNonce` outside a transaction.
 */
export async function assertNonceInsert(
  executor: NonceInsertExecutor,
  params: InsertMessageNonceParams,
): Promise<void> {
  try {
    await executor.insert(messageNonces).values({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      authorId: params.authorId,
      nonce: params.nonce,
      messageId: params.messageId,
    });
  } catch (error) {
    if (isUniqueConstraintViolation(error)) {
      throw new NonceRaceError({
        scopeType: params.scopeType,
        scopeId: params.scopeId,
        authorId: params.authorId,
        nonce: params.nonce,
      });
    }
    throw error;
  }
}

/**
 * Log a structured warning when a nonce retry-hit carries different content
 * than the stored row. Hashes both payloads with sha256 and logs only the
 * digests — never the raw bodies — so the plugin never leaks message content
 * to log pipelines. No-op when the two contents are byte-identical.
 *
 * Shared across `modules/{messages,dms,threads}/service.ts`. Before this
 * helper existed, each service inlined the same sha256 + log call and the
 * thread service duplicated it twice (once on the pre-check hit, once on
 * the race-resolution path).
 */
export function logNonceContentMismatch(
  log: Logger,
  params: {
    nonce: string;
    scopeType: MessageNonceScope;
    scopeId: string;
    storedContent: string;
    incomingContent: string;
  },
): void {
  if (params.storedContent === params.incomingContent) return;
  const storedHash = createHash("sha256")
    .update(params.storedContent)
    .digest("hex");
  const incomingHash = createHash("sha256")
    .update(params.incomingContent)
    .digest("hex");
  log.warn("nonce content mismatch on retry", {
    nonce: params.nonce,
    scopeType: params.scopeType,
    scopeId: params.scopeId,
    storedHash,
    incomingHash,
  });
}

/**
 * Postgres unique_violation error detection. postgres.js surfaces the SQLSTATE
 * as `error.code === "23505"`. We also accept the drizzle-ORM shape where the
 * cause chain carries the same code.
 */
function isUniqueConstraintViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: unknown; cause?: unknown };
  if (e.code === "23505") return true;
  if (e.cause && typeof e.cause === "object") {
    const cause = e.cause as { code?: unknown };
    if (cause.code === "23505") return true;
  }
  return false;
}
