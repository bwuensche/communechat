---
name: openclaw-commune-plugin
description: >
  Build and maintain the OpenClaw channel plugin for Commune — a self-hosted Discord-like
  real-time community platform. Use this skill whenever working on OpenClaw integration
  with Commune, implementing the Commune channel plugin, connecting OpenClaw's Gateway to
  Commune servers/channels/DMs, or building any bridge between OpenClaw agents and the
  Commune platform. Also trigger when the user mentions "openclaw commune", "commune plugin",
  "commune channel", or asks about sending messages, artifacts, genui, visual effects,
  voice, or screen share through Commune via OpenClaw.
---

# OpenClaw Commune Channel Plugin

This skill contains everything needed to build an OpenClaw channel plugin that connects
to **Commune** — a self-hosted, Discord-like real-time community platform.

## Quick Orientation

OpenClaw (v2026.4.11+, latest stable) is an open-source personal AI assistant that
connects to messaging platforms via **channel plugins**. Plugins are TypeScript modules
loaded at runtime by the OpenClaw Gateway via `jiti`. They run in-process and register
channels, tools, CLI commands, services, and hooks.

Commune mirrors Discord's core concepts (servers, channels, DMs, threads, voice) but adds
unique capabilities: **streaming GenUI via SSE** with block coalescing (25+ block types including
interactive maps), a live-editable **artifact system** (text/markdown/json/html with
F063 versioning, soft locks, and `saveNonce` retry idempotency), **visual effects broadcast**
(e.g. fireworks), **audio file playback**, **interactive maps** (OpenStreetMap with markers,
routes, and click interactions via GenUI `map` blocks), and **sendWithEffect** (message +
visual effect in one action).

Read `references/plugin-architecture.md` for full plugin SDK details.
Read `references/commune-platform.md` for Commune-specific API and feature mapping.
Read `references/discord-reference.md` for the Discord plugin patterns to mirror.

---

## Project Structure

```
openclaw-commune/
├── package.json                    # npm package with openclaw.extensions
├── openclaw.plugin.json            # Plugin manifest (id, config schema, ui hints)
├── src/
│   ├── index.ts                    # register(api) entry — registers channel + tools + services
│   ├── channel.ts                  # ChannelPlugin definition (the big one)
│   ├── runtime.ts                  # Singleton runtime state (Commune WS client, caches, safeFetch F061)
│   ├── config.ts                   # Config types, resolvers, validators, account helpers, rateLimit.outbound (F061)
│   ├── gateway.ts                  # Gateway adapter (start/stop Commune WS, reconnect backfill F061)
│   ├── outbound.ts                 # Send messages, media, artifacts, effects to Commune (token-bucket queued, F061)
│   ├── send-queue.ts               # Per-account token bucket + OutboundQueueOverflowError (F061)
│   ├── inbound.ts                  # Receive and normalize Commune events → OpenClaw messages
│   ├── threading.ts                # Thread support adapter
│   ├── streaming.ts                # SSE-based streaming/GenUI adapter
│   ├── voice.ts                    # Voice channel join/leave/audio (optional)
│   ├── artifacts.ts                # Artifact upload + viewer integration
│   ├── effects.ts                  # Visual effects (fireworks etc.) tool/adapter
│   ├── forward-auth/
│   │   ├── types.ts                # ForwardAuthProvider interface + config types
│   │   ├── index.ts                # Factory + config resolution + re-exports
│   │   └── authentik.ts            # Authentik OAuth2 client credentials provider
│   ├── approval-handler.runtime.ts # Centralized approval lifecycle adapter (v2026.4.11)
│   ├── actions.ts                  # Message actions adapter (reactions, pins, etc.)
│   └── tools/
│       ├── commune-effects.ts      # Agent tool: trigger visual effects
│       ├── commune-artifacts.ts    # Agent tool: upload/display artifacts
│       └── commune-audio.ts        # Agent tool: upload/play audio files
│   └── types/
│       ├── plugin-sdk.ts           # Local type stubs for OpenClaw Plugin SDK
│       └── sdk/                    # SDK path shims for openclaw/plugin-sdk/* imports
├── tests/
│   └── *.test.ts
└── skills/
    └── commune-channel/
        └── SKILL.md                # Optional bundled skill for agent guidance
```

---

## Step 1 — Plugin Manifest (`openclaw.plugin.json`)

```json
{
  "id": "commune",
  "name": "Commune",
  "version": "0.1.0",
  "description": "Commune real-time community platform channel plugin for OpenClaw",
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "baseUrl": {
        "type": "string",
        "description": "Commune server base URL (e.g. https://commune.example.com)"
      },
      "enableArtifacts": { "type": "boolean", "default": true },
      "enableEffects": { "type": "boolean", "default": true },
      "enableVoice": { "type": "boolean", "default": false },
      "enableGenui": { "type": "boolean", "default": true }
    }
  },
  "uiHints": {
    "baseUrl": {
      "label": "Commune Server URL",
      "placeholder": "https://commune.example.com"
    },
    "enableArtifacts": { "label": "Enable Artifact Viewer" },
    "enableEffects": { "label": "Enable Visual Effects" },
    "enableVoice": { "label": "Enable Voice Channels" },
    "enableGenui": { "label": "Enable Streaming GenUI (SSE)" }
  }
}
```

---

## Step 2 — Package Configuration (`package.json`)

```json
{
  "name": "@commune/openclaw-plugin",
  "version": "0.1.0",
  "type": "module",
  "openclaw": {
    "extensions": ["./src/index.ts"],
    "channel": {
      "id": "commune",
      "label": "Commune",
      "selectionLabel": "Commune (self-hosted)",
      "docsPath": "/channels/commune",
      "docsLabel": "commune",
      "blurb": "Self-hosted Discord-like community platform with GenUI, artifacts, and effects.",
      "order": 70,
      "aliases": ["cm"]
    },
    "install": {
      "npmSpec": "@commune/openclaw-plugin",
      "localPath": "extensions/commune",
      "defaultChoice": "local"
    }
  },
  "dependencies": {},
  "devDependencies": {
    "vitest": "^3.0.0",
    "typescript": "^5.7.0"
  }
}
```

---

## Step 3 — Entry Point (`src/index.ts`)

```typescript
import type { PluginAPI } from "openclaw/plugin-sdk/core";
import { communeChannelPlugin } from "./channel.js";
import { registerCommuneTools } from "./tools/index.js";

export default function register(api: PluginAPI) {
  // Register Commune as a messaging channel
  api.registerChannel({ plugin: communeChannelPlugin });

  // Register agent tools for Commune-specific features
  registerCommuneTools(api);

  // Register background service for Commune WS connection
  api.registerService({
    id: "commune-ws",
    start: () => api.logger.info("[commune] WebSocket service ready"),
    stop: () => api.logger.info("[commune] WebSocket service stopped"),
  });

  api.logger.info("[commune] Plugin registered");
}
```

---

## Step 4 — Channel Plugin (`src/channel.ts`)

This is the core file. Model it after the Discord extension pattern. Key adapters:

```typescript
import type { ChannelPlugin } from "openclaw/plugin-sdk/core";
import { getCommuneRuntime } from "./runtime.js";

export const communeChannelPlugin: ChannelPlugin = {
  id: "commune",

  meta: {
    id: "commune",
    label: "Commune",
    selectionLabel: "Commune (self-hosted)",
    docsPath: "/channels/commune",
    blurb:
      "Self-hosted community platform with servers, channels, DMs, GenUI, artifacts, and effects.",
    aliases: ["cm"],
  },

  // --- Capabilities (v2026.4.11 ChannelCapabilities) ---
  capabilities: {
    chatTypes: ["direct", "channel", "thread"],
    reactions: true,
    threads: true,
    media: true,
    effects: true, // sendWithEffect action support
    edit: true, // message editing
    reply: true, // reply-to support
    blockStreaming: true, // SSE/NDJSON block streaming with coalescing
  },

  // --- Config adapter ---
  config: {
    listAccountIds: (cfg) => Object.keys(cfg.channels?.commune?.accounts ?? {}),
    resolveAccount: (cfg, accountId) =>
      cfg.channels?.commune?.accounts?.[accountId ?? "default"] ?? {
        accountId,
      },
    inspectAccount: (cfg, accountId) => {
      const acct = cfg.channels?.commune?.accounts?.[accountId ?? "default"];
      return {
        accountId: accountId ?? "default",
        enabled: acct?.enabled ?? false,
        configured: !!acct?.token,
        baseUrl:
          acct?.baseUrl ?? cfg.plugins?.entries?.commune?.config?.baseUrl,
      };
    },
  },

  // --- Outbound (sending messages) ---
  outbound: {
    deliveryMode: "direct",
    sendText: async ({ text, target, account, options }) => {
      const runtime = getCommuneRuntime();
      return runtime.outbound.sendText({ text, target, account, options });
    },
    sendMedia: async ({ media, target, account }) => {
      const runtime = getCommuneRuntime();
      return runtime.outbound.sendMedia({ media, target, account });
    },
  },

  // --- Gateway adapter (start/stop WS) ---
  gateway: {
    start: async ({ cfg, accountId }) => {
      const runtime = getCommuneRuntime();
      await runtime.gateway.connect(cfg, accountId);
    },
    stop: async ({ accountId }) => {
      const runtime = getCommuneRuntime();
      await runtime.gateway.disconnect(accountId);
    },
  },

  // --- Threading ---
  threading: {
    createThread: async ({ target, threadName, message }) => {
      const runtime = getCommuneRuntime();
      return runtime.threading.create({ target, threadName, message });
    },
  },

  // --- Streaming (GenUI via SSE) ---
  streaming: {
    startStream: async ({ target, account }) => {
      const runtime = getCommuneRuntime();
      return runtime.streaming.startSSE({ target, account });
    },
    pushChunk: async ({ streamId, chunk }) => {
      const runtime = getCommuneRuntime();
      return runtime.streaming.pushChunk({ streamId, chunk });
    },
    endStream: async ({ streamId }) => {
      const runtime = getCommuneRuntime();
      return runtime.streaming.end({ streamId });
    },
  },

  // --- Directory (peer/group listing) ---
  directory: {
    self: async () => null,
    listPeers: async (params) =>
      getCommuneRuntime().directory.listPeers(params),
    listGroups: async (params) =>
      getCommuneRuntime().directory.listGroups(params),
  },

  // --- Messaging helpers ---
  messaging: {
    normalizeTarget: (target) => {
      // Commune targets: "server:ID#channel:ID", "dm:userId", "thread:ID"
      if (target.startsWith("dm:")) return target;
      if (target.startsWith("channel:")) return target;
      if (target.startsWith("thread:")) return target;
      return `channel:${target}`;
    },
    targetResolver: {
      looksLikeId: (input) => /^(dm|channel|thread|server):/.test(input),
      hint: "<channel:ID|dm:userID|thread:ID>",
    },
  },
};
```

---

## Step 5 — OpenClaw Configuration

Users configure Commune under `channels.commune` in `~/.openclaw/openclaw.json`:

```json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "enabled": true,
          "token": "COMMUNE_BOT_TOKEN",
          "baseUrl": "https://commune.example.com"
        }
      },
      "serverPolicy": "allowlist",
      "servers": {
        "SERVER_ID": {
          "requireMention": false,
          "users": ["USER_ID"],
          "channels": {}
        }
      },
      "dm": {
        "policy": "pairing"
      }
    }
  },
  "plugins": {
    "entries": {
      "commune": {
        "enabled": true,
        "config": {
          "baseUrl": "https://commune.example.com",
          "enableArtifacts": true,
          "enableEffects": true,
          "enableGenui": true,
          "enableVoice": false
        }
      }
    }
  }
}
```

---

## Step 6 — Commune-Specific Agent Tools

Register tools so the OpenClaw agent can use Commune-unique features:

### Visual Effects Tool (`tools/commune-effects.ts`)

```typescript
import { Type } from "@sinclair/typebox";
import type { PluginAPI } from "openclaw/plugin-sdk/core";

export function registerEffectsTool(api: PluginAPI) {
  api.registerTool({
    name: "commune_trigger_effect",
    description:
      "Trigger a visual effect (like fireworks) visible to all members of a Commune server",
    parameters: Type.Object({
      channelId: Type.String({ description: "The Commune channel ID" }),
      effect: Type.String({
        description: "Effect type: fireworks, confetti, snow, hearts",
        enum: ["fireworks", "confetti", "snow", "hearts"],
      }),
    }),
    async execute(_id, params) {
      const runtime = getCommuneRuntime();
      // Effects are WebSocket-only — send via the WS connection
      await runtime.effects.trigger({
        channelId: params.channelId,
        effectType: params.effect,
      });
      return {
        content: [
          {
            type: "text",
            text: `Effect "${params.effect}" triggered in channel ${params.channelId}`,
          },
        ],
      };
    },
  });
}
```

### Artifact Upload Tool (`tools/commune-artifacts.ts`)

```typescript
import { Type } from "@sinclair/typebox";

export function registerArtifactsTool(api: PluginAPI) {
  api.registerTool({
    name: "commune_upload_artifact",
    description:
      "Create or update an artifact in Commune. Pass `artifactId` to edit an " +
      "existing artifact (F063 — requires EDIT_ARTIFACTS permission server-side " +
      "and the `agent:artifacts` edit opt-in on the agent record). Omit `artifactId` " +
      "to create a new artifact. The artifact is displayed in the Commune artifact " +
      "viewer and saved to the artifact list with versioning.",
    parameters: Type.Object({
      target: Type.String({
        description: "Commune channel target (channel:ID or dm:userID)",
      }),
      artifactId: Type.Optional(
        Type.String({
          description:
            "If provided, update (PUT) the existing artifact; otherwise create (POST). " +
            "Editable types: text, markdown, json. html/image are read-only.",
        }),
      ),
      title: Type.String({ description: "Artifact title" }),
      content: Type.String({
        description: "Artifact content (max 5MB)",
      }),
      contentType: Type.String({
        description: "Content type",
        enum: ["text/html", "text/markdown", "text/plain", "application/json"],
        default: "text/markdown",
      }),
    }),
    async execute(_id, params) {
      const runtime = getCommuneRuntime();
      // Nonce lives inside runtime.artifacts so retries can reuse it.
      // F063 PUT dedupes on saveNonce; POST uses the message nonce.
      const result = await runtime.artifacts.upsert({
        target: params.target,
        artifactId: params.artifactId,
        title: params.title,
        content: params.content,
        contentType: params.contentType,
      });
      const verb = params.artifactId ? "updated" : "uploaded";
      return {
        content: [
          {
            type: "text",
            text: `Artifact "${params.title}" ${verb}: ${result.artifactUrl}`,
          },
        ],
      };
    },
  });
}
```

### Audio Playback Tool (`tools/commune-audio.ts`)

```typescript
import { Type } from "@sinclair/typebox";

export function registerAudioTool(api: PluginAPI) {
  api.registerTool({
    name: "commune_play_audio",
    description: "Play a soundboard audio file in a Commune channel",
    parameters: Type.Object({
      channelId: Type.String({ description: "Channel ID" }),
      soundId: Type.String({ description: "Soundboard sound ID to play" }),
    }),
    async execute(_id, params) {
      const runtime = getCommuneRuntime();
      // Audio playback uses WebSocket sound:play event
      await runtime.ws.send({
        type: "sound:play",
        channelId: params.channelId,
        soundId: params.soundId,
      });
      return {
        content: [
          {
            type: "text",
            text: `Audio playback started in ${params.channelId}`,
          },
        ],
      };
    },
  });
}
```

---

## Step 7 — Session Key Mapping

Follow the Discord convention for session keys:

| Context        | Session Key Pattern                           |
| -------------- | --------------------------------------------- |
| DM             | `agent:<agentId>:commune:dm:<userId>`         |
| Server Channel | `agent:<agentId>:commune:channel:<channelId>` |
| Thread         | `agent:<agentId>:commune:thread:<threadId>`   |

Display names use: `commune:<serverSlug>#<channelSlug>`

---

## Step 8 — ACP Bindings (Agent Communication Protocol)

ACP enables per-conversation agent binding — map specific Commune channels/DMs
to dedicated agent sessions with independent context, working directory, and mode.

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

### Session Key Convention

ACP sessions use: `agent:{agentId}:acp:binding:commune:{accountId}:{hash16}`

Where hash16 = first 16 chars of SHA256(`commune:{accountId}:{conversationId}`).

### Implementation Notes

- ACP binding resolution is in `src/acp.ts`
- `sessionKeyFor()` in `inbound.ts` checks ACP bindings before standard routing
- ACP-bound conversations bypass `requireMention` (always accepted)
- Binding mode defaults to `"persistent"` if not specified
- Compatible with OpenClaw core's `bindings[]` config array and ACP session manager
- The plugin handles **binding resolution and session key routing** only —
  ACP runtime machinery (session management, turn dispatch) lives in OpenClaw core

---

## Key Implementation Notes

1. **Plugin SDK types**: The plugin uses local type stubs at `src/types/plugin-sdk.ts`
   (v2026.4.11) and SDK path shims in `src/types/sdk/` (mapped via `openclaw/plugin-sdk/*`
   tsconfig paths). These mirror the core SDK interfaces without requiring monorepo imports.
   When integrating into the OpenClaw monorepo, replace the path shims with real
   `openclaw/plugin-sdk/*` subpath imports.

2. **Config validation**: The manifest `configSchema` is validated before plugin code runs.
   Runtime code should trust validated config but still handle missing optional fields.

3. **Streaming GenUI**: Commune supports SSE-based streaming via
   `POST /api/v1/channels/{channelId}/messages/stream/sse`. The agent sends **NDJSON events**
   in the request body (`stream:start`, `block:add`, `block:delta`, `block:end`, `stream:end`)
   and receives **SSE ack events** back (`stream:started` with `{streamId, messageId}`,
   `block:added`, `stream:ended`). Block coalescing defaults:
   `{ minChars: 1500, idleMs: 1000 }`. The agent can stream structured component blocks
   (text, code, table, card, svg, stat-delta, comparison, timeline, stepper, approval,
   diff-viewer, sparkline-row, poll, checklist, heatmap-calendar, map, etc.) chunk-by-chunk.
   SVG blocks are particularly powerful — agents can generate diagrams, charts, and animated
   visualizations that render inline in chat. The `map` block renders interactive
   OpenStreetMap maps with markers, routes, and click interactions (lazy-loaded, 50 markers
   max, 10 routes max). The v3 block types (stat-delta, comparison, timeline, etc.) are
   3-8x more token-efficient than SVG equivalents for structured data presentation.

4. **Block-level updates (post-delivery patching)**: After a message is delivered, the
   agent can update specific blocks by ID without re-sending the entire component payload.
   Use `PATCH /api/v1/messages/:messageId` with a `blockUpdates` array:

   ```json
   {
     "blockUpdates": [{ "id": "my-svg", "content": "<svg>...updated...</svg>" }]
   }
   ```

   This enables live-updating dashboards (e.g., CI/CD pipelines that update stage-by-stage).
   Blocks must have an `id` set at creation time. Fields are shallow-merged — only provided
   fields are replaced. Unknown IDs are silently skipped. The existing `message:updated`
   WebSocket event delivers changes to all channel subscribers automatically.

5. **Component Interactions**: When a user clicks a button (or interacts with any GenUI
   action element), Commune broadcasts a `component:interaction` event via WebSocket.
   The plugin normalizes this into an `InboundMessage` with `isComponentInteraction: true`
   and fields for `interactionAction`, `interactionKind`, `interactionValues`,
   `interactionFields`, and `interactionMessageId`. These always set `mentionsAgent: true`
   to bypass `requireMention` policies. The agent routes on `interactionAction` (which is
   also set as `content`) to handle the interaction. See `inbound.ts` for the
   `extractComponentInteraction()` function.

6. **Artifacts endpoint (F063-aware)**: `POST /api/v1/artifacts` creates artifacts
   (text/markdown/json/html). CRUD via `GET/PUT/DELETE /api/v1/artifacts/{id}`. Render
   via `GET /api/v1/artifacts/{id}/render`. These appear in the artifact viewer and
   are persisted in an artifact list. Messages can reference artifacts via
   `artifactIds` field (F058, max 10 refs per message). Exposed via the
   `commune_upload_artifact` and `commune_list_artifacts` agent tools.

   **F063 editing surface (Phase A, shipped 2026-04-14, hardened + plugin-integrated 2026-04-15):** `PUT /artifacts/:id` requires
   `EDIT_ARTIFACTS` (bit 28) or author fallback, accepts a `saveNonce` UUID for
   retry idempotency, and writes a new row to `artifact_versions` on every accepted
   save. Only `text`, `markdown`, and `json` are editable (`html` and `image` remain
   read-only). Rate limited to 1 save per artifact per 2s. Soft-lock surface via
   `POST/DELETE /artifacts/:id/lock` (60s TTL, Redis-backed, advisory only — saves
   without the lock still succeed). Version history via `GET /artifacts/:id/versions`
   and `POST /artifacts/:id/versions/:versionId/restore` (copy-forward, non-destructive).
   WS events: `artifact:lock_acquired`, `artifact:lock_released`, and `artifact:updated`
   fire on every save with `{ artifactId, editorId, versionNumber, updatedAt, contentChanged }`.

   **F063 hardening (2026-04-15)**: the save path is fully transactional, supports
   `baseVersion` optimistic concurrency (`WHERE updated_at = ?` → 409 `VERSION_CONFLICT`),
   enforces a 30s pre-tx `LOCK_EXPIRING` guard, and emits `commune_artifact_content_bytes`
   - `commune_artifact_lock_duration_seconds` Prometheus histograms.

   **Plugin integration (2026-04-15, this module)**:
   - `openclaw-commune/src/tools/commune-update-artifact.ts` — the `commune_update_artifact`
     tool, gated behind the `enableArtifactEditing: false` config flag (default off so
     operators opt in deliberately).
   - `openclaw-commune/src/artifacts.ts` — `updateArtifact(runtime, id, changes, { baseVersion?, saveNonce? })`
     wraps the PUT in `sendWithRetry`, generates `saveNonce` once via `crypto.randomUUID()`
     outside the retry loop, and decodes 4xx responses into typed classes
     (`ArtifactVersionConflictError`, `ArtifactLockHeldError`, `ArtifactLockExpiringError`,
     `ArtifactUnsupportedTypeError`, `ArtifactContentTooLargeError`, `ArtifactForbiddenError`,
     `ArtifactRateLimitedError`, plus the base `ArtifactApiError`).
   - `openclaw-commune/src/artifact-events.ts` — module-level event bus with
     `subscribeToArtifact(id, handler)` + an advisory `getCachedLock(id)` cache populated
     from `artifact:lock_acquired` / evicted on `artifact:lock_released`. Dispatched from
     `gateway.ts`'s WS parse loop via `tryNormalizeArtifactEvent` (which lives next to
     `normalizeWsEvent` in `inbound.ts`).

   **Operator prerequisites for the plugin's editing path**: set
   `plugins.entries.commune.config.enableArtifactEditing: true` AND grant the bot's
   role the `EDIT_ARTIFACTS` permission on the target server. A one-time warn log
   fires at tool-registration time as a reminder. Without the permission, every
   save returns a clean `ArtifactForbiddenError` ⇒ `{ ok: false, code: "FORBIDDEN" }`
   envelope to the agent — no double-posting, no retry storm.

   Phase B (CRDT real-time co-editing, gated on `collaboration_mode='realtime'`)
   is **not yet shipped** — plugin code should not assume it.

   **F065 artifact scope (shipped 2026-04-18)**: `Artifact` gains
   `categoryId: string | null` alongside `channelId: string | null`. Exactly one
   may be non-null per artifact (DB `CHECK artifacts_scope_exclusive`); both null
   means server-wide. `POST /api/v1/artifacts`, `POST /api/v1/artifacts/upload`
   (multipart), and `GET /api/v1/artifacts` all accept a `categoryId` field and
   reject 400 when both `channelId` and `categoryId` are supplied. The plugin
   mirrors the mutual-exclusion rule client-side in `src/artifacts.ts` and in
   the `commune_upload_artifact` / `commune_list_artifacts` tools to fail fast
   before a guaranteed-400 round trip. Permission dispatch for category-scoped
   artifacts flows through `checkCategory{View,Upload,Edit,Manage}Artifacts` on
   the gateway — a new `category_permission_overrides` table parallels
   `channel_permission_overrides`. **`BindingTargetType` widening to `"category"`
   is gateway-only**; the plugin does not currently call Commune's native
   bindings API (ACP routing still reads `bindings[]` from `openclaw.json`).

7. **Visual effects & sendWithEffect**: Effects are **WebSocket-only** — send
   `effect:trigger` with `{channelId, effectType}` via WS. 5s per-user cooldown.
   Available as:
   - Agent tool: `commune_trigger_effect` (standalone effect via WS)
   - Message action: `sendWithEffect` (message + effect in one action, effect is best-effort)

8. **Thread operations**: Threads are created from a message via
   `POST /api/v1/messages/{messageId}/thread`. Thread listing uses
   `GET /api/v1/channels/{channelId}/threads` (max 50). Replies via
   `POST /api/v1/threads/{threadId}/replies`.

9. **Message actions**: The plugin exposes 12 actions: `send`, `reply`, `edit`, `delete`,
   `react`, `unreact`, `pin`, `unpin`, `sendWithEffect`, `thread-create`, `thread-list`,
   `thread-reply`. The `ChannelMessageActionName` type supports 15 action names total
   (including `sendAttachment`, `search`, `list-pins` for future use).

10. **Voice channels**: Voice is stub-only (`enableVoice: false` default). The Commune
    gateway has no voice message type in its messages API. Full voice requires LiveKit
    bot token integration.

11. **File attachments**: Upload via `POST /api/v1/channels/{channelId}/files` (FormData),
    then reference returned `fileIds` in the message POST body.

12. **DM conversation model**: DMs use a conversation abstraction, not direct user posting.
    Use `POST /api/v1/dm/conversations/find-or-create` with `{targetUserId}` to get a
    conversation, then `POST /api/v1/dm/conversations/{conversationId}/messages` to send.

13. **Authentication**: Commune supports JWT Bearer tokens and API tokens (`cmc_` prefix
    with scope-based permissions). Both via `Authorization` header or `ACCESS_TOKEN_COOKIE`.
    WebSocket auth happens during HTTP upgrade to `/ws`.

14. **Security**: Follow OpenClaw security patterns:
    - DM policy (disabled/pairing/allowlist/open)
    - Server/channel allowlists with per-channel allow/deny rules
    - Mention requirements per server
    - SSRF protection on all outbound URLs
    - Token redaction in error messages

15. **Testing**: Write Vitest tests. Use `vitest.extensions.config.ts` pattern from OpenClaw.

16. **audioAsVoice limitation**: The OpenClaw core supports `audioAsVoice` in `ReplyPayload`
    but the Commune gateway's messages API has no voice message type. This cannot be
    implemented without gateway-side changes.

17. **F061 outbound token bucket** (`send-queue.ts`): every outbound `sendText`/`sendMedia`
    passes through a per-account token bucket before hitting the HTTP helper. Defaults:
    10 msgs/s sustained, burst of 20, 100-pending cap. On overflow the enqueue rejects
    synchronously with `OutboundQueueOverflowError`. Tunable via
    `channels.commune.rateLimit.outbound.{sustainedPerSecond,burst,maxQueue}` in user
    config. Per-account isolation — saturating `default` does not affect `staging`.
    Do NOT bypass the queue if you add new outbound code paths.

18. **F061/F062/F063 idempotency nonce + retry**: `ensureNonce()` in `outbound.ts`
    injects a `crypto.randomUUID()` on every send that lacks a caller-supplied nonce
    ONCE, before the retry loop opens. `sendWithRetry()` in `send-retry.ts` then
    wraps the actual HTTP call — 5xx / 429 / network errors get bounded exponential
    backoff (max 3 attempts, 200ms base, 2000ms cap); 4xx responses other than 429
    fail fast. Same pattern reused by F063's `updateArtifact` helper in
    `openclaw-commune/src/artifacts.ts`: the `saveNonce` is generated once via
    `crypto.randomUUID()`, the PUT body is wrapped in `sendWithRetry`, and 409
    responses (`LOCK_HELD`, `LOCK_EXPIRING`, `VERSION_CONFLICT`) throw typed
    `ArtifactApiError` subclasses that are NOT retried — the caller (agent tool)
    decides whether to re-read and retry. Pattern to remember: **nonce outside the
    retry loop, typed error decoding inside**. Never generate a fresh nonce per
    attempt — that reopens the F062 double-post window.

19. **F061 reconnect backfill**: `gateway.ts:performReconnectBackfill` runs on every
    reconnect (not first connect) and fetches any messages missed during the WS gap via
    `GET /api/v1/channels/:id/messages?after=<lastSeenId>&limit=100`. Results are fed
    through `normalizeWsEvent` → `onMessage` — the same path live events take — so
    downstream code cannot distinguish them. Per-channel state (`lastSeenByChannel`,
    `lastSeenAtByChannel`) is updated on live `message:new`/`message:updated` events.
    Bounds: 500 messages or 1 hour per channel, then bail out with a single warning.
    Per-channel errors are isolated — one failure does not block other channels.
    First connect is never backfilled (tracked via `hasConnectedBefore`). **L033**:
    the gateway's `after=<id>` cursor uses `gt(createdAt)` which can return the anchor
    row itself due to millisecond/microsecond precision loss; `backfillChannel` filters
    out `m.id === lastSeenId` before emitting to `onMessage`.

20. **F061 safeFetch**: for any plugin code that calls `fetch()` with an agent-supplied
    URL, use `safeFetch` from `runtime.ts`, NOT raw `fetch`. `safeFetch` forces
    `redirect: "manual"`, re-runs `validateUrl` on each `Location` header up to 3 hops,
    and throws `BlockedRedirectError` / `TooManyRedirectsError` on violation. Applied
    in `channel.ts:sendMedia` and `tools/commune-audio.ts`. Adding new agent-URL fetch
    sites without using `safeFetch` reintroduces the SSRF redirect-chain gap.

---

## Development Workflow

```bash
# 1. Create the plugin directory
mkdir -p ~/.openclaw/extensions/commune/src

# 2. Initialize
cd ~/.openclaw/extensions/commune
npm init -y
# Edit package.json to add openclaw.extensions

# 3. Create openclaw.plugin.json (see Step 1)

# 4. Implement src/index.ts and other modules

# 5. Install deps
npm install

# 6. Enable in config
# Add channels.commune and plugins.entries.commune to ~/.openclaw/openclaw.json

# 7. Restart gateway
openclaw gateway restart

# 8. Test
openclaw channels status
openclaw plugins list
```

---

## Reference Files

For detailed information, read:

- `references/plugin-architecture.md` — Full OpenClaw plugin SDK reference (manifest, hooks, lifecycle, config schema, distribution)
- `references/commune-platform.md` — Commune platform API, features, and mapping to OpenClaw concepts
- `references/discord-reference.md` — Discord plugin patterns to follow (channel.ts structure, capabilities, config shape, outbound, threading, streaming, actions)
