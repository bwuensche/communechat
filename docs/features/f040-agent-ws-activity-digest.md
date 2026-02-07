# F040: WebSocket Activity Digest Events

**Status**: 💡 Draft | **Size**: L | **Dependencies**: F038

## Summary

Server-push activity digest events over WebSocket, periodically summarizing channel activity (message counts, active participants, trending topics) without requiring the agent to poll.

## Why Deferred

1. **Breaks reactive event pattern** — every existing WS event in Commune is triggered by a user action that publishes to Redis. There are zero timer-based server pushes. This would be architecturally novel in a way that adds maintenance burden.
2. **No per-channel subscription model** — WS connections subscribe to all servers the user is in. No mechanism to subscribe to specific channel digests.
3. **Timer management complexity** — `ws.close` handler already manages 7 cleanup tasks. Adding per-channel digest timers adds significant complexity.
4. **No activity accumulation infrastructure** — no Redis counters or in-memory accumulators for "messages in last N minutes."
5. **Keyword extraction** — requires NLP capabilities not present in the codebase.

## Alternative

F038's Channel Activity REST endpoint (`GET /channels/:channelId/activity?since=<ISO>`) satisfies the same use case. The agent polls on whatever interval it wants. This composes existing queries, follows established patterns, and requires no new infrastructure.

## What Would Be Needed

- Per-channel WS subscription model
- Timer-based event publishing infrastructure
- Redis counters for activity accumulation
- NLP pipeline for keyword/topic extraction
- Cleanup of timers on connection close

## Related

- [f038-agent-apis.md](f038-agent-apis.md) - Agent APIs (REST polling alternative)
