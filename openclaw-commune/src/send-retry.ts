/**
 * Outbound send retry logic (unblocked by Commune F062).
 *
 * Wraps an HTTP-backed send operation with bounded exponential-backoff retry.
 * Safe because:
 *
 *   1. Commune now dedupes message POSTs by `(scope_type, scope_id, author_id, nonce)`
 *      at the database layer (F062). A retried POST that carries the same nonce
 *      returns the originally stored row instead of creating a duplicate.
 *   2. The plugin's `ensureNonce` helper in `outbound.ts` sets a stable UUID-v4
 *      per logical send BEFORE the retry wrapper runs, so every attempt carries
 *      the same nonce — exactly what Commune's dedup table relies on.
 *   3. The retry wrapper runs INSIDE the F061 token-bucket's work unit, so a
 *      single bucket slot covers all attempts. Retries do not consume additional
 *      outbound rate-limit capacity.
 *
 * DO NOT introduce a retry wrapper anywhere that generates a fresh nonce per
 * attempt. That re-opens the double-post window F062 closed.
 */

import { HttpStatusError } from "./runtime.js";

export interface RetryOptions {
  /** Maximum total attempts (first try + retries). Default: 3. */
  maxAttempts: number;
  /** Base delay in ms before the second attempt. Default: 200. */
  baseDelayMs: number;
  /** Upper bound on any single delay, to avoid runaway backoff. Default: 2000. */
  maxDelayMs: number;
  /**
   * Upper bound on a `Retry-After` wait. Separate from `maxDelayMs` because
   * the server may legitimately ask us to wait tens of seconds — longer than
   * our own backoff cap — and obeying that is the polite thing to do. Default: 30000. */
  maxRetryAfterMs: number;
}

export const DEFAULT_RETRY_OPTIONS: RetryOptions = {
  maxAttempts: 3,
  baseDelayMs: 200,
  maxDelayMs: 2000,
  maxRetryAfterMs: 30_000,
};

/**
 * Classify an error as retryable vs non-retryable. Conservative — unknown
 * errors are treated as non-retryable to avoid masking real bugs.
 *
 * Retryable:
 *   - HttpStatusError with status 5xx (server error)
 *   - HttpStatusError with status 429 (rate limited)
 *   - AbortError (fetch timeout via the 30s AbortController in runtime.ts)
 *   - TypeError (Bun/Node fetch throws this on DNS / connection failure)
 *   - Error with node-style `code` in { ECONNREFUSED, ECONNRESET, ETIMEDOUT, ENOTFOUND, EHOSTUNREACH, ENETUNREACH }
 *
 * Non-retryable:
 *   - HttpStatusError with 4xx (except 429) — client bugs, don't retry
 *   - Plain Error with no classification signal — unknown, assume bug
 *   - null / undefined / non-Error throwables
 */
export function isRetryable(err: unknown): boolean {
  if (err == null || typeof err !== "object") return false;

  if (err instanceof HttpStatusError) {
    if (err.status === 429) return true;
    return err.status >= 500 && err.status < 600;
  }

  const asErr = err as { name?: unknown; code?: unknown };

  // Fetch timeout (AbortSignal)
  if (asErr.name === "AbortError") return true;

  // Node.js network error codes
  if (typeof asErr.code === "string") {
    const retryableCodes = new Set([
      "ECONNREFUSED",
      "ECONNRESET",
      "ETIMEDOUT",
      "ENOTFOUND",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "EPIPE",
      "EAI_AGAIN",
    ]);
    if (retryableCodes.has(asErr.code)) return true;
  }

  // Bun/Node fetch network failure: throws TypeError("fetch failed")
  if (err instanceof TypeError) return true;

  return false;
}

/**
 * Execute `operation` with bounded exponential-backoff retry. Caller is
 * responsible for ensuring `operation` is idempotent under retry — for
 * outbound message sends that means calling `ensureNonce` ONCE before
 * entering the retry loop so every attempt carries the same nonce.
 */
export async function sendWithRetry<T>(
  operation: () => Promise<T>,
  options: Partial<RetryOptions> = {},
): Promise<T> {
  const opts: RetryOptions = { ...DEFAULT_RETRY_OPTIONS, ...options };

  let lastError: unknown;
  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const isLastAttempt = attempt >= opts.maxAttempts;
      if (isLastAttempt || !isRetryable(error)) {
        throw error;
      }
      // Exponential backoff: base * 2^(attempt-1), capped at maxDelayMs.
      const backoff = Math.min(
        opts.baseDelayMs * Math.pow(2, attempt - 1),
        opts.maxDelayMs,
      );
      // If the error carries a `Retry-After` value (429 / 503), use it as a
      // FLOOR — when the server is flapping we don't want to undercut our
      // own backoff, but we also must not retry faster than the server
      // asked. Cap the server's ask at `maxRetryAfterMs` so a misbehaving
      // upstream can't force us to sleep for minutes.
      let delay = backoff;
      if (error instanceof HttpStatusError && error.retryAfterMs != null) {
        const cappedRetryAfter = Math.min(
          error.retryAfterMs,
          opts.maxRetryAfterMs,
        );
        delay = Math.max(backoff, cappedRetryAfter);
      }
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }
  }

  // Unreachable in practice — the loop always either returns or throws.
  // The throw is kept so TypeScript's control-flow analysis resolves the
  // return type without a non-null assertion.
  throw lastError;
}
