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

OpenClaw (v2026.3.13+, latest stable) is an open-source personal AI assistant that
connects to messaging platforms via **channel plugins**. Plugins are TypeScript modules
loaded at runtime by the OpenClaw Gateway via `jiti`. They run in-process and register
channels, tools, CLI commands, services, and hooks.

Commune mirrors Discord's core concepts (servers, channels, DMs, threads, voice) but adds
unique capabilities: **streaming GenUI via SSE**, an **artifact viewer** (HTML/Markdown),
**visual effects broadcast** (e.g. fireworks), and **audio file playback**.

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
│   ├── runtime.ts                  # Singleton runtime state (Commune WS client, caches)
│   ├── config.ts                   # Config types, resolvers, validators, account helpers
│   ├── gateway.ts                  # Gateway adapter (start/stop Commune WS connection)
│   ├── outbound.ts                 # Send messages, media, artifacts, effects to Commune
│   ├── inbound.ts                  # Receive and normalize Commune events → OpenClaw messages
│   ├── threading.ts                # Thread support adapter
│   ├── streaming.ts                # SSE-based streaming/GenUI adapter
│   ├── voice.ts                    # Voice channel join/leave/audio (optional)
│   ├── artifacts.ts                # Artifact upload + viewer integration
│   ├── effects.ts                  # Visual effects (fireworks etc.) tool/adapter
│   ├── actions.ts                  # Message actions adapter (reactions, pins, etc.)
│   └── tools/
│       ├── commune-effects.ts      # Agent tool: trigger visual effects
│       ├── commune-artifacts.ts    # Agent tool: upload/display artifacts
│       └── commune-audio.ts        # Agent tool: upload/play audio files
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

  // --- Capabilities ---
  capabilities: {
    chatTypes: ["direct", "group"],
    media: { send: true, receive: true },
    threads: true,
    streaming: true, // SSE-based streaming GenUI
    reactions: true,
    attachments: true,
    // Commune-specific (extended)
    artifacts: true,
    effects: true,
    voice: false, // opt-in via config
    screenShare: false, // read-only awareness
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
      serverId: Type.String({ description: "The Commune server ID" }),
      effect: Type.String({
        description: "Effect type: fireworks, confetti, snow, hearts",
        enum: ["fireworks", "confetti", "snow", "hearts"],
      }),
      duration: Type.Optional(
        Type.Number({ description: "Duration in seconds (default: 5)" }),
      ),
    }),
    async execute(_id, params) {
      const runtime = getCommuneRuntime();
      const result = await runtime.effects.trigger({
        serverId: params.serverId,
        effect: params.effect,
        duration: params.duration ?? 5,
      });
      return {
        content: [
          {
            type: "text",
            text: `Effect "${params.effect}" triggered on server ${params.serverId}`,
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
      "Upload an artifact (HTML or Markdown) to a Commune channel. " +
      "The artifact is displayed in the Commune artifact viewer and saved to the artifact list.",
    parameters: Type.Object({
      target: Type.String({
        description: "Commune channel target (channel:ID or dm:userID)",
      }),
      title: Type.String({ description: "Artifact title" }),
      content: Type.String({
        description: "Artifact content (HTML or Markdown)",
      }),
      contentType: Type.String({
        description: "Content type",
        enum: ["text/html", "text/markdown"],
        default: "text/html",
      }),
    }),
    async execute(_id, params) {
      const runtime = getCommuneRuntime();
      const result = await runtime.artifacts.upload({
        target: params.target,
        title: params.title,
        content: params.content,
        contentType: params.contentType,
      });
      return {
        content: [
          {
            type: "text",
            text: `Artifact "${params.title}" uploaded: ${result.artifactUrl}`,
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
    description: "Upload and play an audio file in a Commune channel",
    parameters: Type.Object({
      target: Type.String({ description: "Channel target" }),
      audioUrl: Type.String({ description: "URL of the audio file to play" }),
      title: Type.Optional(
        Type.String({ description: "Display title for the audio" }),
      ),
    }),
    async execute(_id, params) {
      const runtime = getCommuneRuntime();
      await runtime.audio.play({
        target: params.target,
        audioUrl: params.audioUrl,
        title: params.title,
      });
      return {
        content: [
          { type: "text", text: `Audio playback started in ${params.target}` },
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

## Key Implementation Notes

1. **Plugin SDK imports**: Use subpath imports only:
   - `openclaw/plugin-sdk/core` for generic APIs
   - Do NOT use `openclaw/plugin-sdk` (monolithic import is forbidden by lint rules)

2. **Config validation**: The manifest `configSchema` is validated before plugin code runs.
   Runtime code should trust validated config but still handle missing optional fields.

3. **Streaming GenUI**: Commune supports SSE-based streaming. Implement the `streaming`
   adapter on the channel plugin to push incremental UI updates. The agent can stream
   structured component blocks (text, code, table, card, svg, etc.) chunk-by-chunk via
   SSE to Commune clients. SVG blocks are particularly powerful — agents can generate
   diagrams, charts, and animated visualizations that render inline in chat. See the
   bundled commune skill (`skills/commune/SKILL.md`) for the full block type reference
   and SVG capabilities.

4. **Component Interactions**: When a user clicks a button (or interacts with any GenUI
   action element), Commune broadcasts a `component:interaction` event via WebSocket.
   The plugin normalizes this into an `InboundMessage` with `isComponentInteraction: true`
   and fields for `interactionAction`, `interactionKind`, `interactionValues`,
   `interactionFields`, and `interactionMessageId`. These always set `mentionsAgent: true`
   to bypass `requireMention` policies. The agent routes on `interactionAction` (which is
   also set as `content`) to handle the interaction. See `inbound.ts` for the
   `extractComponentInteraction()` function.

5. **Artifacts endpoint**: Commune exposes an agent endpoint for uploading artifacts
   (HTML/Markdown). These appear in the artifact viewer and are persisted in an artifact list.
   Wire this through both the outbound adapter and a dedicated agent tool.

6. **Visual effects**: The effects API broadcasts visual effects (fireworks, confetti, etc.)
   to all connected server members. Expose as an agent tool, not an outbound adapter.

7. **Voice channels**: Voice is opt-in. When enabled, the plugin should handle join/leave
   and basic audio streaming. Screen share is read-only awareness (no capture).

8. **File attachments**: Commune supports file uploads similar to Discord. Use the standard
   OpenClaw media adapter pattern for send/receive.

9. **Security**: Follow OpenClaw security patterns:
   - DM policy (pairing/allowlist/open)
   - Server/channel allowlists
   - Mention requirements for group channels
   - Token stored as SecretRef-compatible value

10. **Testing**: Write Vitest tests. Use `vitest.extensions.config.ts` pattern from OpenClaw.

11. **Distribution**: Publish as an npm package or install locally via
    `openclaw plugins install ./path/to/commune-plugin`.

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
