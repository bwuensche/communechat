# Architecture

## Overview

The Commune plugin bridges OpenClaw's agent framework with Commune's real-time messaging platform. It implements the OpenClaw `ChannelPlugin` adapter interface (v2026.4.2), registering Commune as a messaging channel alongside Discord, Slack, Telegram, etc.

```
OpenClaw Gateway
  └── Plugin Loader (jiti)
        └── commune/src/index.ts
              ├── registerChannel({ plugin: communePlugin })
              ├── registerTool(commune_upload_artifact)       [full mode only]
              ├── registerTool(commune_trigger_effect)        [full mode only]
              ├── registerTool(commune_play_sound)            [full mode only]
              ├── registerHook(before_agent_reply)            [full mode only]
              └── registerService(commune-ws)                 [full mode only]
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
├── threading.ts          Create threads, reply to threads, list threads
├── directory.ts          Peer/group listing (config-based + live API)
├── actions.ts            Reactions, pins, edits, deletes
├── artifacts.ts          Artifact CRUD (create, read, update, delete)
├── effects.ts            Visual effects via WebSocket
├── voice.ts              Voice join/leave (experimental stub)
├── forward-auth/
│   ├── types.ts          ForwardAuthProvider interface + config types
│   ├── index.ts          Factory, config resolution, re-exports
│   └── authentik.ts      Authentik OAuth2 client credentials provider
├── approval-render.ts    Approval card GenUI payload builders
├── approval-native.ts    Approval delivery target resolution
├── approval-delivery.ts  Approval routing decisions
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

| Adapter                | File(s)                | Purpose                                                               |
| ---------------------- | ---------------------- | --------------------------------------------------------------------- |
| `config`               | config.ts              | Account resolution, listing, inspection                               |
| `configSchema`         | config.ts              | Runtime config validation via `safeParse`                             |
| `outbound`             | outbound.ts            | Send text and media messages                                          |
| `gateway`              | gateway.ts             | Start/stop WebSocket connections                                      |
| `streaming`            | streaming.ts           | Block streaming coalesce defaults (minChars/idleMs)                   |
| `threading`            | threading.ts           | Reply-to mode resolution, thread listing                              |
| `messaging`            | channel.ts             | Target normalization (`dm:`, `channel:`, `thread:`)                   |
| `directory`            | directory.ts           | Peer/group listing from config or API                                 |
| `actions`              | actions.ts, channel.ts | Message actions (react, edit, delete, pin, sendWithEffect, thread-\*) |
| `security`             | channel.ts             | DM policy resolution, open-policy warnings                            |
| `groups`               | channel.ts             | Per-server requireMention resolution                                  |
| `agentPrompt`          | channel.ts             | Agent hints, capabilities, and reaction guidance                      |
| `status`               | channel.ts             | Account status snapshots                                              |
| `conversationBindings` | channel.ts             | ACP conversation binding support declaration                          |
| `approval`             | approval-\*.ts         | Approval card rendering, delivery routing, native target resolution   |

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

## ACP Bindings (Agent Communication Protocol)

ACP enables mapping specific Commune conversations to dedicated agent sessions. When configured, messages in ACP-bound channels/DMs/threads route to their bound session instead of the default conversation-scoped session.

### Configuration

Add bindings to `~/.openclaw/openclaw.json`:

```json
{
  "bindings": [
    {
      "type": "acp",
      "agentId": "coding-agent",
      "match": {
        "channel": "commune",
        "accountId": "default",
        "peer": { "kind": "channel", "id": "CHANNEL_ID" }
      },
      "acp": {
        "mode": "persistent",
        "label": "Code Review Channel",
        "cwd": "/path/to/project"
      }
    }
  ]
}
```

### ACP Session Key Format

ACP-bound sessions use hash-based keys:

```
agent:{agentId}:acp:binding:commune:{accountId}:{sha256_hash_16}
```

Where `sha256_hash_16` = first 16 hex chars of SHA256(`commune:{accountId}:{conversationId}`).

### Behavior

- Messages in ACP-bound conversations are **always accepted** (no mention required)
- Standard session key generation is bypassed for bound conversations
- Binding resolution happens in the inbound processing pipeline via `acp.ts`
- Non-bound conversations use normal session key routing
- Binding mode defaults to `"persistent"` if not specified
- Compatible with OpenClaw core's `bindings[]` config array and ACP session manager

### Data Flow (ACP)

```
Commune WS Event
  → inbound.ts (normalizeWsEvent)
    → shouldProcess() checks ACP binding (bypass requireMention if bound)
    → sessionKeyFor() resolves ACP session key via acp.ts
      → If bound: agent:{agentId}:acp:binding:commune:{accountId}:{hash}
      → If not: standard agent:{agentId}:commune:{scope}:{id}
        → OpenClaw ACP runtime dispatches to bound agent
```

### Module

| File     | Purpose                                             |
| -------- | --------------------------------------------------- |
| `acp.ts` | Binding parsing, resolution, session key generation |

## Gateway Reconnection

The WebSocket gateway uses exponential backoff with jitter:

- Base delay: 1 second
- Max delay: 30 seconds
- Max retries: 10
- Auth failures (code 4001): no retry
- Reconnect calls the inner `connect()` function, preserving the retry counter
