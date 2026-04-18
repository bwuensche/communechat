# Commune Platform Reference

> Commune is a self-hosted, Discord-like real-time community platform.
> This document maps Commune features to OpenClaw plugin concepts.

## Table of Contents

1. [Platform Overview](#platform-overview)
2. [Core Concepts Mapping](#core-concepts-mapping)
3. [API Surface](#api-surface)
4. [Streaming GenUI (SSE)](#streaming-genui-sse)
5. [Artifact System](#artifact-system)
6. [Visual Effects](#visual-effects)
7. [Voice & Screen Share](#voice--screen-share)
8. [File Attachments & Audio](#file-attachments--audio)
9. [Threading](#threading)
10. [Authentication & Tokens](#authentication--tokens)
11. [Session Key Mapping](#session-key-mapping)

---

## Platform Overview

Commune is built as a self-hosted alternative to Discord. It shares the same
conceptual model (servers → channels → messages, DMs, threads) but extends it with
features specifically designed for AI agent integration:

- **Streaming GenUI via SSE**: Server-Sent Events endpoint for streaming structured
  UI content (HTML components, interactive widgets) directly into chat
- **Artifact Viewer**: Agent endpoint for uploading HTML/Markdown artifacts that
  render in a dedicated viewer pane and persist in an artifact list
- **Visual Effects**: Broadcast visual effects (fireworks, confetti, etc.) to all
  connected members of a server
- **Audio Playback**: Upload audio files that can be played inline in channels
- **Voice Channels**: Real-time voice with optional screen sharing support

---

## Core Concepts Mapping

| Commune Concept | Discord Equivalent              | OpenClaw Mapping                                    |
| --------------- | ------------------------------- | --------------------------------------------------- |
| Server          | Guild                           | Group chat context, `channels.commune.servers.<id>` |
| Channel         | Text Channel                    | Message target `channel:<id>`                       |
| DM              | Direct Message                  | Message target `dm:<userId>`                        |
| Thread          | Thread                          | Message target `thread:<id>`, threading adapter     |
| Voice Channel   | Voice Channel                   | Voice adapter (opt-in)                              |
| Server Member   | Guild Member                    | Peer in directory adapter                           |
| Bot Account     | Bot User                        | Account in `channels.commune.accounts`              |
| File Attachment | Attachment                      | Media adapter send/receive                          |
| Reaction        | Reaction                        | Actions adapter                                     |
| GenUI Stream    | N/A (Discord has no equivalent) | Streaming adapter via SSE                           |
| Artifact        | N/A (Discord has no equivalent) | Custom agent tool + outbound                        |
| Visual Effect   | N/A (Discord has no equivalent) | Custom agent tool                                   |
| Audio Playback  | N/A (basic in Discord)          | Custom agent tool                                   |

---

## API Surface

### Connection Model

Commune uses **WebSocket** for real-time communication (similar to Discord Gateway).

```
Bot Client  ←→  Commune WebSocket Server
                  ws(s)://<baseUrl>/ws
```

The bot connects to `/ws`. Authentication happens during the HTTP upgrade via
cookie (`ACCESS_TOKEN_COOKIE`) or `Authorization` header (JWT Bearer token or
API token with `cmc_` prefix). The token is NOT passed as a URL parameter.

Outbound messages/actions go via REST. Real-time events (typing, effects, presence)
go via WebSocket commands.

### REST Endpoints

All REST endpoints are prefixed with `/api/v1`.

| Method | Endpoint                                         | Purpose                              |
| ------ | ------------------------------------------------ | ------------------------------------ |
| POST   | `/api/v1/channels/{channelId}/messages`          | Send a text message                  |
| POST   | `/api/v1/channels/{channelId}/files`             | Upload file attachment               |
| PATCH  | `/api/v1/messages/{messageId}`                   | Edit message (supports blockUpdates) |
| DELETE | `/api/v1/messages/{messageId}`                   | Delete a message                     |
| PUT    | `/api/v1/messages/{messageId}/reactions/{emoji}` | Add a reaction                       |
| DELETE | `/api/v1/messages/{messageId}/reactions/{emoji}` | Remove a reaction                    |
| POST   | `/api/v1/messages/{messageId}/thread`            | Create a thread from a message       |
| GET    | `/api/v1/channels/{channelId}/threads`           | List channel threads                 |
| GET    | `/api/v1/servers/{serverId}/members`             | List server members                  |
| GET    | `/api/v1/servers/{serverId}/channels`            | List server channels                 |
| GET    | `/api/v1/users/@me`                              | Get bot user info                    |

**DMs** use a conversation model (not direct user-to-user posting):

| Method | Endpoint                                             | Purpose                                 |
| ------ | ---------------------------------------------------- | --------------------------------------- |
| POST   | `/api/v1/dm/conversations/find-or-create`            | Find or create 1:1 DM (by targetUserId) |
| POST   | `/api/v1/dm/conversations/{conversationId}/messages` | Send a DM message                       |
| GET    | `/api/v1/dm/conversations`                           | List DM conversations                   |

**Typing and effects** are WebSocket-only (no REST endpoints):

- Typing: send `typing:start` / `typing:stop` with `{channelId}` via WS
- Effects: send `effect:trigger` with `{channelId, effectType}` via WS

### Agent-Specific Endpoints

| Method         | Endpoint                                              | Purpose                                                                                                             |
| -------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| POST           | `/api/v1/artifacts`                                   | Create an artifact (text/markdown/json/html)                                                                        |
| GET            | `/api/v1/artifacts/{id}`                              | Retrieve artifact metadata                                                                                          |
| GET            | `/api/v1/artifacts/{id}/render`                       | Render artifact content                                                                                             |
| PUT            | `/api/v1/artifacts/{id}`                              | Update an artifact (F063 — requires `EDIT_ARTIFACTS`, accepts `saveNonce`, creates new version; 1 save/2s per user) |
| DELETE         | `/api/v1/artifacts/{id}`                              | Delete an artifact                                                                                                  |
| POST           | `/api/v1/artifacts/{id}/lock`                         | F063 — acquire soft edit lock (60s TTL, 20/min, 409 on conflict)                                                    |
| DELETE         | `/api/v1/artifacts/{id}/lock`                         | F063 — release soft edit lock (holder only)                                                                         |
| GET            | `/api/v1/artifacts/{id}/versions`                     | F063 — list versions (metadata only, 60/min)                                                                        |
| GET            | `/api/v1/artifacts/{id}/versions/{versionId}`         | F063 — fetch a version's content (20/min)                                                                           |
| POST           | `/api/v1/artifacts/{id}/versions/{versionId}/restore` | F063 — non-destructive restore (10/min)                                                                             |
| POST           | `/api/v1/channels/{channelId}/messages/stream/sse`    | SSE endpoint for streaming GenUI                                                                                    |
| GET            | `/api/v1/agents/channels/{channelId}/context`         | Get channel context (messages, members, pins)                                                                       |
| GET/PUT/DELETE | `/api/v1/agents/memory/{key}`                         | Agent key-value memory persistence                                                                                  |

### Block-Level Updates (Post-Delivery Patching)

After a message with GenUI blocks is delivered, the agent can update specific blocks by
their `id` without re-sending the entire component payload:

```typescript
// PATCH /api/v1/messages/{messageId}
{
  "content": "Pipeline status",
  "blockUpdates": [
    { "id": "pipeline-svg", "content": "<svg>...updated...</svg>" },
    { "id": "status-badge", "badges": [{ "label": "Deployed", "color": "#10b981" }] }
  ]
}
```

- Blocks must have an `id` set at creation time
- Only specified fields are shallow-merged into matched blocks
- Unknown IDs are silently skipped (idempotent)
- Each block is re-validated after merge
- Max 20 block updates per PATCH
- Uses existing `message:updated` WS event — no new event types

This enables live-updating dashboards: send a message with identified blocks, then PATCH
individual blocks as data changes.

---

## Streaming GenUI (SSE)

Commune supports **Server-Sent Events** for streaming generative UI content
from an agent to a channel. This is Commune's most distinctive feature for
AI integration.

### GenUI v3 Block Types (F052)

The v3 block types are optimized for structured data presentation and are 3-8x more
token-efficient than SVG equivalents. Available types: `stat-delta` (KPI grids),
`comparison` (A vs B evaluation), `timeline` (event logs), `stepper` (multi-step wizards),
`approval` (human-in-the-loop gates), `diff-viewer` (code diffs), `sparkline-row`
(compact metrics with sparklines), `poll` (live voting), `checklist` (gated task lists),
`heatmap-calendar` (activity calendars). These blocks use the same SSE streaming and
block-level update mechanisms as existing block types.

### Interactive Maps (F054)

The `map` block renders an interactive OpenStreetMap/Leaflet map inline in chat. Agents
can show markers with popups, polyline routes, and handle marker click interactions.

```typescript
// Map block in a component message
{
  type: "map",
  id: "my-map",
  center: [51.505, -0.09],
  zoom: 14,
  fitBounds: true,
  markers: [
    { id: "m1", lat: 51.508, lng: -0.088, label: "Place A", color: "#10b981", clickAction: "select-place" }
  ],
  routes: [
    { id: "r1", points: [[51.505, -0.09], [51.508, -0.088]], color: "#1cadb3", weight: 4 }
  ]
}
```

- Maps are lazy-loaded (Leaflet only loaded when a map block appears)
- Marker clicks with `clickAction` send `component:interaction` with `kind: "map-click"`
- Maps can be updated via `blockUpdates` (add markers, change routes, update viewport)
- Limits: 50 markers, 10 routes, 500 points per route

### How It Works

The SSE endpoint is `POST /api/v1/channels/{channelId}/messages/stream/sse`.
The agent sends **NDJSON events** in the request body and receives **SSE ack events**
back via the response stream.

1. Agent opens a POST request with NDJSON body to the SSE endpoint
2. Agent writes NDJSON events line-by-line: `stream:start`, `component:start`,
   `block:add`, `block:delta`, `block:end`, `component:end`, `stream:end`
3. Server responds with SSE ack events: `stream:started` (with `{streamId, messageId}`),
   `block:added`, `block:ended`, `stream:ended`
4. Commune clients see blocks render incrementally via `message:streaming:block` WS events

### NDJSON Event Format (agent → server)

```jsonl
{"event":"stream:start"}
{"event":"component:start"}
{"event":"block:add","data":{"type":"text","content":"Analyzing..."}}
{"event":"block:delta","data":{"content":" the results"}}
{"event":"block:end"}
{"event":"component:end"}
{"event":"stream:end"}
```

### SSE Ack Format (server → agent)

```
event: stream:started
data: {"streamId":"s_abc","messageId":"msg_123"}

event: block:added
data: {"index":0}

event: stream:ended
data: {"messageId":"msg_123"}
```

### OpenClaw Streaming Adapter Integration

Map this to the channel plugin's `streaming` adapter:

```typescript
streaming: {
  startStream: async ({ target, account }) => {
    // Open POST request to Commune SSE endpoint
    const sseUrl = `${baseUrl}/api/v1/channels/${extractChannelId(target)}/messages/stream/sse`;
    const streamId = await openSSEConnection(sseUrl, account.token);
    return { streamId };
  },
  pushChunk: async ({ streamId, chunk }) => {
    // Write NDJSON event to the open request body
    await writeNDJSON(streamId, { event: "block:delta", data: { content: chunk } });
  },
  endStream: async ({ streamId }) => {
    // Send stream:end, close connection
    await writeNDJSON(streamId, { event: "stream:end" });
  },
},
```

---

## Artifact System

Commune provides a first-class artifact system for agents. Artifacts are
rich content documents (HTML, Markdown) that:

- Display in a dedicated **Artifact Viewer** pane (not inline in chat)
- Are persisted in an **Artifact List** accessible from the UI
- Can be referenced and updated

### Upload Flow

```typescript
// POST /api/v1/artifacts
{
  "serverId": "server_789",       // Required: server scope
  "channelId": "channel_123",     // Optional: channel scope (F065: exclusive with categoryId)
  "categoryId": "cat_456",        // Optional: F065 category scope (exclusive with channelId)
  "type": "html",                 // html | markdown | json | text | image
  "title": "Analysis Report",
  "content": "<html>...</html>",
  "summary": "Q1 analysis",       // optional
  "metadata": {}                   // optional
}

// Response
{
  "id": "art_456",
  "title": "Analysis Report",
  "type": "html",
  "channelId": null,
  "categoryId": "cat_456",
  "createdAt": "2026-03-15T10:00:00Z"
}
```

CRUD: `GET /api/v1/artifacts/{id}`, `PUT /api/v1/artifacts/{id}`,
`DELETE /api/v1/artifacts/{id}`, `GET /api/v1/artifacts/{id}/render`.

`GET /api/v1/artifacts?serverId=...&categoryId=...` (or `channelId=...`) filters by
scope. Only one of `channelId` / `categoryId` may be supplied per request — the
gateway rejects both-set with 400 and enforces the same rule at the DB layer via
`CHECK artifacts_scope_exclusive`.

Messages can reference artifacts via `artifactIds` field (F058, max 10 per message).

### Editing Artifacts (F063)

As of F063 (Phase A, shipped), artifacts are live-editable documents with versioning
and soft locks — not just fire-and-forget uploads. OpenClaw agents that want to refine
artifacts over multiple turns should use this surface.

**Editable types:** `text`, `markdown`, `json`. `html` and `image` artifacts remain
read-only — `PUT` on those will reject.

**Permission:** `EDIT_ARTIFACTS` (bit 28, `1n << 28n`). By default it is granted
wherever `UPLOAD_ARTIFACTS` is granted and can be scoped per-channel via permission
overrides. The original author of an artifact can always edit it, even without the
permission. For agents, the `agent:artifacts` token scope covers both create and
edit, but edit capability must be **explicitly opted in** at agent creation — new
agents default to upload-only. Plugin operators enabling artifact refinement must
make sure the Commune-side agent record has edit enabled.

**Save contract (`PUT /api/v1/artifacts/{id}`):**

```typescript
// Request body
{
  "title"?: string,
  "summary"?: string,
  "content"?: string,       // max 5 MB; required for text/markdown/json
  "saveNonce"?: string      // UUID, retry-idempotency key
}

// Response: full Artifact with updated versionCount and currentEditLock
```

- **`saveNonce`**: generate a UUID per save _intent_ and reuse it on HTTP retries.
  The gateway deduplicates on this field, so a retried POST after a transient failure
  will not produce a duplicate version. This is the same pattern as the outbound
  message nonce in `outbound.ts:ensureNonce()`.
- **Rate limit**: 1 save per artifact per 2 seconds per user. Saving more aggressively
  will 429.
- **Versioning**: every accepted save creates a new `artifact_versions` row.
  Retention is configurable per-server via the `artifactRetentionCap` server setting
  (default 50, range 5–500); oldest version is pruned on insert when the cap is hit.
  Audit log emits `ARTIFACT_SAVE` / `ARTIFACT_RESTORE`.

**Soft lock contract (`POST/DELETE /api/v1/artifacts/{id}/lock`):**

Locks are **advisory, not blocking**. They exist to let the UI show a "someone is
editing" badge and to prevent accidental clobbering, but a save without holding the
lock still succeeds. Plugin agents should:

- Acquire the lock for interactive edit sessions (human-in-the-loop flows), heartbeat
  it by re-acquiring before the 60s TTL expires, release on completion.
- Skip the lock for fire-and-forget single-shot edits — just `PUT` with a `saveNonce`.

```typescript
// POST /api/v1/artifacts/{id}/lock → 200
{
  "artifactId": "art_456",
  "editorId":   "u_agent1",
  "acquiredAt": "2026-04-14T10:00:00.000Z",
  "expiresAt":  "2026-04-14T10:01:00.000Z"   // 60s TTL, Redis-backed
}

// 409 Conflict if another user holds the lock — response includes holder info
// if the caller has VIEW_ARTIFACTS.
```

Lock limits: 20 acquire attempts per minute per user.

**Version history (`GET /api/v1/artifacts/{id}/versions`):**

- `GET /versions` returns metadata only (`id, versionNumber, editorId, title, summary, createdAt`).
  Rate limit: 60 list requests per minute per user.
- `GET /versions/{versionId}` returns `{ ...metadata, content }`. Rate limit:
  20 content reads per minute per user.
- `POST /versions/{versionId}/restore` is a copy-forward, non-destructive restore:
  it creates a _new_ version whose content is the old version's content. Rate limit:
  10 restores per minute per user (tighter than save to prevent history-erase abuse).

**Agent tool shape:** `commune_upload_artifact` should accept an optional
`artifactId` param; when present, call `PUT` with a `saveNonce` instead of `POST`.
Alternatively register a sibling `commune_edit_artifact` tool. Either way, the tool
should manage the nonce internally so the agent doesn't have to.

### WebSocket Events for Artifacts

| Event                    | Direction | Payload                                 | Notes                                                                  |
| ------------------------ | --------- | --------------------------------------- | ---------------------------------------------------------------------- |
| `artifact:created`       | S→C       | `{ artifact }`                          | Existing — fires on `POST /artifacts`                                  |
| `artifact:updated`       | S→C       | `{ artifact, editorId, versionNumber }` | F063 — now fires on every save, carries full artifact with new content |
| `artifact:deleted`       | S→C       | `{ artifactId }`                        | Existing                                                               |
| `artifact:lock_acquired` | S→C       | `{ artifactId, editorId, expiresAt }`   | F063 — soft-lock acquired by someone                                   |
| `artifact:lock_released` | S→C       | `{ artifactId, editorId }`              | F063 — soft-lock released                                              |

The plugin's inbound normalizer should forward `artifact:updated` to whatever
session owns the artifact (the session that originally uploaded it, or an ACP-bound
session), so the agent can react to out-of-band edits from human users.

> **Phase B note (not yet shipped):** F063 reserves a per-artifact `collaboration_mode`
> column (`'solo'` | `'realtime'`). Phase B will add CRDT-backed character-level
> concurrent editing gated on `collaboration_mode='realtime'`. Plugin authors should
> **not** assume this exists today — only the Phase A soft-lock/versioning surface
> described above is live.

### Integration Pattern

Expose as both:

1. **Agent tool** (`commune_upload_artifact`) — for explicit agent-initiated uploads
   and edits. Accept an optional `artifactId` to switch from create to edit mode.
2. **Outbound extension** — so OpenClaw's standard content pipeline can route
   long-form content to the artifact viewer automatically.

---

## Visual Effects

Commune can broadcast visual effects to all connected members of a server.
This is a fun, social feature (think: celebration confetti, fireworks for milestones).

### Trigger Flow

Effects are **WebSocket-only** (no REST endpoint). Send via WS:

```typescript
// WebSocket event: effect:trigger
{
  "type": "effect:trigger",
  "channelId": "channel_123",
  "effectType": "fireworks"      // fireworks | confetti | hearts | snow
}

// Server broadcasts to all channel members:
// event: effect:triggered
{
  "effect": {
    "id": "eff_abc",
    "type": "fireworks",
    "channelId": "channel_123",
    "serverId": "server_789",
    "triggeredBy": { "userId": "u1", "username": "bot" },
    "startedAt": 1712000000000,
    "duration": 4000
  }
}
```

Per-user cooldown: 5 seconds. Requires `USE_VISUAL_EFFECTS` permission.

### Integration Pattern

Expose as an **agent tool** (`commune_trigger_effect`) that sends via the WS
connection. Not part of the standard outbound adapter since it's channel-wide broadcast.

---

## Voice & Screen Share

Commune has voice channels similar to Discord. Voice is **opt-in** in the plugin
config (`enableVoice: true`).

### Capabilities

- Join/leave voice channels
- Send/receive audio streams
- Screen share (view awareness — the agent can know when someone is sharing,
  but does not capture or process screen content)
- Audio files can be uploaded and played in voice channels

### Integration Pattern

Voice is complex. For MVP, implement:

1. Join/leave voice channel commands (WS: `voice:join`, `voice:leave`)
2. Audio playback via WS `sound:play` event (soundboard system)
3. Screen share presence events (informational only)

Skip real-time audio streaming for the initial implementation unless specifically
needed.

---

## File Attachments & Audio

### Standard Attachments

Files are uploaded separately, then attached to messages:

1. Upload via `POST /api/v1/channels/{channelId}/files` (multipart FormData)
2. Reference the returned `fileIds` in the message `POST`

```typescript
outbound: {
  sendMedia: async ({ media, target, account }) => {
    // 1. Upload file to /api/v1/channels/{channelId}/files
    // 2. Send message with fileIds referencing the uploaded file
  },
},
```

### Audio Playback

Audio playback uses the **soundboard** system via WebSocket (`sound:play` event).
There is no dedicated REST audio endpoint. Audio files are uploaded as standard
file attachments.

---

## Threading

Commune supports threads on messages, similar to Discord threads.

### Thread Creation

Threads are created from an existing message:

```typescript
// POST /api/v1/messages/{messageId}/thread
{
  "content": "First reply in the thread",
  "name": "Discussion topic",    // optional thread name
  "fileIds": []                   // optional attachments
}
```

Other thread endpoints:

- `GET /api/v1/threads/{threadId}` — get thread details
- `POST /api/v1/threads/{threadId}/replies` — reply to thread
- `GET /api/v1/threads/{threadId}/replies` — get paginated replies
- `GET /api/v1/channels/{channelId}/threads` — list channel threads

### Integration Pattern

Map to the channel plugin's `threading` adapter:

```typescript
threading: {
  createThread: async ({ target, threadName, message }) => {
    // Threads are created from a parent message, not a channel
    const thread = await communeApi.createThread(parentMessageId, {
      content: message,
      name: threadName,
    });
    return {
      threadId: thread.id,
      target: `thread:${thread.id}`,
    };
  },
},
```

---

## Authentication & Tokens

### Authentication Methods

Commune supports two authentication methods:

1. **JWT Bearer Token**: `Authorization: Bearer <JWT>` — standard user/bot access tokens
2. **API Token**: `Authorization: Bearer cmc_<token>` — scoped API tokens with granular permissions (prefix `cmc_`)

Both can also be sent via the `ACCESS_TOKEN_COOKIE` cookie.
API tokens have scope-based access control (e.g., read-only, messaging-only).
JWT tokens have full access.

### OpenClaw Config

Store credentials in OpenClaw config:

```json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "token": "COMMUNE_BOT_TOKEN",
          "enabled": true
        }
      }
    }
  }
}
```

Also support env var fallback: `COMMUNE_BOT_TOKEN`

Token resolution follows the Discord pattern:

- Config token wins over env fallback
- Env fallback is default-account only
- SecretRef values supported
- Token can be a JWT or API token (`cmc_` prefix)

---

## Session Key Mapping

OpenClaw uses session keys to isolate conversation contexts:

| Context | Session Key                                   | Display Name                                      |
| ------- | --------------------------------------------- | ------------------------------------------------- |
| DM      | `agent:<agentId>:commune:dm:<userId>`         | `commune:dm:<username>`                           |
| Channel | `agent:<agentId>:commune:channel:<channelId>` | `commune:<serverSlug>#<channelSlug>`              |
| Thread  | `agent:<agentId>:commune:thread:<threadId>`   | `commune:<serverSlug>#<channelSlug>/<threadName>` |

DM sessions collapse into the agent's main session (like Discord default).
Channel/thread sessions are isolated.

Configurable via `channels.commune.sessionMode`:

- `"channel"` (default) — each channel gets its own session
- `"server"` — all channels in a server share a session
- `"global"` — all Commune messages share one session

---

## ACP (Agent Communication Protocol) Bindings

ACP enables per-conversation agent binding — map specific Commune channels, DMs, or
threads to dedicated agent sessions with independent context, working directory, and mode.

### Configuration

Add to `~/.openclaw/openclaw.json` alongside channels config:

```json
{
  "bindings": [
    {
      "type": "acp",
      "agentId": "coding",
      "match": {
        "channel": "commune",
        "accountId": "default",
        "peer": { "kind": "channel", "id": "CHANNEL_ID" }
      },
      "acp": {
        "mode": "persistent",
        "label": "Code Help",
        "cwd": "/projects/myapp"
      }
    }
  ]
}
```

### ACP Session Key Convention

ACP sessions use: `agent:{agentId}:acp:binding:commune:{accountId}:{hash16}`

Where hash16 = first 16 chars of SHA256(`commune:{accountId}:{conversationId}`).

### How It Works

1. OpenClaw config has a `bindings[]` array at the top level
2. When a Commune message arrives, `acp.ts` checks if its conversation matches any binding
3. If matched: the ACP session key is used (bypasses standard session key logic)
4. ACP-bound conversations skip `requireMention` — all messages are accepted
5. The OpenClaw core ACP runtime manages the actual session lifecycle

### Peer Kinds

| Kind      | Match ID   | Example                   |
| --------- | ---------- | ------------------------- |
| `channel` | Channel ID | A Commune text channel    |
| `dm`      | User ID    | A DM conversation         |
| `thread`  | Thread ID  | A thread on a channel msg |

### Binding Modes

- `"persistent"` (default) — session survives across turns, maintains context
- `"oneshot"` — session resets after each turn
