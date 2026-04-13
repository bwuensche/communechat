/**
 * Per-account outbound token-bucket queue.
 *
 * Paces agent outbound sends so a runaway loop can't flood the Commune server
 * the plugin is running against. Uses a classic token-bucket with:
 *   - `sustainedPerSecond` tokens refilled continuously (default 10/s)
 *   - `burst` tokens of capacity so tight loops can still land their first N
 *     sends immediately (default 20)
 *   - `maxQueue` pending sends after which further enqueues reject SYNCHRONOUSLY
 *     with OutboundQueueOverflowError — no unbounded buffering
 *
 * No new dependencies, no timers-per-enqueue; the next drain is scheduled from
 * the single pending setTimeout that services the queue.
 */

export interface TokenBucketOptions {
  sustainedPerSecond: number;
  burst: number;
  maxQueue: number;
}

export const DEFAULT_BUCKET_OPTIONS: TokenBucketOptions = {
  sustainedPerSecond: 10,
  burst: 20,
  maxQueue: 100,
};

/**
 * Synchronous rejection thrown when the pending queue exceeds `maxQueue`.
 * Callers can match on `.name === "OutboundQueueOverflowError"` or instanceof.
 */
export class OutboundQueueOverflowError extends Error {
  readonly name = "OutboundQueueOverflowError";
  constructor(
    public readonly accountId: string,
    public readonly pending: number,
    public readonly maxQueue: number,
  ) {
    super(
      `Outbound queue for account "${accountId}" is full (${pending}/${maxQueue} pending)`,
    );
  }
}

interface QueueItem<T> {
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

/**
 * Internal per-account bucket state. Exported only for tests.
 */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;
  private readonly queue: QueueItem<unknown>[] = [];
  private drainTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    public readonly accountId: string,
    public readonly options: TokenBucketOptions,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = options.burst;
    this.lastRefill = now();
  }

  /** Number of currently pending (not yet executing) items. */
  get pending(): number {
    return this.queue.length;
  }

  /** Enqueue a function. Resolves with its return value; rejects if it throws. */
  enqueue<T>(run: () => Promise<T>): Promise<T> {
    if (this.queue.length >= this.options.maxQueue) {
      // Synchronous rejection — no promise, no await ceremony. The caller
      // learns about overflow immediately.
      throw new OutboundQueueOverflowError(
        this.accountId,
        this.queue.length,
        this.options.maxQueue,
      );
    }

    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        run: run as () => Promise<unknown>,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.drain();
    });
  }

  private refill(): void {
    const nowMs = this.now();
    const elapsed = nowMs - this.lastRefill;
    if (elapsed <= 0) return;
    const refillRate = this.options.sustainedPerSecond / 1000; // tokens per ms
    const add = elapsed * refillRate;
    this.tokens = Math.min(this.options.burst, this.tokens + add);
    this.lastRefill = nowMs;
  }

  private drain(): void {
    this.refill();

    while (this.queue.length > 0 && this.tokens >= 1) {
      this.tokens -= 1;
      const item = this.queue.shift()!;
      // Fire off the work without awaiting — queue ordering is preserved by the
      // shift-on-dispatch discipline, not by awaiting each call in sequence.
      Promise.resolve()
        .then(() => item.run())
        .then(
          (value) => item.resolve(value),
          (err) => item.reject(err),
        );
    }

    if (this.queue.length === 0) {
      if (this.drainTimer) {
        clearTimeout(this.drainTimer);
        this.drainTimer = null;
      }
      return;
    }

    // Need to wait for tokens. Compute the time until one full token is available.
    if (this.drainTimer) return; // already scheduled
    const tokensNeeded = 1 - this.tokens;
    const msPerToken = 1000 / this.options.sustainedPerSecond;
    const waitMs = Math.max(1, Math.ceil(tokensNeeded * msPerToken));
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null;
      this.drain();
    }, waitMs);
  }
}

/**
 * Registry of per-account buckets. Created lazily on first enqueue so we can
 * pick up the resolved rate-limit config from runtime at the time the first
 * send happens (the config is otherwise read-only after startup).
 */
const buckets = new Map<string, TokenBucket>();

/**
 * Get or create the token bucket for an account. `optionsFactory` is only
 * called on first creation — subsequent calls reuse the existing bucket.
 */
export function getBucket(
  accountId: string,
  optionsFactory: () => TokenBucketOptions,
): TokenBucket {
  let bucket = buckets.get(accountId);
  if (!bucket) {
    bucket = new TokenBucket(accountId, optionsFactory());
    buckets.set(accountId, bucket);
  }
  return bucket;
}

/**
 * Reset registry (tests only).
 */
export function _resetBuckets(): void {
  buckets.clear();
}
