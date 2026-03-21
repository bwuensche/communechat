# OpenClaw Commune Channel Plugin

Connect [OpenClaw](https://github.com/openclaw/openclaw) agents to [Commune](https://github.com/anthropics/commune) — a self-hosted, Discord-like real-time community platform.

## Features

- **Channels, DMs, and Threads** — full messaging support across all Commune conversation types
- **Reactions** — add and remove emoji reactions on messages
- **File Attachments** — upload and send media files
- **Rich Artifacts** — create HTML/Markdown/JSON artifacts rendered in Commune's artifact viewer
- **Visual Effects** — trigger fireworks, confetti, hearts, and more across a server
- **Soundboard** — play or upload sounds to a server's soundboard
- **Streaming GenUI** — stream structured UI content via SSE/NDJSON
- **Component Interactions** — receive button clicks, select changes, text input, checkbox toggles, and modal submissions from GenUI elements
- **Security Policies** — server allowlists, channel-level rules, DM policies (pairing, allowlist, open)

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
          "enableVoice": false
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

The plugin registers three agent tools:

| Tool                      | Description                                                    |
| ------------------------- | -------------------------------------------------------------- |
| `commune_upload_artifact` | Create an HTML/Markdown/JSON artifact in a channel             |
| `commune_trigger_effect`  | Trigger visual effects (fireworks, confetti, etc.) on a server |
| `commune_play_sound`      | Play or upload a sound to a server's soundboard                |

## Development

```bash
npm install          # Install dependencies
npm run typecheck    # Type-check without emitting
npm test             # Run tests
npm run test:watch   # Watch mode
```

## Compatibility

- OpenClaw v2026.3.13+ (plugin SDK adapter-based interface)
- TypeScript 5.4+
- Node.js 18+ / Bun

## Documentation

See [`docs/`](docs/) for detailed documentation:

- [Architecture](docs/architecture.md) — module structure, data flow, adapter pattern
- [Configuration](docs/configuration.md) — all config options, policies, env vars
- [Agent Tools](docs/agent-tools.md) — tool schemas, parameters, examples
- [Security](docs/security.md) — SSRF protection, token handling, policies

## License

MIT
