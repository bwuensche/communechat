# OpenClaw + Commune Plugin Setup Handoff

This document is the contract between the Commune application repo and whatever project (infrastructure repo, OpenClaw host deployment, or per-tenant config pipeline) is responsible for **running the OpenClaw agent host with the `@commune/openclaw-plugin` channel plugin installed and configured**.

Use it when:

- setting up a new OpenClaw host that needs to talk to a Commune server
- upgrading the Commune plugin to a new version
- enabling or disabling the F063 artifact-editing capability for a bot
- changing a bot's target server, token, or permission set
- debugging why an agent can send messages but can't edit artifacts (or vice versa)

If you're looking for how the plugin is _built_ and _unit-tested_, read [`openclaw-commune/README.md`](../../openclaw-commune/README.md) and [`openclaw-commune/docs/configuration.md`](../../openclaw-commune/docs/configuration.md) instead. Those are the authoritative sources for the plugin's runtime surface; this document is the **operational** handoff — what the infra engineer needs to know, in what order, with no assumed plugin-internals knowledge.

## Goal

The OpenClaw host must:

1. Load `@commune/openclaw-plugin` at startup with a valid `plugins.entries.commune.config` block.
2. Connect to a Commune gateway at the configured `baseUrl` using a `cmc_*` API token that belongs to a registered Commune user.
3. Optionally enable F063 artifact editing by flipping `enableArtifactEditing: true` AND granting the `EDIT_ARTIFACTS` permission to the bot user's role on every target server.
4. Stay in sync with plugin releases that ship from this repo — breaking config schema changes, new required fields, and opt-in feature flags all originate here and flow outbound to the infra project.

The Commune repo does **not** own:

- the OpenClaw host's container image, systemd unit, or service manager
- secret distribution to the OpenClaw host (API tokens, forward-auth creds, etc.)
- the `~/.openclaw/openclaw.json` file on the target host

The infra project does **not** own:

- the plugin source code, test suite, or changelog (lives under `openclaw-commune/` in this repo)
- the Commune gateway's behavior or API surface
- permission grants inside Commune servers (those happen via Commune's admin UI)

## Where things live

```
┌─────────────────────────────┐     ┌─────────────────────────────┐
│   This repo (commune/)      │     │   OpenClaw host (infra)     │
│                             │     │                             │
│   openclaw-commune/         │     │   ~/.openclaw/              │
│   ├── src/                  │     │   └── openclaw.json         │
│   ├── openclaw.plugin.json  │────▶│       (plugin config)       │
│   ├── package.json          │     │                             │
│   └── docs/configuration.md │     │   OpenClaw runtime          │
│                             │     │   ├── plugin registry       │
│                             │     │   └── @commune/openclaw-    │
│                             │     │       plugin loaded here    │
└─────────────────────────────┘     └─────────────────────────────┘
                                                 │
                                                 │ Bearer cmc_*
                                                 ▼
                                    ┌─────────────────────────────┐
                                    │   Commune gateway           │
                                    │   (apps/gateway, :3333/     │
                                    │    prod endpoint)           │
                                    └─────────────────────────────┘
```

**Source of truth by topic**:

| Topic                       | Authoritative file                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| Plugin config schema        | [`openclaw-commune/openclaw.plugin.json`](../../openclaw-commune/openclaw.plugin.json) `configSchema` |
| Plugin runtime config shape | [`openclaw-commune/src/config.ts`](../../openclaw-commune/src/config.ts) — `CommunePluginConfig`      |
| Human-facing config docs    | [`openclaw-commune/docs/configuration.md`](../../openclaw-commune/docs/configuration.md)              |
| Changelog (breaking items)  | [`openclaw-commune/WHATS_NEW.md`](../../openclaw-commune/WHATS_NEW.md)                                |
| Agent-tool surface          | [`openclaw-commune/src/tools/index.ts`](../../openclaw-commune/src/tools/index.ts)                    |
| Gateway version requirement | `openclaw-commune/WHATS_NEW.md` top entry + this document's version table below                       |

**When any of those change in a way that affects operators, this handoff must be updated in the same PR.**

## Prerequisites

Before the OpenClaw host can talk to a Commune gateway:

1. A reachable Commune gateway with the minimum version required by the plugin's changelog. F063 artifact-editing support requires a gateway with PR-1 + PR-2 + PR-3 of the F063 hardening patch (shipped 2026-04-15). Older gateways return `404` for the new `PUT /artifacts/:id` parameters and fall back gracefully, but the plugin logs a startup warning.
2. A Commune user (dedicated bot account) with:
   - An active `cmc_*` API token scoped for at least `messages:send,messages:read,ws:connect`.
   - Membership in every target server with at least the roles needed for the bot's intended actions (post messages, view artifacts, edit artifacts, etc.).
3. Network path from the OpenClaw host to the gateway's `baseUrl` on TCP 443 (or the dev port for non-prod).
4. The `@commune/openclaw-plugin` package installed in the OpenClaw host's plugin directory (the exact mechanism — npm install, tarball drop, volume mount — is owned by the infra project).

**CRITICAL — the plugin runtime blocks RFC-1918 and localhost addresses for SSRF safety.** See `openclaw-commune/src/runtime.ts`'s `validateUrl` — it refuses `http://127.0.0.1`, `http://10.*`, `http://192.168.*`, `http://172.16–31.*`, and link-local ranges. In production this is the desired behavior. In a container network where the gateway shares a bridge with the OpenClaw host, you either need:

- a public-DNS name resolving to an internal address (ingress DNS trick), OR
- an explicit `CommuneRuntime` override in a custom integration — NOT recommended, breaks upstream SSRF guarantees.

Document the gateway address as a public-DNS name from day one; do not rely on container-level shortcuts.

## Minimum viable config

Place the following in the OpenClaw host's `~/.openclaw/openclaw.json` (schema owned by OpenClaw core; values owned by infra). Comments are not valid JSON — they're annotations for the reader.

```jsonc
{
  "plugins": {
    "entries": {
      "commune": {
        "package": "@commune/openclaw-plugin",
        "config": {
          // Required — the gateway's public HTTPS endpoint
          "baseUrl": "https://commune.example.com",

          // Required — per-account auth. Multiple accounts are supported;
          // the keys here (accountId) are caller-chosen identifiers.
          "accounts": {
            "default": {
              "token": "cmc_REPLACE_WITH_BOT_API_TOKEN",
            },
          },

          // Optional — which high-level capabilities are wired in.
          // Flip these ONLY after granting the matching Commune permissions.
          "enableArtifacts": false,
          "enableArtifactEditing": false,
          "enableVoice": false,
          "enableScreenShare": false,
          "enableForwardAuth": false,
        },
      },
    },
  },
}
```

For the full field list — including forward-auth config, account-level overrides, and deprecated fields — see [`openclaw-commune/docs/configuration.md`](../../openclaw-commune/docs/configuration.md).

## Change workflows

These are the only operational changes that should flow from this document. Anything else (plugin code, tool implementations, wire protocol) is out of scope for infra.

### 1. Rotate the bot API token

1. In Commune's admin UI OR via `commune-cli token create --name <purpose> --scopes messages:send,messages:read,ws:connect`, mint a new `cmc_*` token for the bot user.
2. Update `plugins.entries.commune.config.accounts.<accountId>.token` on the OpenClaw host.
3. Restart the OpenClaw host (the plugin re-reads config on boot; there is no hot-reload).
4. In Commune's admin UI, revoke the old token via `commune-cli token revoke <tokenId>` once the host is confirmed healthy.
5. **Verify**: watch the OpenClaw host logs for a successful WS handshake with the new token and a `subscribed` log line for the bot's servers.

### 2. Add a new target server

1. Invite (or direct-insert as a member) the bot user into the new Commune server.
2. Grant the bot's role the permission bits needed for the intended operations. Common sets:
   - Read-only listener: `VIEW_CHANNELS`, `READ_MESSAGE_HISTORY`
   - Sender: above + `SEND_MESSAGES`
   - Artifact author: above + `UPLOAD_ARTIFACTS`, `VIEW_ARTIFACTS`
   - Artifact editor: above + `EDIT_ARTIFACTS`
3. No OpenClaw host config change is required if the existing account token is authorized for the new server — the plugin enumerates servers on connect.
4. **Verify**: confirm the new server shows up in the plugin's channel directory (`api.logger` will log `"Commune channel directory loaded"` with the server count).

### 3. Enable F063 artifact editing (opt-in, default off)

**Never flip `enableArtifactEditing: true` without also granting `EDIT_ARTIFACTS` to the bot's role.** The tool is registered regardless, but every call returns a clean `FORBIDDEN` envelope, and the startup warn log serves as the intended reminder.

Execution order:

1. Grant `EDIT_ARTIFACTS` to the bot's role on every target server via the Commune admin UI (or by directly updating `roles.permissions` in the `commune_test` DB for staging verification).
2. Verify the grant took effect with:
   ```sql
   SELECT name, permissions FROM roles WHERE server_id = '<server>' AND name = '<bot-role>';
   ```
   Bit 28 (`1 << 28 = 268435456`) must be set in `permissions`.
3. Update the OpenClaw host config: set `plugins.entries.commune.config.enableArtifactEditing: true`. Make sure `enableArtifacts` is also `true` (editing requires view/create).
4. Restart the OpenClaw host.
5. **Verify**: the startup log line `"commune_update_artifact tool registered — ensure EDIT_ARTIFACTS is granted"` appears once. Then ask a bot to edit a known artifact (via whatever agent shell is wired up) and confirm the save succeeds.

### 4. Disable F063 artifact editing (rollback)

If the editing surface misbehaves in production:

1. Set `plugins.entries.commune.config.enableArtifactEditing: false`.
2. Restart the OpenClaw host.
3. Leave the `EDIT_ARTIFACTS` permission grant in place — it's harmless with the flag off, and re-granting later via the admin UI is slow. Only strip the grant if you're in an incident that requires belt-and-suspenders.

No Commune-side changes are required for rollback — the gateway is feature-complete on the save path; the flag only controls whether the tool is exposed to the agent.

### 5. Upgrade the plugin to a new version

1. Read the top entry of [`openclaw-commune/WHATS_NEW.md`](../../openclaw-commune/WHATS_NEW.md). If it says **"operator action required"**, the upgrade is NOT transparent — follow the steps listed there before restarting the host.
2. Check the "Config schema additions" table in the WHATS_NEW entry. If any new required fields were added, the host won't boot until they're set.
3. Re-read this document's **Prerequisites** section — the minimum gateway version may have bumped.
4. Update the package on the OpenClaw host (by whatever mechanism infra uses — npm, tarball, volume swap).
5. Apply any new config fields via the workflow in section 3 if applicable.
6. Restart the OpenClaw host.
7. **Verify**: cross-reference the startup log against the WHATS_NEW entry — every new log line (new tools, new event subscriptions) should appear exactly once, and any deprecated features flagged in the changelog should NOT appear.

## Verification checklist

Run after every change above. All checks should pass before declaring the host healthy:

- [ ] OpenClaw host process is up; no crash loop.
- [ ] Host log shows a `"Commune plugin loaded"` startup line with `baseUrl` and configured capability flags.
- [ ] Host log shows `"Commune channel directory loaded"` with `serverCount >= 1`.
- [ ] Host log shows no `"Failed to connect"` or `"401 Unauthorized"` errors since last restart.
- [ ] If `enableArtifactEditing` is `true`: the startup warn about `EDIT_ARTIFACTS` was emitted exactly once, and at least one `commune_update_artifact` tool-call has succeeded (visible in Commune audit logs as `ARTIFACT_SAVE` with the bot user's ID).
- [ ] If the gateway exposes `/metrics` publicly: `commune_artifact_save_total{type="version_conflict"}` is 0 or low (high values indicate a misbehaving client retry).

## Troubleshooting

| Symptom                                                                                              | Most likely cause                                                                        | Fix                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plugin boot fails with `validateUrl` rejecting the baseUrl                                           | `baseUrl` uses an RFC-1918 or localhost address                                          | Use a public DNS name that resolves to the gateway's internal IP, OR expose the gateway behind an ingress and use its public URL                                      |
| Every API call returns `401 Unauthorized`                                                            | The API token is revoked, expired, or belongs to a deleted user                          | Mint a new `cmc_*` token via Commune admin UI or `commune-cli token create`, update config, restart                                                                   |
| `commune_update_artifact` always returns `{ ok: false, code: "FORBIDDEN" }`                          | The bot's role lacks `EDIT_ARTIFACTS` on the target server                               | Grant `EDIT_ARTIFACTS` (bit 28) via admin UI. Verify with the SQL in workflow 3 step 2                                                                                |
| `commune_update_artifact` succeeds once then returns `VERSION_CONFLICT` on the next save (with L035) | Gateway is running a pre-L035 build — the BEFORE UPDATE trigger still stores µs          | Upgrade the gateway to a post-2026-04-15 build (`set_updated_at()` function must `date_trunc('milliseconds', NOW())`)                                                 |
| Sporadic `LOCK_HELD` during agent saves                                                              | A human editor is actively editing the same artifact via the web UI                      | Expected — the plugin's typed error gives the holder's username in `holder.editorId` if the bot has `VIEW_ARTIFACTS`. Back off and retry after the lock's `expiresAt` |
| `UNSUPPORTED_TYPE` errors                                                                            | Bot is trying to edit a `html` or `image` artifact — those types are read-only in F063 A | Check the artifact's `type` before the save. Only `text`, `markdown`, and `json` support content edits                                                                |
| Host boots but never fires any `artifact:updated` subscriber                                         | WebSocket connection failed silently; check for WS error logs                            | Inspect gateway `/metrics` for a drop in WS-connected clients; check firewall between host and gateway on the `wss://` upgrade path                                   |
| `commune_artifact_save_total{type="version_conflict"}` spiking in Grafana                            | A client is retrying saves with a stale cached `baseVersion` — could be a bug in the bot | Inspect the bot's save-retry logic. The gateway's 409 body now carries `currentUpdatedAt` — the bot should cache it and pass it on the retry                          |

## Contacts & escalation

- Commune gateway behavior, permission model, data contracts: **this repo**. File an issue or reach out on `#commune-backend`.
- Plugin source code and config schema: **this repo**, `openclaw-commune/`. Same channel.
- OpenClaw host provisioning, secret distribution, restart automation: **infra repo**. File an issue there.
- Unclear which repo owns something: default to **infra repo** for everything downstream of `~/.openclaw/openclaw.json`, and **this repo** for everything upstream (plugin code, gateway API, permissions). If you can't decide, ask in the monitoring-digests channel and tag both owners.

## Document maintenance

This handoff is **operational**, not aspirational. When the plugin's configuration shape changes in `openclaw-commune/openclaw.plugin.json` or `openclaw-commune/src/config.ts`, update this document in the same PR. The update is simple:

- New config field → add it to the "Minimum viable config" block with a comment
- New capability flag → add a workflow section like "Enable X (opt-in)"
- New required permission → add it to the prerequisite checklist and the troubleshooting table
- New gateway version requirement → bump the version note in Prerequisites

If this doc drifts more than one plugin version behind, treat it as broken and fix it before the next deploy.
