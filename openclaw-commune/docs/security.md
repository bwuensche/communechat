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
- `tools/commune-audio.ts` — validates `audioUrl` before fetching remote audio files, then uses `safeFetch` (see below) to follow redirects

### Scheme Allowlist

Only `http:` and `https:` URL schemes are permitted. All other schemes (e.g., `file:`, `ftp:`, `data:`) are rejected.

### Redirect-safe fetching (F061)

`validateUrl()` only checks the URL you pass to it. Without redirect awareness, a public short-link URL that validates cleanly can redirect to `http://127.0.0.1/` and leak internal services. F061 closes this with `safeFetch()` in `runtime.ts`:

1. All caller-supplied URL fetches use `safeFetch`, NOT raw `fetch`
2. `safeFetch` forces `redirect: "manual"` on the initial request
3. On a `3xx` response with a `Location` header, `safeFetch` resolves the target URL against the current one and re-runs `validateUrl` before following
4. The chain is capped at **3 hops** — the 4th redirect throws `TooManyRedirectsError`
5. Any hop resolving to a blocked range throws `BlockedRedirectError` with the blocked URL redacted from the message

Applied at:

- `channel.ts:sendMedia` — agents supplying media URLs can no longer tunnel to internal IPs via a public shortlink
- `tools/commune-audio.ts` — `commune_play_sound` uploading from a URL goes through `safeFetch`

Any future call sites that fetch agent-supplied URLs **must** use `safeFetch` — do not add raw `fetch()` calls for untrusted URLs.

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

## Outbound Rate Limiting (F061)

Every outbound send is queued through a **per-account token bucket** before it reaches the Commune HTTP API. This protects the upstream gateway from a runaway agent loop that could otherwise DoS the very server it posts to.

| Default           | Value | Tunable                                                  |
| ----------------- | ----- | -------------------------------------------------------- |
| Sustained rate    | 10/s  | `channels.commune.rateLimit.outbound.sustainedPerSecond` |
| Burst capacity    | 20    | `channels.commune.rateLimit.outbound.burst`              |
| Max pending queue | 100   | `channels.commune.rateLimit.outbound.maxQueue`           |

**Threat handled**: a buggy or adversarial agent emitting thousands of `sendText` calls in a tight loop can no longer saturate the Commune gateway's ingress. The 101st pending send rejects synchronously with `OutboundQueueOverflowError` instead of silently queueing forever — giving the agent a real error to surface and log rather than a silent infinite buffer.

**Idempotency nonce contract**: every outbound message carries a nonce (caller-supplied or auto-generated `crypto.randomUUID()`). This is a **safety contract** — if retry logic is ever added to this path, retries MUST reuse the same nonce so the Commune gateway can de-duplicate. Currently the plugin does NOT auto-retry on HTTP failure, so double-posts are impossible today; the nonce exists to make future retries safe.

**Not protected**: this rate limit is plugin-side only. It does not replace Commune gateway-side rate limiting — a compromised credential used outside the plugin has no such throttle. Configure Commune-side rate limits for defense in depth.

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
