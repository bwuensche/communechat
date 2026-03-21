# Architecture

## Overview

The Commune plugin bridges OpenClaw's agent framework with Commune's real-time messaging platform. It implements the OpenClaw `ChannelPlugin` adapter interface (v2026.3.13), registering Commune as a messaging channel alongside Discord, Slack, Telegram, etc.

```
OpenClaw Gateway
  └── Plugin Loader (jiti)
        └── commune/src/index.ts
              ├── registerChannel({ plugin: communePlugin })
              ├── registerTool(commune_upload_artifact)
              ├── registerTool(commune_trigger_effect)
              ├── registerTool(commune_play_sound)
              └── registerService(commune-ws)
```

## Module Map

```
src/
├── index.ts              Plugin entry — register(api), exports plugin object
├── channel.ts            ChannelPlugin adapter — wires all sub-adapters together
├── config.ts             Config adapter + policy checks + account resolution
├── runtime.ts            Singleton runtime — HTTP client, WS map, caches, security helpers
├── gateway.ts            WebSocket lifecycle — connect, reconnect, disconnect
├── outbound.ts           Send text/media to channels, DMs, threads
├── inbound.ts            Normalize WS events → InboundMessage, policy filtering
├── streaming.ts          REST and SSE/NDJSON streaming modes
├── threading.ts          Create threads, reply to threads
├── directory.ts          Peer/group listing (config-based + live API)
├── actions.ts            Reactions, pins, edits, deletes
├── artifacts.ts          Artifact CRUD (create, read, update, delete)
├── effects.ts            Visual effects via WebSocket
├── voice.ts              Voice join/leave (experimental stub)
├── tools/
│   ├── index.ts          Tool registration barrel
│   ├── commune-artifacts.ts   commune_upload_artifact tool
│   ├── commune-effects.ts     commune_trigger_effect tool
│   └── commune-audio.ts       commune_play_sound tool
└── types/
    └── plugin-sdk.ts     Local type stubs for OpenClaw SDK interfaces
```

## Adapter Pattern

The plugin exports a `communePlugin` object conforming to `ChannelPlugin<ResolvedCommuneAccount>`. Each adapter is a nested object with specific responsibilities:

| Adapter       | File(s)      | Purpose                                             |
| ------------- | ------------ | --------------------------------------------------- |
| `config`      | config.ts    | Account resolution, listing, inspection             |
| `outbound`    | outbound.ts  | Send text and media messages                        |
| `gateway`     | gateway.ts   | Start/stop WebSocket connections                    |
| `streaming`   | streaming.ts | Block streaming coalesce defaults                   |
| `threading`   | threading.ts | Reply-to mode resolution                            |
| `messaging`   | channel.ts   | Target normalization (`dm:`, `channel:`, `thread:`) |
| `directory`   | directory.ts | Peer/group listing from config or API               |
| `actions`     | actions.ts   | Message actions (react, edit, delete, pin)          |
| `security`    | channel.ts   | DM policy resolution, open-policy warnings          |
| `groups`      | channel.ts   | Per-server requireMention resolution                |
| `agentPrompt` | channel.ts   | Agent hints about Commune features                  |
| `status`      | channel.ts   | Account status snapshots                            |

## Data Flow

### Inbound (Commune -> OpenClaw)

```
Commune WS Server
  → gateway.ts (WebSocket connection)
    → inbound.ts (normalizeWsEvent)
      → Policy check (checkServerPolicy / checkDmPolicy)
        → InboundMessage dispatched to OpenClaw runtime
```

Supported inbound event types:

| WS Event Type            | InboundMessage Flags                       |
| ------------------------ | ------------------------------------------ |
| `message:new`            | Standard message                           |
| `message:updated`        | Standard message (edit)                    |
| `message:deleted`        | Empty content, used for cleanup            |
| `dm:message:new`         | `isDM: true`, `mentionsAgent: true`        |
| `thread:created/reply`   | `isThread: true`                           |
| `reaction:added/removed` | `isReaction: true`, `reactionAdded: bool`  |
| `component:interaction`  | `isComponentInteraction: true` (see below) |

### Component Interactions (GenUI → Agent)

When a user interacts with a GenUI element (button click, select change, text input, checkbox toggle, modal submit), Commune broadcasts a `component:interaction` event via WebSocket. The plugin normalizes this into an `InboundMessage` with:

- `isComponentInteraction: true`
- `interactionAction` — the action ID from the element (e.g. `"deploy-prod"`)
- `interactionKind` — `"button"` | `"select"` | `"text-input"` | `"checkbox"` | `"button-group"` | `"modal-submit"`
- `interactionValues` — values array (for select, button-group)
- `interactionFields` — field map (for modal-submit)
- `interactionMessageId` — the message ID containing the component
- `mentionsAgent: true` — interactions always trigger the agent (bypass `requireMention`)
- `content` — set to the action string for easy routing

### Outbound (OpenClaw -> Commune)

```
OpenClaw outbound adapter
  → channel.ts (parseTarget)
    → outbound.ts (sendText / sendMedia)
      → runtime.ts (http.fetch with auth + timeout)
        → Commune REST API
```

### Streaming

Two modes available, selected by `enableGenui` config:

- **REST mode**: Three-step POST flow (start → pushChunk → end)
- **SSE/NDJSON mode**: Single streaming request via `TransformStream`

## Runtime Singleton

`runtime.ts` manages a singleton `CommuneRuntime` initialized via `setRuntime(api)` during plugin registration. It provides:

- **HTTP client** — authenticated `fetch()` and `upload()` with 30s timeout and SSRF protection
- **WebSocket map** — `Map<accountId, WebSocket>` for active connections
- **Cache** — self-info and server metadata caches
- **Security helpers** — `validateUrl()`, `httpError()`, `getDefaultAccountId()`

## Session Keys

Session keys follow the OpenClaw convention:

| Context | Key Format                                    |
| ------- | --------------------------------------------- |
| DM      | `agent:{agentId}:commune:dm:{userId}`         |
| Channel | `agent:{agentId}:commune:channel:{channelId}` |
| Thread  | `agent:{agentId}:commune:thread:{threadId}`   |

## Gateway Reconnection

The WebSocket gateway uses exponential backoff with jitter:

- Base delay: 1 second
- Max delay: 30 seconds
- Max retries: 10
- Auth failures (code 4001): no retry
- Reconnect calls the inner `connect()` function, preserving the retry counter
