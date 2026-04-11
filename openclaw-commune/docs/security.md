# Security

## SSRF Protection

All outbound HTTP requests are validated against a URL blocklist before execution.

### Blocked Addresses

| Range           | Description       |
| --------------- | ----------------- |
| `127.x.x.x`     | IPv4 loopback     |
| `10.x.x.x`      | RFC-1918 private  |
| `172.16-31.x.x` | RFC-1918 private  |
| `192.168.x.x`   | RFC-1918 private  |
| `169.254.x.x`   | Link-local        |
| `0.x.x.x`       | Unspecified       |
| `localhost`     | Loopback hostname |
| `[::1]`         | IPv6 loopback     |
| `[::ffff:*]`    | IPv6-mapped IPv4  |

### Validated Entry Points

- `runtime.ts:buildUrl()` — validates `baseUrl` from account config before every API call
- `tools/commune-audio.ts` — validates `audioUrl` before fetching remote audio files

### Scheme Allowlist

Only `http:` and `https:` URL schemes are permitted. All other schemes (e.g., `file:`, `ftp:`, `data:`) are rejected.

## Token Handling

### Storage

Bot tokens are stored in the OpenClaw config file (`~/.openclaw/openclaw.json`) under `channels.commune.accounts.<id>.token`. Environment variable `COMMUNE_BOT_TOKEN` is supported as a fallback for the default account.

### Transmission

Tokens are sent as `Authorization: Bearer <token>` headers on all API requests. The header is set by `runtime.ts:http.fetch()` and `runtime.ts:http.upload()`.

### Error Redaction

All HTTP error messages are sanitized before propagation:

- `Bearer <token>` patterns are replaced with `Bearer [REDACTED]`
- Response bodies are truncated to 200 characters maximum
- The `httpError()` helper in `runtime.ts` ensures consistent sanitization across all modules

### Forward-Auth Credentials

When forward-auth is enabled, OAuth2 client credentials (`clientId`, `clientSecret`) are stored in the OpenClaw config under `channels.commune.forwardAuth`. Environment variable fallbacks are supported:

- `COMMUNE_FORWARD_AUTH_CLIENT_ID`
- `COMMUNE_FORWARD_AUTH_CLIENT_SECRET`
- `COMMUNE_FORWARD_AUTH_TOKEN_URL`

Forward-auth tokens are cached in memory and refreshed 60 seconds before expiry. The token request uses a 15-second timeout. The SSO JWT is sent as `X-Authentik-Authorization` (not `Authorization`) to avoid overwriting the Commune bot token. Client secrets are never logged or included in error messages.

## HTTP Timeouts

All HTTP requests use a 30-second `AbortController` timeout (configured as `FETCH_TIMEOUT_MS` in `runtime.ts`). This prevents slow or unresponsive servers from blocking the plugin indefinitely.

## Audio Upload Limits

The `commune_play_sound` tool enforces multiple safety checks when fetching remote audio:

1. **Content-Type validation** — only `audio/*` MIME types accepted
2. **Content-Length pre-check** — rejects responses advertising > 25MB
3. **Streaming byte counter** — reads response body via `ReadableStream.getReader()` with a running byte counter; aborts at 25MB even if `Content-Length` is absent or spoofed

## Message Policies

### Server Policy

| Mode        | Behavior                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `allowlist` | Only configured servers are allowed; within a server, channel-specific rules are enforced strictly |
| `open`      | All servers/channels allowed                                                                       |

When `allowlist` is active and a server has channel-level rules configured:

- Messages in explicitly allowed channels pass
- Messages in explicitly denied channels are blocked
- Messages in unlisted channels are blocked (deny-by-default)
- Messages with missing `channelId` (e.g., `message:deleted`) are blocked

### DM Policy

| Mode        | Behavior                                            |
| ----------- | --------------------------------------------------- |
| `disabled`  | No DMs processed                                    |
| `pairing`   | DMs from users in any configured server's user list |
| `allowlist` | Only from explicitly listed user IDs                |
| `open`      | All DMs accepted                                    |

### Mention Gating

Per-server `requireMention` setting — when enabled, the bot only responds to messages that explicitly `@mention` it. DMs always count as mentioning the agent.

## Registration Mode Gating

The plugin checks `api.registrationMode` during `register()`. Tools, hooks, and services are only registered in `full` mode. The channel adapter is always registered (needed for config resolution in all modes). This prevents unnecessary tool/service activation during setup-only or CLI-metadata runs.

## Config Validation

The plugin provides a `configSchema` with runtime `safeParse` validation. On load, the SDK validates `channels.commune` against the schema and reports structured errors with precise JSON paths.

Validated constraints:

- Account `token` and `baseUrl` must be non-empty strings
- `serverPolicy` must be `"allowlist"` or `"open"`
- `dm.policy` must be one of `"pairing"`, `"allowlist"`, `"open"`, `"disabled"`
- `servers[].users` must be arrays of strings (element types validated)
- `sessionMode` must be `"channel"`, `"server"`, or `"global"` if present

## Approval Card Sanitization

Approval cards render user-controlled strings (command previews, titles, descriptions, agent IDs) as markdown. All interpolated values are sanitized:

- **Backtick escaping** — command previews use `escapeBackticks()` to prevent breaking inline code formatting
- **Markdown escaping** — titles, descriptions, agent IDs, and session keys use `escapeMarkdown()` to neutralize `*`, `_`, `` ` ``, `~`, `[`, `]` characters

This prevents crafted approval requests from injecting markdown links or formatting that could mislead approvers.

## Plugin In-Process Trust

OpenClaw plugins run **in-process** with the Gateway (not sandboxed). The plugin is trusted code. The security measures above protect against:

- Misconfigured `baseUrl` pointing to internal services
- Agent-prompted SSRF via tool parameters (e.g., `audioUrl`)
- Accidental token leakage in logs/error messages
- Resource exhaustion from slow servers or large downloads
