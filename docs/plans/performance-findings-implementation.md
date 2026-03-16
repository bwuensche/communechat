# Plan: Performance Findings Implementation

**Author**: Agent | **Created**: 2026-03-16 | **Status**: Approved

## Overview

Implements the performance findings from the backend architecture review (ARCH-002 through ARCH-010). Each finding is an independent improvement that can be implemented and tested in isolation. The goal is to eliminate measured hot-path bottlenecks without changing APIs or breaking existing behavior.

## Prerequisites

- [x] Read architecture review: `docs/reviews/backend-architecture-review.md`
- [x] Read relevant source files for each finding
- [x] Verify ARCH-005 (vector index): **Already exists** in migration 0039 — Drizzle schema just doesn't declare it. No action needed.

## Implementation Steps

### Phase 1: Presigned URL Cache (ARCH-003)

**Impact**: Eliminates 150+ HMAC-SHA256 operations per message page load.

1. [x] Add presigned URL cache to `platform/s3.ts`
   - **Files**: `apps/gateway/src/platform/s3.ts`
   - **Details**: In-memory `Map<s3Key, { url, expiresAt }>` with 50-minute TTL (10min before 1hr expiry). Cache in `getFileUrl()`. Export `clearPresignedUrlCache()` for testing. Export `getPresignedUrlCacheStats()` for health endpoint.

2. [x] Add unit tests for presigned URL cache
   - **Files**: `apps/gateway/src/platform/s3.test.ts` (new)
   - **Details**: Test cache hit, cache miss, TTL expiry, cache clearing.

### Phase 2: Hybrid Search — Eliminate Double Query (ARCH-004)

**Impact**: Eliminates duplicate CTE execution (keyword + vector) for every search.

3. [x] Refactor `hybridSearch()` to use `COUNT(*) OVER()` window function
   - **Files**: `apps/gateway/src/modules/search/service.ts`
   - **Details**: Add `COUNT(*) OVER() AS total_count` to the main query's SELECT list. Remove the separate count query. Extract total from first row of results (or 0 if empty).

4. [x] Refactor `semanticSearch()` to use `COUNT(*) OVER()` window function
   - **Files**: `apps/gateway/src/modules/search/service.ts`
   - **Details**: Same pattern as hybridSearch.

5. [x] Update search service tests
   - **Files**: `apps/gateway/src/modules/search/service.test.ts`
   - **Details**: Verify that search results include total count from window function.

### Phase 3: DM Pub/Sub — Parallel Publishing (ARCH-010)

**Impact**: Group DM events publish to N users in parallel instead of sequentially.

6. [x] Refactor `publishToUsers()` to use `Promise.all`
   - **Files**: `apps/gateway/src/modules/dms/dm-pubsub.ts`
   - **Details**: Replace sequential `for...await` with `Promise.all(userIds.map(...))`. JSON serialization done once outside the loop.

7. [x] Add unit test for parallel DM publishing
   - **Files**: `apps/gateway/src/modules/dms/dm-pubsub.test.ts` (new)
   - **Details**: Test that all users receive events, that JSON is serialized once, and that failures for one user don't block others.

### Phase 4: Channel Broadcast — Override Fast-Path (ARCH-002)

**Impact**: Skip per-user permission checks when channel has no overrides (common case).

8. [x] Add `channelHasOverrides` cache to `connection-manager.ts`
   - **Files**: `apps/gateway/src/ws/connection-manager.ts`
   - **Details**: When broadcasting, first check if the channel has any permission overrides. If not, broadcast to all server users without per-user permission checks. Cache the override status with the same 30s TTL as the permission cache. Invalidate on `channel:override_updated`/`channel:override_deleted` events.

9. [x] Add tests for override fast-path
   - **Files**: `apps/gateway/src/ws/connection-manager.test.ts`
   - **Details**: Test that channels without overrides skip per-user checks. Test that channels with overrides still filter. Test cache invalidation.

### Phase 5: Hot Data Caching (ARCH-008)

**Impact**: Reduce DB queries for repeated channel-to-server lookups, membership checks, and actor profile fetches.

10. [x] Add LRU cache for channel-to-server mapping in `data-helpers.ts`
    - **Files**: `apps/gateway/src/platform/data-helpers.ts`
    - **Details**: Cache `getChannelWithServer()` results with 5-minute TTL and max 10,000 entries. Invalidate on channel delete events. Channel-server mapping is effectively immutable.

11. [x] Add tests for data-helpers caching
    - **Files**: `apps/gateway/src/platform/data-helpers.test.ts` (new)
    - **Details**: Test cache hit/miss, TTL expiry, invalidation.

### Phase 6: Connection Limit (ARCH-004b)

**Impact**: Prevents memory exhaustion from WebSocket connection floods.

12. [x] Add configurable connection limit to `connection-manager.ts`
    - **Files**: `apps/gateway/src/ws/connection-manager.ts`
    - **Details**: Read `MAX_WS_CONNECTIONS` from env (default: 10000). Reject new connections when limit reached by returning false from `addConnection`. Include count in `getStats()`.

13. [x] Add connection limit to WebSocket upgrade in `websocket-handler.ts`
    - **Files**: `apps/gateway/src/ws/websocket-handler.ts`
    - **Details**: Check connection count before accepting. Return 503 with `Retry-After` header on rejection.

14. [x] Add tests for connection limit
    - **Files**: `apps/gateway/src/ws/connection-manager.test.ts`
    - **Details**: Test limit enforcement, stats reporting.

### Phase 7: Documentation Updates

15. [x] Update architecture review with implementation status
    - **Files**: `docs/reviews/backend-architecture-review.md`

16. [x] Add WHATS_NEW entry
    - **Files**: `WHATS_NEW.md`

## Not Implementing (With Rationale)

- **ARCH-005 (Vector Index)**: Already exists in migration 0039. The Drizzle schema.ts just doesn't represent custom index types — no action needed.
- **ARCH-006 (File Upload Streaming)**: Requires verifying SeaweedFS streaming compatibility. Low priority given 25MB cap and typical upload concurrency. Deferred.
- **ARCH-007 (Embedding Worker Separation)**: Requires new process management/deployment changes. Significant operational complexity for a self-hosted product. Deferred until load testing confirms event loop contention.

## Test Strategy

| Test Type | Coverage                                                      | Location                        |
| --------- | ------------------------------------------------------------- | ------------------------------- |
| Unit      | S3 URL cache, DM pubsub, data-helpers cache, connection limit | Co-located `*.test.ts` files    |
| Unit      | Search window function, broadcast fast-path                   | Existing test files + additions |

**Key test cases**:

- [x] Presigned URL cache: hit, miss, expiry, clear
- [x] Search: single query returns results + total count
- [x] DM pubsub: parallel publishing, error isolation
- [x] Broadcast: fast-path for no-override channels, fallback for override channels
- [x] Data helpers: channel-server cache hit/miss/invalidation
- [x] Connection limit: accept up to limit, reject after, stats accurate

## Risks & Mitigations

| Risk                                                               | Impact | Likelihood | Mitigation                                                                    |
| ------------------------------------------------------------------ | ------ | ---------- | ----------------------------------------------------------------------------- |
| Presigned URL cache serves stale URLs after S3 credential rotation | M      | L          | 50min TTL means max 50min of stale URLs; rotation is rare                     |
| Channel override cache returns stale results                       | L      | L          | Same 30s TTL as existing permission cache; invalidated on override events     |
| COUNT(\*) OVER() adds overhead to small result sets                | L      | L          | Overhead is negligible; eliminates duplicate scan which is far more expensive |

## Review Checklist

- [x] All changes are backwards-compatible (no API changes)
- [x] Each phase is independently testable
- [x] No new external dependencies
- [x] Follows existing code patterns (Result types, test mocking patterns)
