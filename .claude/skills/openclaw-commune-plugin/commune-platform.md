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
                  ws(s)://<baseUrl>/ws/bot?token=<TOKEN>
```

The bot connects to the Commune WS endpoint, receives events (messages, reactions,
member joins, etc.), and sends outbound messages/actions via REST or WS commands.

### REST Endpoints (expected)

These are the REST API endpoints the plugin needs to call. Adapt URLs to
the actual Commune API when implementing:

| Method | Endpoint                                         | Purpose                               |
| ------ | ------------------------------------------------ | ------------------------------------- |
| POST   | `/api/channels/{channelId}/messages`             | Send a text message                   |
| POST   | `/api/channels/{channelId}/messages`             | Send with file attachment (multipart) |
| POST   | `/api/channels/{channelId}/typing`               | Send typing indicator                 |
| POST   | `/api/channels/{channelId}/threads`              | Create a thread                       |
| POST   | `/api/channels/{channelId}/reactions`            | Add a reaction                        |
| PATCH  | `/api/v1/messages/{messageId}`                   | Edit message (supports blockUpdates)  |
| DELETE | `/api/channels/{channelId}/messages/{messageId}` | Delete a message                      |
| GET    | `/api/servers/{serverId}/members`                | List server members                   |
| GET    | `/api/servers/{serverId}/channels`               | List server channels                  |
| GET    | `/api/users/@me`                                 | Get bot user info                     |
| POST   | `/api/dm/{userId}/messages`                      | Send a DM                             |

### Agent-Specific Endpoints

| Method | Endpoint                            | Purpose                             |
| ------ | ----------------------------------- | ----------------------------------- |
| POST   | `/api/agent/artifacts`              | Upload an artifact (HTML/Markdown)  |
| POST   | `/api/agent/effects`                | Trigger a visual effect on a server |
| POST   | `/api/agent/audio`                  | Upload and play audio in a channel  |
| GET    | `/api/agent/artifacts/{artifactId}` | Retrieve artifact metadata          |
| SSE    | `/api/agent/stream/{channelId}`     | SSE endpoint for streaming GenUI    |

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

1. Agent opens an SSE connection to `/api/agent/stream/{channelId}`
2. Agent sends chunks of structured content (HTML fragments, component data)
3. Commune client renders chunks incrementally as they arrive
4. Agent sends a final `done` event to close the stream

### SSE Event Format

```
event: chunk
data: {"type": "html", "content": "<div class='response'>Partial content...</div>"}

event: chunk
data: {"type": "html", "content": "<div class='response'>More content...</div>"}

event: done
data: {"messageId": "msg_123", "finalContent": "..."}
```

### OpenClaw Streaming Adapter Integration

Map this to the channel plugin's `streaming` adapter:

```typescript
streaming: {
  startStream: async ({ target, account }) => {
    // Open SSE connection to Commune
    // Return a stream handle with streamId
    const sseUrl = `${baseUrl}/api/agent/stream/${extractChannelId(target)}`;
    const streamId = await openSSEConnection(sseUrl, account.token);
    return { streamId };
  },
  pushChunk: async ({ streamId, chunk }) => {
    // Send chunk event via the open SSE connection
    await sendSSEChunk(streamId, { type: "html", content: chunk });
  },
  endStream: async ({ streamId }) => {
    // Send done event, close connection
    await sendSSEDone(streamId);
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
// POST /api/agent/artifacts
{
  "channelId": "channel_123",     // Where to announce the artifact
  "title": "Analysis Report",
  "content": "<html>...</html>",  // or markdown
  "contentType": "text/html",     // or "text/markdown"
  "metadata": {                   // optional
    "tags": ["report", "q1"],
    "description": "Q1 analysis"
  }
}

// Response
{
  "artifactId": "art_456",
  "artifactUrl": "/artifacts/art_456",
  "createdAt": "2026-03-15T10:00:00Z"
}
```

### Integration Pattern

Expose as both:

1. **Agent tool** (`commune_upload_artifact`) — for explicit agent-initiated uploads
2. **Outbound extension** — so OpenClaw's standard content pipeline can route
   long-form content to the artifact viewer automatically

---

## Visual Effects

Commune can broadcast visual effects to all connected members of a server.
This is a fun, social feature (think: celebration confetti, fireworks for milestones).

### Trigger Flow

```typescript
// POST /api/agent/effects
{
  "serverId": "server_789",
  "effect": "fireworks",        // fireworks | confetti | snow | hearts
  "duration": 5,                // seconds
  "message": "Congrats team!"   // optional announcement
}
```

### Integration Pattern

Expose as an **agent tool** (`commune_trigger_effect`). Not part of the standard
outbound adapter since it's server-wide, not channel-targeted.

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

1. Join/leave voice channel commands
2. Audio file playback via REST
3. Screen share presence events (informational only)

Skip real-time audio streaming for the initial implementation unless specifically
needed.

---

## File Attachments & Audio

### Standard Attachments

Same as Discord — files uploaded with messages. Use the standard OpenClaw
media adapter pattern:

```typescript
outbound: {
  sendMedia: async ({ media, target, account }) => {
    // POST multipart to /api/channels/{channelId}/messages
    // with file in form data
  },
},
```

### Audio Playback

Commune has a specific feature for audio files that can be played inline:

```typescript
// POST /api/agent/audio
{
  "channelId": "channel_123",
  "audioUrl": "https://example.com/audio.mp3",  // or upload
  "title": "Meeting Recording",
  "autoplay": false
}
```

Expose as agent tool `commune_play_audio`.

---

## Threading

Commune supports threads on messages, similar to Discord threads.

### Thread Creation

```typescript
// POST /api/channels/{channelId}/threads
{
  "name": "Discussion topic",
  "parentMessageId": "msg_123",  // optional, thread from a message
  "autoArchiveDuration": 1440    // minutes
}
```

### Integration Pattern

Map to the channel plugin's `threading` adapter:

```typescript
threading: {
  createThread: async ({ target, threadName, message }) => {
    const channelId = extractChannelId(target);
    const thread = await communeApi.createThread(channelId, {
      name: threadName,
      message,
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

### Bot Token

Commune uses bearer tokens for bot authentication:

```
Authorization: Bearer <COMMUNE_BOT_TOKEN>
```

Store in OpenClaw config:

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
