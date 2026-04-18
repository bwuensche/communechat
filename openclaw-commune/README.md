# OpenClaw Commune Channel Plugin

Connect [OpenClaw](https://github.com/openclaw/openclaw) agents to [Commune](https://github.com/anthropics/commune) — a self-hosted, Discord-like real-time community platform.

## Features

- **Channels, DMs, and Threads** — full messaging support including thread create, list, and reply
- **Reactions** — add and remove emoji reactions on messages
- **File Attachments** — upload and send media files
- **Rich Artifacts** — create HTML/Markdown/JSON artifacts rendered in Commune's artifact viewer, and **edit existing artifacts** (F063, opt-in) via `commune_update_artifact` with optimistic-concurrency guards
- **Visual Effects** — trigger fireworks, confetti, hearts, and more across a server
- **Send with Effect** — send a message and trigger a visual effect simultaneously via `sendWithEffect` action
- **Soundboard** — play or upload sounds to a server's soundboard
- **Streaming GenUI** — stream structured UI content via SSE/NDJSON with block streaming coalescing
- **Interactive Maps** — display OpenStreetMap maps with markers, routes, and clickable popups via GenUI `map` blocks
- **Component Interactions** — receive button clicks, select changes, text input, checkbox toggles, map marker clicks, and modal submissions from GenUI elements
- **Message Editing** — edit and delete messages after sending
- **Security Policies** — server allowlists, channel-level rules, DM policies (pairing, allowlist, open)
- **Forward Auth** — optional SSO integration for deployments behind Authentik or similar reverse proxy forward-auth

## Quick Start

### 1. Install

```bash
# Local development
cp -r openclaw-commune ~/.openclaw/extensions/commune
cd ~/.openclaw/extensions/commune
npm install

# Or via npm (when published)
openclaw plugins install @commune/openclaw-plugin
```

### 2. Configure

Add to `~/.openclaw/openclaw.json`:

```json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "enabled": true,
          "token": "YOUR_COMMUNE_BOT_TOKEN",
          "baseUrl": "https://commune.example.com"
        }
      },
      "serverPolicy": "allowlist",
      "servers": {
        "YOUR_SERVER_ID": {
          "requireMention": false,
          "users": [],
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
          "enableVoice": false,
          "enableArtifactEditing": false
        }
      }
    }
  }
}
```

Environment variable fallbacks are supported:

- `COMMUNE_BOT_TOKEN` — bot token (default account only)
- `COMMUNE_BASE_URL` — server URL

### 3. Restart

```bash
openclaw gateway restart
openclaw channels status
```

## Agent Tools

The plugin registers three core agent tools (plus `commune_update_artifact` when F063 editing is enabled) and twelve message actions:

**Agent Tools:**

| Tool                      | Description                                                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commune_upload_artifact` | Create an HTML/Markdown/JSON/text/image artifact scoped to a channel, category (**F065**), or server-wide                                                                                             |
| `commune_update_artifact` | **F063 (opt-in)** — edit an existing artifact with optimistic-concurrency and soft-lock awareness. Requires `enableArtifactEditing: true` AND the bot's role to hold the `EDIT_ARTIFACTS` permission. |
| `commune_trigger_effect`  | Trigger visual effects (fireworks, confetti, etc.) on a server                                                                                                                                        |
| `commune_play_sound`      | Play or upload a sound to a server's soundboard                                                                                                                                                       |

### Editing artifacts (F063, opt-in)

Setting `enableArtifactEditing: true` registers `commune_update_artifact`, which bot agents can call to modify an existing artifact's title, summary, content, metadata, or pinned state. The tool sends a stable `saveNonce` (auto-generated) and forwards an optional `baseVersion` timestamp for optimistic concurrency.

Example tool call:

```json
{
  "artifactId": "a1b2c3d4-...",
  "changes": { "content": "# Updated roadmap\n\n..." },
  "baseVersion": "2026-04-15T12:00:00.000Z"
}
```

Success returns `{ ok: true, versionNumber, updatedAt, url, hint }`. On conflict, the tool returns structured errors:

| `code`              | When                                                       | Recovery                                               |
| ------------------- | ---------------------------------------------------------- | ------------------------------------------------------ |
| `VERSION_CONFLICT`  | Another editor saved since the caller's last read          | Re-read the artifact, retry with fresh `baseVersion`   |
| `LOCK_HELD`         | A human editor is actively holding the soft lock           | Back off; try again later or pick a different artifact |
| `LOCK_EXPIRING`     | The current lock has < 30 s TTL remaining                  | Retry in a few seconds after the lock clears           |
| `CONTENT_TOO_LARGE` | Payload exceeds 5 MB                                       | Split the content or skip                              |
| `FORBIDDEN`         | The bot's role lacks `EDIT_ARTIFACTS` on the target server | Operator must grant the permission                     |

**Operator prerequisites**: enable the flag AND grant `EDIT_ARTIFACTS` to the bot's role in the target Commune server. The plugin logs a warning at startup as a reminder.

**Message Actions:**

| Action           | Description                                |
| ---------------- | ------------------------------------------ |
| `send`           | Send a text message                        |
| `reply`          | Reply to a message or thread               |
| `edit`           | Edit an existing message                   |
| `delete`         | Delete a message                           |
| `react`          | Add an emoji reaction                      |
| `unreact`        | Remove an emoji reaction                   |
| `pin`            | Pin a message                              |
| `unpin`          | Unpin a message                            |
| `sendWithEffect` | Send a message and trigger a visual effect |
| `thread-create`  | Create a new thread on a message           |
| `thread-list`    | List threads in a channel                  |
| `thread-reply`   | Reply to an existing thread                |

## Development

```bash
npm install          # Install dependencies
npm run typecheck    # Type-check without emitting
npm test             # Run tests
npm run test:watch   # Watch mode
```

## Compatibility

- OpenClaw v2026.4.11+ (plugin SDK adapter-based interface with centralized approval lifecycle)
- TypeScript 5.4+
- Node.js 18+ / Bun

## Documentation

See [`docs/`](docs/) for detailed documentation:

- [Architecture](docs/architecture.md) — module structure, data flow, adapter pattern
- [Configuration](docs/configuration.md) — all config options, policies, env vars
- [Agent Tools](docs/agent-tools.md) — tool schemas, parameters, examples
- [Security](docs/security.md) — SSRF protection, token handling, policies

**For plugin operators**: read [`WHATS_NEW.md`](WHATS_NEW.md) (operator-facing changelog) and [`docs/operator-f061-changes.md`](docs/operator-f061-changes.md) (deep-dive on the F061 + F062 feature wave). The `WHATS_NEW.md` ships with the installed package, so you can find it at `node_modules/@commune/openclaw-plugin/WHATS_NEW.md` after `openclaw plugins install @commune/openclaw-plugin`.

## License

MIT
