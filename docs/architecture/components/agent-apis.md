# Agent-Tailored APIs (F038)

Dedicated REST endpoints optimized for AI agents/bots. Returns compact, LLM-friendly response formats. All routes use `authMiddleware` (JWT).

### Gateway API (auth required)

```typescript
// Agent Context — channel catch-up for session startup
GET    /api/v1/channels/:channelId/context
  query: { limit?: number; include?: string; since?: string }
  // include: comma-separated list of "pins", "files", "participants", "threads"
  → AgentContextResponse

// Channel Activity — REST polling for activity since timestamp
GET    /api/v1/channels/:channelId/activity
  query: { since: string }  // ISO 8601
  → ChannelActivityResponse

// Cross-Channel Search — multi-channel FTS with agent-optimized results
GET    /api/v1/servers/:serverId/search/agent
  query: { q: string; channelIds?: string; channelNames?: string;
           from?: string; before?: string; after?: string;
           hasFile?: boolean; hasLink?: boolean;
           limit?: number; offset?: number; includeFacets?: boolean }
  → AgentSearchResponse

// Agent Memory — persistent key-value storage per agent user (isBot=true)
GET    /api/v1/agents/memory
  query: { prefix?: string }
  → { keys: string[] }

GET    /api/v1/agents/memory/:key
  → AgentMemoryEntry

PUT    /api/v1/agents/memory/:key
  body: { value: any }
  → AgentMemoryEntry

DELETE /api/v1/agents/memory/:key
  → { ok: true }

// Agent Status Updates (F042)
PUT    /api/v1/channels/:channelId/status
  body: { text: string; color?: "primary"|"success"|"warning"|"info"|"error" }
  → { ok: true }
  // text="" clears the status. Max 200 chars.

DELETE /api/v1/channels/:channelId/status
  → { ok: true }

// Agent Thread API (F043)
GET    /api/v1/agents/threads
  query: { since?: string; cursor?: string; limit?: number;
           status?: "active"|"archived"|"all"; channelId?: string }
  → AgentThreadListResponse

GET    /api/v1/agents/threads/:threadId/context
  query: { limit?: number; since?: string; include?: string }
  // include: comma-separated list of "reactions", "attachments", "participants"
  → AgentThreadContext

GET    /api/v1/agents/threads/activity
  query: { since: string; channelId?: string; limit?: number }
  → AgentThreadActivityResponse

POST   /api/v1/agents/messages/batch
  body: { messageIds: string[] }  // max 50
  → BatchMessageResponse

// Search within thread (F043 extension)
GET    /api/v1/servers/:serverId/search/agent
  query: { ...existing params, inThread?: string }
  // inThread: UUID — restricts search to messages in that thread
```

### Rate Limits

| Endpoint              | Limit           |
| --------------------- | --------------- |
| Agent search          | 20 requests/min |
| Memory writes (PUT)   | 60 requests/min |
| Agent status (PUT)    | 30 requests/min |
| Agent thread list     | 30 requests/min |
| Agent thread context  | 60 requests/min |
| Agent thread activity | 30 requests/min |
| Batch messages        | 30 requests/min |

### Validation

All inputs validated via Zod schemas (`packages/utils/src/validation.ts`). Memory values capped at 64KB serialized.

### Internal API (Chat Service on :3001)

Agent routes mounted at `/agent/` and `/agent-threads/` on the Chat Service. Gateway proxies with `userId` from auth.
