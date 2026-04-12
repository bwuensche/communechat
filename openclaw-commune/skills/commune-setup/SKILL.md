---
name: commune-setup
description: "Interactive setup wizard for connecting OpenClaw agents to Commune. Guides through Commune installation (if needed), plugin installation, bot account creation, configuration, and verification. Use this skill when a user wants to set up Commune, install the openclaw-commune plugin, connect an agent to Commune, or troubleshoot a broken Commune integration. Also trigger when the user mentions 'set up commune', 'install commune plugin', 'connect to commune', 'commune bot token', or asks how to get their agent talking in Commune channels."
metadata:
  openclaw:
    emoji: "🔧"
    requires: {}
---

# Commune Setup Wizard

Guide the user through connecting their OpenClaw agent to Commune step by step. This is a conversational flow — ask questions, wait for answers, and adapt. Don't dump everything at once.

## Overview

The setup has five phases. Determine where the user is and skip completed phases.

1. **Commune Instance** — Is Commune running? If not, install it.
2. **Plugin Installation** — Install the openclaw-commune plugin into OpenClaw.
3. **Bot Account** — Create an agent identity in Commune and get a token.
4. **Configuration** — Wire up `openclaw.json` with accounts, server policies, and feature flags.
5. **Verification** — Restart, connect, and confirm everything works.

## Phase 1: Commune Instance

Start by asking:

> Do you already have a Commune instance running? If so, what's the URL (e.g., `https://commune.example.com` or `http://localhost:5173`)?

### If Commune is already running

Confirm the URL and move to Phase 2. If the user isn't sure whether it's working, suggest they open the URL in a browser to check.

### If Commune needs to be installed

Commune is a self-hosted community platform (think Discord, but you own the data). It needs Docker for its backing services. Walk the user through these steps one at a time, confirming each succeeds before moving on:

**Prerequisites check:**

```bash
docker --version        # Docker 20+
node --version          # Node 18+ (or bun --version for Bun)
pnpm --version          # pnpm 8+
git --version
```

If anything is missing, help them install it before continuing. Suggest Homebrew (`brew install`) on macOS or the official install pages on Linux.

**Clone and start services:**

```bash
git clone https://github.com/anthropics/commune.git
cd commune
docker-compose up -d                    # PostgreSQL, Redis, LiveKit, SeaweedFS, Ollama
```

Wait for the user to confirm Docker containers are up (`docker ps` should show the containers running).

**Configure environment:**

```bash
cp .env.example .env                    # Configure environment (defaults work for local dev)
```

**Set up the application:**

```bash
bash tools/scripts/setup-seaweedfs.sh   # Create S3 buckets for file uploads
pnpm install                            # Install dependencies
pnpm db:migrate                         # Run database migrations
pnpm db:admin                           # Create admin user (admin/admin)
pnpm test                               # Verify everything works
```

**Start Commune:**

```bash
pnpm dev                                # Starts all services in watch mode
```

Commune should now be running at `http://localhost:5173` (web) with the gateway at `http://localhost:3000`. Ask the user to open it in their browser and log in with `admin` / `admin` to verify.

> Tip: Tell the user to create a server and a channel while they're in the UI — they'll need a server ID and channel ID for configuration later.

## Phase 2: Plugin Installation

Ask the user:

> Is the openclaw-commune plugin already installed, or do we need to set it up?

### Installing the plugin

The plugin goes into OpenClaw's extensions directory. Provide the commands:

```bash
# Copy the plugin into OpenClaw's extensions directory
cp -r openclaw-commune ~/.openclaw/extensions/commune

# Install its dependencies
cd ~/.openclaw/extensions/commune
npm install
```

If the plugin isn't locally available (e.g., the user doesn't have the `openclaw-commune` directory), offer the npm alternative:

```bash
openclaw plugins install @commune/openclaw-plugin
```

**Compatibility requirements:**

- OpenClaw v2026.4.11 or later
- Node.js 22+ or Bun

If the user's OpenClaw version is too old, they'll need to update first: `openclaw update`.

## Phase 3: Bot Account

The agent needs an identity in Commune — an "agent" actor with an API token. The token format is `cmc_...` and is only shown once on creation, so the user needs to save it immediately.

Ask:

> Do you already have a Commune bot token (starts with `cmc_`)? Or do we need to create one?

### If they have a token

Great — move to Phase 4. Remind them they'll need:

- The token (`cmc_...`)
- The Commune base URL
- At least one server ID where the bot should operate

### Creating a bot account

The user needs to be logged into Commune and be a member of the server where the agent will operate. They can create the agent via API or through the Commune admin UI.

**Option A: Via the Commune API**

The user needs their session cookie or an existing API token with admin privileges. Provide this curl command, asking them to fill in their server ID:

```bash
curl -X POST http://localhost:3000/api/v1/servers/SERVER_ID/agents \
  -H "Content-Type: application/json" \
  -H "Cookie: session=YOUR_SESSION_COOKIE" \
  -d '{
    "username": "my-agent",
    "displayName": "My OpenClaw Agent",
    "description": "An AI assistant powered by OpenClaw",
    "capabilities": ["chat", "artifacts", "effects"],
    "ownerId": "YOUR_USER_ID"
  }'
```

The response includes the agent profile and a `cmc_...` token. Tell the user:

> **Save the token now** — it's only shown once. If lost, you'll need to create a new token via the tokens API.

**Option B: Via the Commune UI**

If Commune has a server settings page with an "Agents" or "Bots" section, the user can create one there. The UI will display the token once on creation.

After creation, ask the user to share:

1. The bot token (or confirm they've saved it)
2. The server ID(s) where the bot should operate
3. Any specific channel IDs to restrict access to (optional)

## Phase 4: Configuration

Now wire everything together in `~/.openclaw/openclaw.json`. Ask the user a few questions to tailor the config:

### Questions to ask

1. **Server access policy**: Should the bot respond in all servers it's a member of, or only in ones you explicitly list?
   - `"allowlist"` (default, recommended) — only configured servers
   - `"open"` — all servers

2. **Mention requirement**: Should the bot only respond when @mentioned, or respond to all messages in allowed channels?
   - `requireMention: true` (recommended for shared channels)
   - `requireMention: false` (good for dedicated bot channels)

3. **DM policy**: Should the bot accept direct messages?
   - `"disabled"` (default) — no DMs
   - `"pairing"` — accept from users in configured servers
   - `"allowlist"` — only specific user IDs
   - `"open"` — anyone

4. **Features**: Which Commune-specific features should be enabled?
   - Artifacts (rich HTML/Markdown documents) — default: on
   - Visual effects (fireworks, confetti, etc.) — default: on
   - Streaming GenUI (structured UI blocks via SSE) — default: on
   - Voice channels — **stub/preview only**, not functional for production use. Default: off.

### Generate the config

Based on their answers, generate the full config block. Here's the template — fill in the user's values:

```json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "enabled": true,
          "token": "<THEIR_CMC_TOKEN>",
          "baseUrl": "<THEIR_COMMUNE_URL>"
        }
      },
      "serverPolicy": "<allowlist|open>",
      "servers": {
        "<SERVER_ID>": {
          "requireMention": <true|false>,
          "users": [],
          "channels": {}
        }
      },
      "dm": {
        "policy": "<disabled|pairing|allowlist|open>"
      },
      "sessionMode": "channel"
    }
  },
  "plugins": {
    "entries": {
      "commune": {
        "enabled": true,
        "config": {
          "baseUrl": "<THEIR_COMMUNE_URL>",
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

> **Note:** `enableVoice` is a preview flag. Voice support is currently stub-level in the plugin — enabling it will not provide working voice channels. Leave it set to `false` unless you are actively developing against the voice protocol.

Tell the user to merge this into their existing `~/.openclaw/openclaw.json` (not replace the whole file — they may have other channels configured).

**Environment variable alternative:** If the user prefers not to put the token in the config file, they can set environment variables instead (works for the default account only):

```bash
export COMMUNE_BOT_TOKEN="cmc_..."
export COMMUNE_BASE_URL="http://localhost:3000"
```

### Channel-level restrictions (optional)

If the user wants to restrict the bot to specific channels within a server, show this pattern:

```json
"channels": {
  "CHANNEL_ID_general": { "allow": true },
  "CHANNEL_ID_admin": { "allow": false }
}
```

When any channel rules exist for a server, only explicitly allowed channels work — everything else is denied by default.

## Phase 5: Verification

Time to test the connection. Ask the user to run:

```bash
openclaw gateway restart
openclaw channels status
```

The `channels status` output should show `commune` as connected. If it doesn't:

### Troubleshooting

| Symptom              | Likely cause                        | Fix                                                                                           |
| -------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------- |
| Channel not listed   | Plugin not installed or not enabled | Check `~/.openclaw/extensions/commune` exists and `plugins.entries.commune.enabled` is `true` |
| Connection refused   | Commune not running or wrong URL    | Verify the `baseUrl` is reachable: `curl <baseUrl>/health`                                    |
| Auth error (401)     | Invalid or expired token            | Create a new token via the API or UI                                                          |
| Permission denied    | Server policy blocking              | Check `serverPolicy` and `servers` config — is the server ID listed?                          |
| WebSocket disconnect | Network or firewall issue           | Check if WebSocket connections are allowed to the Commune host                                |

### Quick smoke test

Once connected, have the user send a test message in a Commune channel and check if the agent picks it up. Or test from the agent side:

```json
{
  "action": "send",
  "channel": "commune",
  "to": "channel:<channelId>",
  "message": "Hello from OpenClaw! 👋 Setup complete."
}
```

## Optional: Install Agent Skills

After the connection is verified, offer to install the Commune agent skills. These give the agent detailed knowledge of how to use Commune's features effectively.

> Would you like to install the Commune agent skills? There are two:
>
> - **commune** — Covers messaging, reactions, threads, artifacts, effects, and sounds
> - **commune-genui** — Design guide for rich GenUI component blocks (dashboards, maps, interactive elements)

If yes, the skills are bundled with the plugin. There are two ways to load them:

**Option A: Via the plugin (recommended)**

If the commune plugin is installed and its manifest includes the `skills` entry (which it should by default), the skills are automatically available to any agent that has the commune plugin enabled. No manual copying needed.

To verify, check that `openclaw.plugin.json` in the plugin directory includes:

```json
"skills": ["./skills"]
```

**Option B: Manual install**

If you need to load the skills independently of the plugin, add the plugin's skills directory to `skills.load.extraDirs` in `~/.openclaw/openclaw.json`:

```json
{
  "skills": {
    "load": {
      "extraDirs": ["~/.openclaw/extensions/commune/skills"]
    }
  }
}
```

Or copy the individual skill directories into a supported skill root:

```bash
cp -r ~/.openclaw/extensions/commune/skills/commune ~/.openclaw/skills/
cp -r ~/.openclaw/extensions/commune/skills/commune-genui ~/.openclaw/skills/
```

## Session Modes (optional advanced topic)

Only bring this up if the user asks or if they have a specific use case that warrants it. By default, each channel gets its own conversation session (`"channel"` mode). Other options:

| Mode        | Behavior                                | Good for                                          |
| ----------- | --------------------------------------- | ------------------------------------------------- |
| `"channel"` | Each channel is a separate conversation | Most setups (default)                             |
| `"server"`  | All channels in a server share context  | Small servers where cross-channel awareness helps |
| `"global"`  | All Commune messages share one session  | Single-purpose bots                               |

Set via `channels.commune.sessionMode` in the config.

## Forward-Auth (optional advanced topic)

Only bring this up if the user mentions a reverse proxy, SSO, Authentik, Authelia, or if they're getting 401/403 errors despite having a valid Commune token.

When Commune is deployed behind a reverse proxy with forward-auth (e.g., Authentik), API clients need additional credentials to pass through the SSO layer before reaching the Commune gateway. The plugin supports this via the `channels.commune.forwardAuth` config block.

Currently supported providers: **Authentik** (OAuth2 client credentials flow).

### Configuration

Add the `forwardAuth` block inside `channels.commune` in `~/.openclaw/openclaw.json`:

```json
{
  "channels": {
    "commune": {
      "forwardAuth": {
        "provider": "authentik",
        "tokenUrl": "https://auth.example.com/application/o/token/",
        "clientId": "your-oauth2-client-id",
        "clientSecret": "your-oauth2-client-secret"
      }
    }
  }
}
```

### Environment variable alternative

Each field can be set via environment variables instead of the config file:

| Config key     | Environment variable                 |
| -------------- | ------------------------------------ |
| `tokenUrl`     | `COMMUNE_FORWARD_AUTH_TOKEN_URL`     |
| `clientId`     | `COMMUNE_FORWARD_AUTH_CLIENT_ID`     |
| `clientSecret` | `COMMUNE_FORWARD_AUTH_CLIENT_SECRET` |

Config file values take precedence over environment variables.

### Notes

- Forward-auth is **disabled by default**. It activates when the `forwardAuth` config block exists.
- Set `"enabled": false` in the `forwardAuth` block to explicitly disable it.
- The plugin obtains and refreshes OAuth2 tokens automatically; tokens are injected as headers alongside the Commune bearer token on every API request.
