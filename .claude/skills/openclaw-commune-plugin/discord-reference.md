# Discord Plugin Reference (for Commune Plugin Authors)

> Patterns from OpenClaw's bundled Discord extension to follow when building
> the Commune channel plugin. Located at `extensions/discord/` in the OpenClaw repo.

## Table of Contents

1. [File Structure](#file-structure)
2. [Plugin Registration](#plugin-registration)
3. [Channel Plugin Shape](#channel-plugin-shape)
4. [Config Pattern](#config-pattern)
5. [SDK Imports](#sdk-imports)
6. [Outbound Adapter](#outbound-adapter)
7. [Inbound Events](#inbound-events)
8. [Threading](#threading)
9. [Streaming](#streaming)
10. [Actions](#actions)
11. [Directory](#directory)
12. [Session Keys](#session-keys)
13. [Gateway Lifecycle](#gateway-lifecycle)
14. [DM & Group Policies](#dm--group-policies)
15. [Components & Forms](#components--forms)

---

## File Structure

The Discord extension follows this layout:

```
extensions/discord/
├── openclaw.plugin.json      # Plugin manifest
├── package.json              # Package with openclaw.extensions
├── src/
│   ├── index.ts              # Entry: register(api) → registerChannel
│   ├── channel.ts            # ChannelPlugin definition (all adapters)
│   ├── runtime.ts            # Singleton runtime (Discord.js client, caches)
│   ├── config.ts             # Config types, account resolution, migration
│   ├── gateway.ts            # Start/stop Discord gateway connection
│   ├── outbound.ts           # Send text/media/embeds/components
│   ├── inbound.ts            # Receive and normalize Discord events
│   ├── threading.ts          # Thread/forum support
│   ├── streaming.ts          # Message streaming (edit-based)
│   ├── actions.ts            # Reactions, pins, message management
│   ├── voice.ts              # Voice channel support
│   └── directory.ts          # Peer/group listing from config + live API
└── tests/
    └── *.test.ts
```

The Commune plugin should mirror this structure closely.

---

## Plugin Registration

Discord's `index.ts` registers the channel plugin:

```typescript
import { discordChannelPlugin } from "./channel.js";

export default function register(api) {
  api.registerChannel({ plugin: discordChannelPlugin });
}
```

For Commune, also register:

- Agent tools (effects, artifacts, audio)
- Background service for WS management
- Optional CLI commands

---

## Channel Plugin Shape

Discord's channel.ts exports a `ChannelPlugin` object with these key adapters:

```typescript
export const discordChannelPlugin: ChannelPlugin = {
  id: "discord",

  meta: {
    id: "discord",
    label: "Discord",
    selectionLabel: "Discord (Bot API)",
    docsPath: "/channels/discord",
    blurb: "Chat via Discord DMs and guild channels.",
    aliases: ["dc"],
  },

  capabilities: {
    chatTypes: ["direct", "group"],
    media: { send: true, receive: true },
    threads: true,
    streaming: true,
    reactions: true,
    attachments: true,
  },

  config: { ... },
  outbound: { ... },
  gateway: { ... },
  threading: { ... },
  streaming: { ... },
  directory: { ... },
  messaging: { ... },
  resolver: { ... },
  actions: { ... },
  security: { ... },
  setup: { ... },
  status: { ... },
};
```

### Key Patterns to Copy

1. **Lazy runtime access**: Use `getCommuneRuntime()` (like `getDiscordRuntime()`)
   to defer initialization. Don't create connections at import time.

2. **Config-first directory**: `listPeers`/`listGroups` have both config-based
   (offline) and live API versions. Prefer config-based for CLI/status commands.

3. **Outbound normalization**: `normalizeTarget()` ensures consistent target
   format regardless of how the user specifies it.

---

## Config Pattern

Discord config lives under `channels.discord`:

```json
{
  "channels": {
    "discord": {
      "accounts": {
        "default": {
          "token": "BOT_TOKEN",
          "enabled": true
        }
      },
      "dm": {
        "policy": "pairing",
        "allowFrom": ["USER_ID"]
      },
      "groupPolicy": "allowlist",
      "guilds": {
        "GUILD_ID": {
          "requireMention": true,
          "users": ["USER_ID"],
          "channels": {
            "CHANNEL_ID": {
              "allow": true,
              "systemPrompt": "Optional per-channel prompt"
            }
          },
          "reactionNotifications": "own"
        }
      },
      "allowBots": false,
      "voice": { ... },
      "messages": {
        "ackReaction": "👀",
        "removeAckAfterReply": true,
        "replyToMode": "reply"
      },
      "execApprovals": {
        "enabled": false,
        "approvers": [],
        "target": "dm"
      }
    }
  }
}
```

### Config Adapters

```typescript
config: {
  listAccountIds: (cfg) =>
    Object.keys(cfg.channels?.discord?.accounts ?? {}),

  resolveAccount: (cfg, accountId) =>
    cfg.channels?.discord?.accounts?.[accountId ?? "default"] ?? { accountId },

  inspectAccount: (cfg, accountId) => {
    // Return read-only descriptive state
    // Don't materialize credentials
  },
},
```

For Commune, follow the same shape but replace `discord` → `commune`
and `guilds` → `servers`.

---

## SDK Imports

Discord uses dedicated SDK subpath:

```typescript
import {
  DiscordConfigSchema,
  resolveDiscordAccount,
  listDiscordAccountIds,
  // ... many helpers
} from "openclaw/plugin-sdk/discord";
```

For Commune (a new channel), there is no `openclaw/plugin-sdk/commune`.
Use `openclaw/plugin-sdk/core` for shared types and implement
Commune-specific helpers locally in the plugin.

---

## Outbound Adapter

Discord outbound supports:

- Plain text messages
- Embeds (rich cards)
- Components v2 (buttons, selects, containers)
- Forms/modals (trigger button → modal form → submission routed as message)
- Media/file attachments
- Reply threading

Key pattern: outbound functions receive `{ text, target, account, options }`
and return `{ ok: boolean, messageId?: string, error?: string }`.

The agent guidance notes in Discord include:

- "Discord components: set `components` when sending messages to include buttons, selects, or v2 containers"
- "Forms: add `components.modal` (title, fields). OpenClaw adds a trigger button and routes submissions as new messages"

For Commune, add parallel patterns plus GenUI streaming and artifact upload.

---

## Inbound Events

Discord normalizes inbound events to OpenClaw's common message format:

- Message content
- Sender identity (userId, displayName)
- Channel/thread context
- Attachments/media
- Reactions
- Message references (replies)

The inbound handler:

1. Receives raw Discord.js event
2. Checks allowlists/policies (DM policy, guild policy, user allowlist)
3. Normalizes to OpenClaw internal message format
4. Routes to the appropriate agent session

For Commune, implement the same normalization pipeline against Commune's
WS event format.

---

## Threading

Discord threading supports:

- Text channel threads (reply-based)
- Forum channel posts (auto-thread)
- Media channel posts

Thread creation via both:

- `message tool` with thread target
- `openclaw message thread create` CLI

Key: Forum parents don't accept components. Components go to threads.

For Commune, implement basic thread creation matching the `threading` adapter
interface.

---

## Streaming

Discord uses **message edit** streaming — the bot sends an initial message
then edits it repeatedly with growing content. This simulates streaming.

Commune has native SSE streaming, which is much cleaner. The Commune plugin's
`streaming` adapter should use SSE directly rather than the edit-based hack
Discord uses.

---

## Actions

Discord actions include:

- Messaging (send, reply, edit, delete, pin/unpin)
- Channel admin (create/rename/delete channels, manage permissions)
- Moderation (kick, ban, timeout, mute)
- Presence (update bot status)
- Metadata (get server info, channel info, member info)

Action gates live under `channels.discord.actions.*`.

For Commune, implement a subset:

- Messaging actions (send, reply, edit, delete)
- Reactions
- Channel info/member listing
- Server-level effects (Commune-specific)

---

## Directory

Discord directory provides:

- `listPeers` — list users from config allowlists
- `listGroups` — list guilds/channels from config
- `listPeersLive` — fetch from Discord API
- `listGroupsLive` — fetch from Discord API

Config-based listing is preferred for non-runtime paths (CLI, status).
Live listing hits the API and requires an active connection.

---

## Session Keys

Discord session key format:

- DM: `agent:<agentId>:main:main` (collapses to main session)
- Guild channel: `agent:<agentId>:discord:channel:<channelId>`
- Thread: `agent:<agentId>:discord:channel:<threadId>`

Display names: `discord:<guildSlug>#<channelSlug>`

---

## Gateway Lifecycle

Discord gateway adapter:

1. `start()` — connect Discord.js client to Discord API, set up event listeners
2. `stop()` — disconnect, clean up listeners

Connection health is monitored. Status pushes happen on connect/disconnect.
Transient errors are retried. Fatal errors (like missing intents: error 4014)
are reported.

For Commune, implement the same pattern with the Commune WS endpoint.

---

## DM & Group Policies

### DM Policies

- `pairing` (default) — unknown senders get a pairing code, approve via CLI
- `allowlist` — only listed user IDs
- `open` — anyone (requires `dm.allowFrom: ["*"]`)
- `disabled` — no DM handling

### Group (Server) Policies

- `allowlist` (default) — only configured servers/channels
- `open` — respond in any server the bot is in

Per-server settings:

- `requireMention` — only respond when @mentioned
- `users` — allowlisted user IDs
- `channels` — per-channel overrides

Copy these patterns for Commune. Replace `guilds` terminology with `servers`.

---

## Components & Forms

Discord v2 components (buttons, selects, containers) and modals are Discord-specific.

For Commune, the equivalent is **GenUI streaming** — structured UI content
delivered via SSE. This is more powerful than Discord components since it
supports arbitrary HTML/component trees, not just pre-defined widget types.

Additionally, Commune's **artifact system** serves the role that Discord embeds
serve for rich content display, but with persistence and a dedicated viewer.
