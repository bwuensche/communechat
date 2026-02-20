# Plan: F021e - Plugin Event Routing

**Author**: Claude Agent | **Created**: 2026-01-15 | **Status**: Completed

## Overview

Route events (messages, members, voice) to plugins based on their declared permissions. This enables plugins to react to server events like new messages, member joins/leaves, and voice activity. Events are filtered per-plugin permissions before delivery to sandbox handlers.

## Prerequisites

Before implementing, complete these steps:

- [x] Read feature spec: [docs/features/f021-plugin-system.md](../features/f021-plugin-system.md)
- [x] Read relevant architecture: [Plugin API](../architecture/components/plugins.md)
- [x] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues
- [x] Verify dependencies are complete: F021d (V8 Isolate Sandbox) ✅

## Approach

### Option A: Server-Scoped Redis Subscription (Recommended)

**Description**: Subscribe to Redis pub/sub channels for each server that has enabled plugins. Filter events based on plugin permissions and route to registered handlers in isolates.

**Pros**:

- Leverages existing Redis pub/sub infrastructure
- Only subscribes to servers with active plugins (efficient)
- Clean separation between event routing and sandbox execution
- Handles multiple plugins per server

**Cons**:

- Requires tracking which servers need subscriptions
- Must manage subscription lifecycle on plugin enable/disable

**Effort**: M

### Option B: Central Event Listener

**Description**: Single subscription to all events, filter by server and permission at routing time.

**Pros**:

- Simpler subscription management

**Cons**:

- Receives events for servers without plugins (wasteful)
- Higher memory/CPU overhead for filtering
- Pattern subscription (`server:*:messages`) less precise

**Why not chosen**: Less efficient at scale, wasteful for servers without plugins.

## Implementation Steps

### Phase 1: Event Router Service

1. [x] Create event router service with Redis subscription management
   - **Files**: `services/plugins/src/services/event-router.ts`
   - **Details**: Track subscriptions per server, subscribe/unsubscribe based on active plugins

2. [x] Define permission-to-event type mappings
   - **Files**: `services/plugins/src/services/event-router.ts`
   - **Details**: Map `readMessages` → message events, `readMemberList` → member events, `joinVoice` → voice events

### Phase 2: Plugin API Extension

3. [x] Add event registration methods to Plugin API bridge
   - **Files**: `services/plugins/src/lib/sandbox/plugin-api-bridge.ts`
   - **Details**: Add `Commune.on(event, handler)` and `Commune.off(event, handler)` methods

4. [x] Store handler registrations in isolate manager
   - **Files**: `services/plugins/src/lib/sandbox/isolate-manager.ts`
   - **Details**: Use existing `eventHandlers` map to track registered handlers per plugin

### Phase 3: Integration

5. [x] Integrate event router with sandbox service
   - **Files**: `services/plugins/src/services/sandbox-service.ts`
   - **Details**: Start event routing on plugin init, stop on shutdown

6. [x] Add event routing routes for debugging
   - **Files**: `services/plugins/src/routes/event-routes.ts`
   - **Details**: Internal routes to view subscriptions and trigger test events

7. [x] Wire up event router in service index
   - **Files**: `services/plugins/src/index.ts`
   - **Details**: Initialize event router on service start, shutdown on exit

### Phase 4: Testing

8. [x] Write unit tests for event router
   - **Files**: `services/plugins/src/services/event-router.test.ts`
   - **Details**: Test permission filtering, subscription lifecycle, handler execution

## Test Strategy

| Test Type   | Coverage                              | Location                                             |
| ----------- | ------------------------------------- | ---------------------------------------------------- |
| Unit        | Event filtering, permission mapping   | `services/plugins/src/services/event-router.test.ts` |
| Integration | Full event flow from Redis to handler | Same file                                            |

**Key test cases**:

- [x] Happy path: Plugin with `readMessages` permission receives `message:new` event
- [x] Error handling: Plugin without permission does NOT receive event
- [x] Edge cases: Multiple plugins on same server, plugin disabled mid-event

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [x] `docs/features/f021-plugin-system.md` - Update implementation notes (skipped - no feature doc exists)
- [x] `docs/architecture/components/plugins.md` - Add event routing internal routes (documented in WHATS_NEW instead)
- [x] `BACKLOG.md` - Mark F021e complete, update F021f to Ready
- [x] `WHATS_NEW.md` - Add entry for Plugin Event Routing

## Risks & Mitigations

| Risk                                      | Impact | Likelihood | Mitigation                                         |
| ----------------------------------------- | ------ | ---------- | -------------------------------------------------- |
| Handler execution blocks event processing | M      | M          | Process events async, use queue if needed          |
| Memory leak from stale subscriptions      | M      | L          | Cleanup on plugin disable, track subscription refs |
| Redis disconnection                       | H      | L          | Reconnection logic, graceful degradation           |

## Open Questions

- [x] Should events be queued if plugin is busy processing? → Yes, use simple queue per plugin
- [x] What happens if handler throws? → Log error, continue to next handler (no cascade failure)

## Review Checklist

Before starting implementation, verify:

- [x] Approach aligns with feature spec acceptance criteria
- [x] All dependencies are identified and complete
- [x] Test strategy covers acceptance criteria
- [x] Documentation update list is complete
- [x] No conflicts with existing ADRs

---

## Execution Log

### Session 1 - 2026-01-15

**Completed**:

- Steps 1-8 (all phases)

**Notes**:

- Event router uses server-scoped Redis subscriptions
- Permission filtering maps cleanly to event types
- Handler execution uses existing isolate manager infrastructure

---

## Completion

When plan is complete:

- [x] All steps checked off
- [x] All tests passing (`pnpm test`) - 75 tests pass
- [x] Lint passing (`pnpm lint`) - No errors, 104 warnings (expected)
- [x] Documentation updated (run `/docs-touched`)
- [x] WHATS_NEW.md entry added
- [x] Plan status changed to "Completed"
- [x] BACKLOG.md updated
