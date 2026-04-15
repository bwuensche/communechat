# Configuration

The Commune plugin uses two configuration sections in `~/.openclaw/openclaw.json`:

1. **`channels.commune`** — channel-level config (accounts, server policies, DM policies)
2. **`plugins.entries.commune.config`** — plugin-level config (feature flags)

## Channel Config (`channels.commune`)

### Accounts

```json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "enabled": true,
          "token": "cmc_your_bot_token_here",
          "baseUrl": "https://commune.example.com"
        },
        "staging": {
          "enabled": true,
          "token": "cmc_staging_token",
          "baseUrl": "https://staging.commune.example.com"
        }
      }
    }
  }
}
```

| Field     | Type    | Required | Description                                      |
| --------- | ------- | -------- | ------------------------------------------------ |
| `token`   | string  | Yes      | Commune bot token (format: `cmc_...`)            |
| `baseUrl` | string  | Yes      | Commune server URL (must be https in production) |
| `enabled` | boolean | No       | Whether this account is active (default: `true`) |
| `name`    | string  | No       | Display name for this account                    |

### Environment Variable Fallbacks

For the `default` account only:

| Env Var             | Fallback For                                |
| ------------------- | ------------------------------------------- |
| `COMMUNE_BOT_TOKEN` | `channels.commune.accounts.default.token`   |
| `COMMUNE_BASE_URL`  | `channels.commune.accounts.default.baseUrl` |

### Server Policy

Controls which Commune servers the bot responds in.

```json
{
  "channels": {
    "commune": {
      "serverPolicy": "allowlist",
      "servers": {
        "SERVER_ID_1": {
          "requireMention": true,
          "users": ["USER_ID_1", "USER_ID_2"],
          "channels": {
            "CHANNEL_ID_A": { "allow": true },
            "CHANNEL_ID_B": { "allow": false, "systemPrompt": "Custom prompt" }
          }
        }
      }
    }
  }
}
```

| Field                         | Type     | Options                           | Description                               |
| ----------------------------- | -------- | --------------------------------- | ----------------------------------------- |
| `serverPolicy`                | string   | `"allowlist"` (default), `"open"` | Global server policy                      |
| `servers.<id>.requireMention` | boolean  |                                   | Require `@mention` for the bot to respond |
| `servers.<id>.users`          | string[] |                                   | Allowlisted user IDs (empty = all users)  |
| `servers.<id>.channels`       | object   |                                   | Per-channel allow/deny rules              |

**Allowlist behavior:**

- Only configured servers are allowed
- Within a server, if any channel rules exist, only explicitly allowed channels work
- Missing `channelId` in events (e.g., `message:deleted`) is denied if channel rules exist

**Open behavior:**

- All servers and channels are allowed

### DM Policy

Controls who can send direct messages to the bot.

```json
{
  "channels": {
    "commune": {
      "dm": {
        "policy": "pairing",
        "allowFrom": ["USER_ID_1"]
      }
    }
  }
}
```

| Policy        | Behavior                                               |
| ------------- | ------------------------------------------------------ |
| `"disabled"`  | No DMs accepted (default)                              |
| `"pairing"`   | Accept from users in any configured server's user list |
| `"allowlist"` | Accept only from `allowFrom` user IDs                  |
| `"open"`      | Accept from anyone                                     |

### Forward Auth (Optional)

When Commune is deployed behind a reverse proxy with SSO forward-auth (e.g., Authentik via Traefik), API clients must authenticate with the SSO layer before requests reach the Commune gateway. The `forwardAuth` config enables the plugin to obtain SSO credentials automatically.

Currently supported providers: **Authentik** (via OAuth2 client credentials flow).

```json
{
  "channels": {
    "commune": {
      "forwardAuth": {
        "provider": "authentik",
        "enabled": true,
        "tokenUrl": "https://auth.example.com/application/o/token/",
        "clientId": "commune-bot",
        "clientSecret": "your-client-secret",
        "scopes": ["openid"]
      }
    }
  }
}
```

| Field          | Type     | Required | Description                                                        |
| -------------- | -------- | -------- | ------------------------------------------------------------------ |
| `provider`     | string   | Yes      | SSO provider type (`"authentik"`)                                  |
| `enabled`      | boolean  | No       | Whether forward-auth is active (default: `true` when block exists) |
| `tokenUrl`     | string   | Yes      | OAuth2 token endpoint URL                                          |
| `clientId`     | string   | Yes      | OAuth2 client ID from your SSO application                         |
| `clientSecret` | string   | Yes      | OAuth2 client secret                                               |
| `scopes`       | string[] | No       | OAuth2 scopes to request (default: `["openid"]`)                   |

#### Environment Variable Fallbacks

| Env Var                              | Fallback For   |
| ------------------------------------ | -------------- |
| `COMMUNE_FORWARD_AUTH_TOKEN_URL`     | `tokenUrl`     |
| `COMMUNE_FORWARD_AUTH_CLIENT_ID`     | `clientId`     |
| `COMMUNE_FORWARD_AUTH_CLIENT_SECRET` | `clientSecret` |

#### How It Works

1. The plugin obtains a JWT from the SSO provider using OAuth2 client credentials
2. The JWT is injected as an `X-Authentik-Authorization` header alongside the Commune `Authorization: Bearer cmc_...` token
3. Tokens are cached and refreshed automatically (60 seconds before expiry)
4. Both HTTP requests and WebSocket connections include the forward-auth headers

#### Authentik Setup

To create a service account in Authentik:

1. Create an **Application** in Authentik for the bot
2. Create an **OAuth2/OpenID Provider** with "Client Credentials" grant type
3. Note the **Client ID** and **Client Secret**
4. The token URL is typically `https://your-auth-domain/application/o/token/`
5. Configure the Authentik outpost to allow the application

#### Extensibility

The forward-auth system is designed to support additional providers. New providers implement the `ForwardAuthProvider` interface in `src/forward-auth/types.ts`. To add a new provider:

1. Create `src/forward-auth/<provider-name>.ts` implementing `ForwardAuthProvider`
2. Add the config type to `ForwardAuthConfig` union in `types.ts`
3. Register in the factory switch in `src/forward-auth/index.ts`

### Outbound Rate Limit (F061)

The plugin throttles outbound sends per account with a token bucket to protect the Commune gateway from runaway agent loops. Defaults are sensible for a typical bot — tune only if you know you need to.

```json
{
  "channels": {
    "commune": {
      "rateLimit": {
        "outbound": {
          "sustainedPerSecond": 10,
          "burst": 20,
          "maxQueue": 100
        }
      }
    }
  }
}
```

| Field                | Type   | Default | Description                                                                                                          |
| -------------------- | ------ | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `sustainedPerSecond` | number | `10`    | Messages per second the bucket refills at once burst capacity is exhausted. Must be a positive integer.              |
| `burst`              | number | `20`    | Maximum number of sends that can fire back-to-back before the sustained rate takes over. Must be a positive integer. |
| `maxQueue`           | number | `100`   | Maximum number of pending sends before new enqueues reject synchronously with `OutboundQueueOverflowError`.          |

**Overflow behavior**: When the queue is full (>100 pending), `sendText`/`sendMedia` reject immediately with a typed `OutboundQueueOverflowError`. Agents should surface this error rather than silently dropping sends — the typical root cause is an agent loop, not legitimate traffic.

**Idempotency**: every outbound send carries a nonce (either caller-supplied or auto-generated via `crypto.randomUUID()`). This is the idempotency contract for any future retry logic — callers that implement retries must reuse the same nonce. Current outbound sends do NOT auto-retry on HTTP failure.

**Per-account isolation**: each account key gets its own bucket. Saturation on `default` does not affect `staging`.

**When to tune**:

- **Lower** the burst/sustained rate if your Commune gateway has aggressive ingress rate limits
- **Raise** the burst if a legitimate workflow needs to post > 20 messages back-to-back (e.g. slash-command help pages, bulk approval cards)
- **Raise** `maxQueue` only if legitimate bursts routinely exceed 100 pending — otherwise you're masking an agent bug

### Session Mode

Controls conversation session isolation.

```json
{
  "channels": {
    "commune": {
      "sessionMode": "channel"
    }
  }
}
```

| Mode                  | Behavior                                       |
| --------------------- | ---------------------------------------------- |
| `"channel"` (default) | Each channel gets its own conversation session |
| `"server"`            | All channels in a server share one session     |
| `"global"`            | All Commune messages share one session         |

## Plugin Config (`plugins.entries.commune.config`)

Feature flags for optional capabilities.

```json
{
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

| Field                   | Type    | Default | Description                                                                                            |
| ----------------------- | ------- | ------- | ------------------------------------------------------------------------------------------------------ |
| `baseUrl`               | string  | `""`    | Commune server URL (used for artifact render URLs)                                                     |
| `enableArtifacts`       | boolean | `true`  | Enable artifact upload + list tools (`commune_upload_artifact`, `commune_list_artifacts`)              |
| `enableEffects`         | boolean | `true`  | Enable visual effects tool                                                                             |
| `enableGenui`           | boolean | `true`  | Use SSE streaming mode (vs REST fallback)                                                              |
| `enableVoice`           | boolean | `false` | Enable voice channel support (experimental)                                                            |
| `enableArtifactEditing` | boolean | `false` | **F063 (opt-in)** — register `commune_update_artifact` so bots can edit existing artifacts. See below. |

### Artifact editing (F063, opt-in)

Setting `enableArtifactEditing: true` turns on the F063 artifact editing path. When enabled:

1. The plugin registers a new `commune_update_artifact` agent tool that accepts `artifactId`, `changes`, optional `baseVersion`, and optional `saveNonce`.
2. The plugin logs a **warning** at startup reminding you that the bot's role must also hold the `EDIT_ARTIFACTS` permission on every target server.
3. The new tool uses the gateway's F063-hardened save path: optimistic concurrency via `baseVersion`, soft-lock awareness, and typed 409 responses for `VERSION_CONFLICT` / `LOCK_HELD` / `LOCK_EXPIRING`.

**Operator prerequisites**:

| Step | What                                                              | Where                                                     |
| ---- | ----------------------------------------------------------------- | --------------------------------------------------------- |
| 1    | Set `enableArtifactEditing: true`                                 | `~/.openclaw/openclaw.json` (or equivalent config file)   |
| 2    | Grant the bot's role the `EDIT_ARTIFACTS` permission              | Commune admin UI → Roles → (bot's role) → Artifacts group |
| 3    | Ensure your Commune gateway has the F063 hardening patch deployed | Gateway version check — shipped 2026-04-15                |
| 4    | Restart the OpenClaw host                                         | `openclaw host restart` or equivalent                     |

**Troubleshooting**:

- **Every save returns `FORBIDDEN`** — step 2 was skipped. The bot's role is missing `EDIT_ARTIFACTS`. Fix in the Commune admin UI under Server Settings → Roles.
- **Every save returns `VERSION_CONFLICT` even on first attempt** — likely a gateway-side precision mismatch. Confirm the gateway is running a build with the L035 `date_trunc('milliseconds', NOW())` trigger fix (migration 0029 updated 2026-04-15).
- **Sporadic `LOCK_HELD`** — a human editor is in the Commune web UI editing this artifact. That's working-as-intended; the bot should back off.
- **`UNSUPPORTED_TYPE`** — the target artifact is `html` or `image`; those types are read-only in F063 Phase A.

## Full Example

```json
{
  "channels": {
    "commune": {
      "accounts": {
        "default": {
          "enabled": true,
          "token": "cmc_bot_abc123",
          "baseUrl": "https://commune.example.com"
        }
      },
      "serverPolicy": "allowlist",
      "servers": {
        "srv_main": {
          "requireMention": false,
          "users": [],
          "channels": {
            "ch_general": { "allow": true },
            "ch_admin": { "allow": false }
          }
        }
      },
      "dm": {
        "policy": "allowlist",
        "allowFrom": ["user_alice", "user_bob"]
      },
      "sessionMode": "channel",
      "forwardAuth": {
        "provider": "authentik",
        "enabled": false,
        "tokenUrl": "https://auth.example.com/application/o/token/",
        "clientId": "commune-bot",
        "clientSecret": "your-client-secret"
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

## Runtime Config Validation

The plugin includes a `configSchema` with `safeParse` runtime validation. When OpenClaw loads the plugin, it validates `channels.commune` against the schema and reports structured errors.

Validated fields:

| Field          | Type                            | Validation                                                       |
| -------------- | ------------------------------- | ---------------------------------------------------------------- |
| `accounts`     | `Record<string, AccountConfig>` | Each entry must have `token` (string) and `baseUrl` (string)     |
| `serverPolicy` | `string`                        | Must be `"allowlist"` or `"open"`                                |
| `servers`      | `Record<string, ServerConfig>`  | `requireMention` (boolean), `users` (string[]), `channels` (map) |
| `dm.policy`    | `string`                        | Must be `"pairing"`, `"allowlist"`, `"open"`, or `"disabled"`    |
| `dm.allowFrom` | `string[]`                      | Optional                                                         |
| `sessionMode`  | `string`                        | Must be `"channel"`, `"server"`, or `"global"` (if provided)     |

Invalid config produces `{ success: false, issues: [{ path, message }] }` with precise paths (e.g., `["dm", "policy"]`).

## ACPX Plugin Tools MCP Bridge

When using ACP bindings with the ACPX runtime, enable `pluginToolsMcpBridge` in the ACPX config to expose the Commune plugin's registered tools (artifacts, effects, audio) to ACP agents via MCP:

```json
{
  "plugins": {
    "acpx": {
      "pluginToolsMcpBridge": true
    }
  }
}
```

This injects an `openclaw-plugin-tools` MCP server into ACP sessions, making `commune_upload_artifact`, `commune_trigger_effect`, `commune_play_sound`, and `commune_list_artifacts` callable by external harnesses (Claude Code, Codex, etc.).

The MCP server name `openclaw-plugin-tools` is reserved when this feature is enabled — do not configure a manual MCP server with that name.
