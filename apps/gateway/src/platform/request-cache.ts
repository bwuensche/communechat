/**
 * Request-scoped permission cache using AsyncLocalStorage.
 *
 * Caches the Promise (not resolved value) so concurrent calls within the same
 * request share one in-flight query. Outside a request context (background jobs),
 * the cache is bypassed and the fetcher runs directly.
 */

import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

/**
 * Run `fn` inside a fresh per-request cache scope.
 */
export function withRequestCache<T>(fn: () => T): T {
  return storage.run(new Map(), fn);
}

/**
 * Return a cached Promise for `key`, or call `fetcher` on miss.
 * Outside a `withRequestCache` scope, always calls `fetcher` directly.
 */
export function getCachedOrFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const store = storage.getStore();
  if (!store) return fetcher();

  const cached = store.get(key);
  if (cached) return cached as Promise<T>;

  const promise = fetcher();
  store.set(key, promise);
  return promise;
}
