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
          "enableVoice": false
        }
      }
    }
  }
}
```

| Field             | Type    | Default | Description                                        |
| ----------------- | ------- | ------- | -------------------------------------------------- |
| `baseUrl`         | string  | `""`    | Commune server URL (used for artifact render URLs) |
| `enableArtifacts` | boolean | `true`  | Enable artifact upload tool                        |
| `enableEffects`   | boolean | `true`  | Enable visual effects tool                         |
| `enableGenui`     | boolean | `true`  | Use SSE streaming mode (vs REST fallback)          |
| `enableVoice`     | boolean | `false` | Enable voice channel support (experimental)        |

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
      "sessionMode": "channel"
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
