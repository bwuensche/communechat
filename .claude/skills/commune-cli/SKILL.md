---
name: commune-cli
description: Drive the Commune gateway (create users, mint tokens, send messages, bootstrap a full dev environment) via a typed, agent-friendly CLI with stable JSON output and deterministic exit codes.
---

# commune-cli Skill

Task-oriented recipes for using `commune-cli` to script Commune operations.

**Before anything else:** run `pnpm -s commune-cli schema --json` once per session
to get the full machine-readable command catalog. This file only documents the
common recipes — the schema dump is the authoritative reference.

## One-time setup

```bash
docker-compose up -d
pnpm --filter @commune/gateway dev   # or `pnpm dev`
```

On first startup in dev mode the gateway generates
`.commune-cli/dev-secret` (mode 0600, gitignored) and mounts the
`/api/v1/dev/users` route. The CLI reads the same file automatically, so
there's nothing to export in your shell.

**Escape hatch:** `DEV_BOOTSTRAP_TOKEN` on the gateway and
`COMMUNE_DEV_BOOTSTRAP_TOKEN` / `--dev-token` on the CLI still work and
take precedence over the file — useful for CI or for explicit
non-local-dev setups.

Precedence for the dev bootstrap token: `--dev-token` flag > env var >
`.commune-cli/dev-secret` file.

The CLI reads profiles from `.commune-cli/profile.json` at the repo root
(gitignored). Profile precedence for every command: `--token/--url` flag > env
var > active profile > defaults (`http://localhost:3000`).

## Output contract (read once, rely on forever)

Every command emits one of three shapes on stdout:

```json
// single success
{"ok": true, "data": {…}, "requestId": "…", "warnings": []}

// single failure
{"ok": false, "error": {"code": "E_…", "message": "…", "hint": "…"}, "requestId": "…"}

// NDJSON stream (message list, dev bootstrap progress)
{"ok": true, "seq": 0, "data": {…}}
{"ok": true, "seq": 1, "data": {…}}
{"ok": true, "done": true, "seq": 2, "count": 2}
```

Progress events during long ops go to **stderr** as NDJSON; suppress with `--quiet`.

Exit codes (stable): `0` ok · `1` generic · `2` usage · `3` validation · `4` auth
· `5` not found · `6` conflict · `7` rate limited · `8` network · `9` server.

Agents can branch on exit code without parsing message strings.

## Recipe 1 — Bootstrap a fresh dev environment

The killer command. One invocation replaces the old 17-curl sequence from
the `frontend-test` skill.

```bash
pnpm -s commune-cli dev bootstrap
```

What it does (idempotent — safe to re-run):

1. Probes `GET /health`.
2. Resolves the dev bootstrap token via `--dev-token` > `COMMUNE_DEV_BOOTSTRAP_TOKEN` > `.commune-cli/dev-secret`.
3. Creates `e2e-agent@test.local` (pre-verified) via `/api/v1/dev/users`.
4. Creates `e2e-human@test.local` (pre-verified).
5. Logs in as e2e-agent.
6. Creates an API token named `commune-cli-bootstrap` with scopes
   `messages:send`, `messages:read`, `channels:read`, `ws:connect`.
7. Creates a server named `commune-cli dev`.
8. Creates a `#general` channel in it.
9. Writes profile.json atomically (bootstrapServerId, bootstrapChannelId,
   token for `dev` profile, token for `dev-human`).
10. Mirrors bootstrap IDs into `profile.defaults.{serverId,channelId}`
    so subsequent leaf commands resolve without `--server-id` /
    `--channel-id` flags (idempotent — skipped on re-run when already
    in sync; opt out with `--no-set-defaults`).
11. Smoke-tests with `GET /users/@me` using the fresh token.

Re-running a provisioned env: every step should report `skipped` on stderr
and the final envelope is `ok: true`. If you want to tear down and recreate:

```bash
pnpm -s commune-cli dev bootstrap --fresh
```

**Expected success envelope:**

```json
{
  "ok": true,
  "data": {
    "profile": "dev",
    "bootstrapServerId": "srv_…",
    "bootstrapChannelId": "ch_…"
  },
  "warnings": []
}
```

Failure modes you should handle:

- Exit `4` → no dev bootstrap token resolvable (flag, env, or `.commune-cli/dev-secret` file). Hint will tell you — usually means the gateway isn't running.
- Exit `8` → gateway not running. Start it, retry.

## Recipe 2 — Send a message as e2e-agent

`dev bootstrap` populates the profile's `defaults` block with
`bootstrapServerId` / `bootstrapChannelId` automatically (step 7.5). Leaf
commands that require `--channel-id` / `--server-id` then resolve through
the profile with no extra flags:

```bash
pnpm -s commune-cli message send --content 'hello from CLI'
```

**Expected:** `{"ok": true, "data": {"messageId": "msg_…", "createdAt": "…"}, …}`

To target a different channel, pass `--channel-id` — the explicit flag
always wins over the default. To disable the auto-mirror at bootstrap
time, run `dev bootstrap --no-set-defaults`. See Recipe 14 for the full
sticky-defaults workflow.

## Recipe 3 — Mint a scoped token for a new agent

Once you have a valid session (either via `dev bootstrap` or `auth login`),
create a new API token scoped to the operations the target agent needs:

```bash
pnpm -s commune-cli token create \
  --name my-new-agent \
  --scopes 'messages:send,messages:read,channels:read' \
  --expires-days 30
```

**Expected:** The raw token is returned **only once** in the envelope's
`data.token` field (format: `cmc_…`). Save it immediately — the gateway
stores only the hash and there is no way to recover it later.

List and revoke existing tokens:

```bash
pnpm -s commune-cli token list
pnpm -s commune-cli token revoke <tokenId>
```

## Recipe 4 — List recent messages in a channel

Streams NDJSON, one envelope per message, terminating with a `done` envelope.
Perfect for piping into `jq`:

```bash
pnpm -s commune-cli message list --channel-id "$CHANNEL" --limit 10 \
  | jq -r 'select(.done | not) | .data.content'
```

Paginate backwards through history with `--before <messageId>`. The `done`
envelope's `count` field tells you how many items were streamed.

## Recipe 5 — Tear down and reset

```bash
pnpm -s commune-cli dev reset
```

Deletes the bootstrap server (cascades channels + messages), revokes
bootstrap tokens, and empties the `dev` profile. Safe to call on an already-reset
environment (idempotent).

To wipe the profile file entirely without touching the server state, delete
`.commune-cli/profile.json` by hand — there is no CLI command for that (by
design; losing state should be explicit).

## Recipe 6 — Upload an artifact as the agent

Files live at the channel level — upload once, then reference the returned
file id from messages or F063 artifact flows. The CLI wraps the multipart
upload route so skills no longer need hand-rolled `curl -F file=@…` blocks.

```bash
CHANNEL=$(jq -r '.profiles.dev.bootstrapChannelId' .commune-cli/profile.json)

# 1. Upload a local file. Response carries the generated file id + URL.
pnpm -s commune-cli file upload \
  --channel-id "$CHANNEL" \
  --path ./artifact.png \
  | tee /tmp/upload.json
FID=$(jq -r '.data.file.id' /tmp/upload.json)

# 2. Inspect metadata at any time without downloading the bytes.
pnpm -s commune-cli file get "$FID" --metadata-only

# 3. Download bytes to a local path. The command emits a metadata envelope
#    (fileId, path, size, contentType) — never raw bytes on stdout.
pnpm -s commune-cli file get "$FID" --output /tmp/roundtrip.png

# 4. Delete when done. --yes is mandatory (destructive op).
pnpm -s commune-cli file delete "$FID" --yes
```

**Gotchas:**

- **CSRF.** `file upload` only works when the active profile uses a
  `cmc_*` API token (what `dev bootstrap` mints). JWT session tokens from
  `auth login` fail CSRF today; Phase 3.1 (cookie jar) fixes that.
- **Permissions.** The authenticated user needs `ATTACH_FILES` on the
  channel's server. The bootstrap `@everyone` role grants it by default.
- **Size cap.** 25 MB per file. Larger uploads return a `413` from the
  gateway and the CLI surfaces it as a non-zero exit with a structured
  error message.
- **`file get` requires exactly one of `--output <path>` or
  `--metadata-only`.** Passing neither is `E_USAGE` (exit 2) — the CLI
  refuses to stream binary to stdout so JSON/NDJSON parseability is
  always preserved.

## Recipe 7 — Manage server roles and grant permissions

Six leaf commands expose role management. The primary assignment verb is
`role assign --role-ids` (SET semantics, atomic). `role add --role-id` is
a convenience read-modify-write wrapper that emits a race warning when
the member has other existing roles.

```bash
SRV=$(jq -r '.profiles.dev.bootstrapServerId' .commune-cli/profile.json)

# List every role (ordered by position desc — @everyone is always last)
pnpm -s commune-cli role list --server-id "$SRV"

# Create a role with a specific bitmap (decimal string)
pnpm -s commune-cli role create --server-id "$SRV" --name viewers \
  --permissions 8388608   # UPLOAD_ARTIFACTS only

# Add symbolic permissions to an existing role (read-modify-write)
pnpm -s commune-cli role patch --role-id <role-id> \
  --add VIEW_ARTIFACTS,UPLOAD_ARTIFACTS

# Remove symbolic permissions
pnpm -s commune-cli role patch --role-id <role-id> \
  --remove UPLOAD_ARTIFACTS

# Replace a member's role set atomically (SET — use this in scripts)
pnpm -s commune-cli role assign --server-id "$SRV" --user-id <uid> \
  --role-ids r_mod,r_writer

# Add ONE role without clobbering (convenience — warns on non-trivial race)
pnpm -s commune-cli role add --server-id "$SRV" --user-id <uid> \
  --role-id r_writer

# Decode a permission bitmap locally (no HTTP call)
pnpm -s commune-cli role permissions --describe 15337169
```

**Bootstrap fast-path for artifact scenarios.** `dev bootstrap` takes a
`--grant-artifacts` flag that patches `@everyone` with `VIEW_ARTIFACTS |
UPLOAD_ARTIFACTS` as a new idempotent step 6.5:

```bash
pnpm -s commune-cli dev bootstrap --grant-artifacts
```

Re-running reports `step 6.5/grant-artifacts: skipped` once the bits are
set. This replaces the three-step manual curl dance documented in the
`frontend-test` skill (section 2a).

**Gotchas:**

- **Permissions travel as decimal strings over the wire.** Never hand a
  raw `BigInt` to `JSON.stringify` — the gateway serializes permissions
  via `.toString()`, and the CLI parses them back via `lib/permissions.ts`.
  Every envelope field the CLI emits is a primitive string/number.
- **`role assign` replaces; `role add` merges.** Two parallel `role add`
  calls can race and silently drop one of the roles. For bulk scripted
  assignments use `role assign --role-ids` with the full desired list.
  `role add` emits a `warnings` envelope field when the member had
  existing non-trivial roles, so agents can branch on it.
- **Symbolic names in `--add` / `--remove` are case-sensitive.**
  `UPLOAD_ARTIFACTS` works, `upload_artifacts` is rejected with
  `E_USAGE` (exit 2). Unknown names fail closed — never silently
  contribute `0n`.
- **`role permissions --describe 0` returns an empty entries list.**
  That's correct (0 bits = 0 entries); there's no `--all` flag to dump
  the full catalog. Use the gateway's `GET /api/v1/permissions/catalog`
  endpoint or read `packages/permissions/src/catalog.ts` if you need
  every entry.

## Recipe 8 — Tail real-time events from a channel

Stream live events as NDJSON. The gateway auto-subscribes the authenticated
user to all their servers on WS connect — `--channel-id` and `--type` are
client-side filters applied before emission.

```bash
CHANNEL=$(jq -r '.profiles.dev.bootstrapChannelId' .commune-cli/profile.json)

# Tail all events for a channel, stop after 5
pnpm -s commune-cli events tail --channel-id "$CHANNEL" --limit 5

# Tail only message events, stop after 3 seconds
pnpm -s commune-cli events tail --type message:new --timeout 3000

# Combine filters: messages in a specific channel, stop after 1
pnpm -s commune-cli events tail \
  --channel-id "$CHANNEL" \
  --type message:new \
  --limit 1

# Verify an action produced an event (agent self-test pattern):
pnpm -s commune-cli events tail --channel-id "$CHANNEL" --limit 1 --timeout 3000 &
TAIL_PID=$!
pnpm -s commune-cli message send --channel-id "$CHANNEL" --content "ping"
wait $TAIL_PID
# stdout carries the message:new envelope if it arrived in time
```

Each event is wrapped as `{ok: true, seq: N, data: {type: "...", ...}}`.
SIGINT produces a final `{ok: true, done: true, count: N}` envelope.

**Gotchas:**

- **Client-side filtering only.** The gateway delivers ALL events for
  every server the user belongs to. The CLI drops non-matching events
  before emission. For a user in 50 servers tailing one channel, most
  events are dropped client-side — acceptable bandwidth cost for the
  simplicity of zero gateway changes.
- **API token must have `ws:connect` scope.** The bootstrap token
  includes this by default. If you minted your own token, add the scope.
- **No subscribe message.** The gateway auto-subscribes on connect based
  on server memberships. You cannot subscribe to a channel you're not
  a member of.
- **Reconnection.** On transient disconnects the CLI retries with
  exponential backoff (1s/2s/4s/8s/16s, max 5 attempts). Auth failures
  (close code 4001) and rate-limit violations (1008) do NOT reconnect.

## Recipe 9 — Send and list direct messages

Five commands cover the DM surface. All REST — no WebSocket needed for
point operations.

```bash
# Find or create a 1:1 DM with a user (idempotent)
pnpm -s commune-cli dm create --user-id <uid>

# Create a group DM (1-9 other participants)
pnpm -s commune-cli dm create-group --user-ids u_a,u_b --name "project team"

# Send a DM
CONV_ID=<from dm create output>
pnpm -s commune-cli dm send --conversation-id "$CONV_ID" --content "hello"

# List messages in a conversation (NDJSON)
pnpm -s commune-cli dm messages --conversation-id "$CONV_ID" --limit 10

# List all your conversations (NDJSON)
pnpm -s commune-cli dm list --limit 10
```

**No scope gating** — DM routes use identity auth only. The bootstrap
token works out of the box.

## Recipe 10 — Manage webhooks

Five commands for webhook CRUD + diagnostics. Every command takes
`--server-id` (the gateway's path structure).

```bash
SRV=$(jq -r '.profiles.dev.bootstrapServerId' .commune-cli/profile.json)
CH=$(jq -r '.profiles.dev.bootstrapChannelId' .commune-cli/profile.json)

# Create a webhook. SAVE THE TOKEN — it's shown once and never recoverable.
pnpm -s commune-cli webhook create --server-id "$SRV" --channel-id "$CH" \
  --name "my-alerts" --type grafana \
  | tee /tmp/webhook.json
TOKEN=$(jq -r '.data.token' /tmp/webhook.json)
WH_ID=$(jq -r '.data.webhook.id' /tmp/webhook.json)

# List all webhooks in a server (NDJSON)
pnpm -s commune-cli webhook list --server-id "$SRV"

# Send a test payload (creates a real message in the channel)
pnpm -s commune-cli webhook test --server-id "$SRV" --webhook-id "$WH_ID"

# Inspect delivery history (offset-based pagination)
pnpm -s commune-cli webhook deliveries --server-id "$SRV" --webhook-id "$WH_ID" --limit 10

# Rotate the secret (old token invalidated immediately, new one shown once)
pnpm -s commune-cli webhook rotate --server-id "$SRV" --webhook-id "$WH_ID"
```

**Auth:** MANAGE_SERVER permission, not scope-gated. The bootstrap user
(server owner with ADMINISTRATOR) has this by default.

**Webhook types:** `generic` (default), `alertmanager`, `grafana`,
`github`, `gitlab`. The type determines how the gateway formats inbound
payloads into Commune messages.

## Health check / whoami

Two commands useful at the start of any agent workflow:

```bash
pnpm -s commune-cli status        # gateway reachable + current auth summary
pnpm -s commune-cli auth whoami   # current user (requires valid token)
```

`status` works without a token; `auth whoami` does not.

## When to fall back to the schema dump

The recipes above cover ~90% of day-to-day use. For anything else, lean on:

```bash
# If the CLI is invokable locally:
pnpm -s commune-cli schema --json

# If the CLI is not invokable (e.g. in a read-only context):
cat docs/commune-cli-schema.json
```

Both produce the same data — every command, its flags, argument types,
and the exit codes it can emit. `docs/commune-cli-schema.json` is
committed to the repo and regenerated via
`pnpm --filter @commune/cli schema:generate`. Read it once per session;
it's the single source of truth. If a command you need isn't there, it's
either a phase 2 feature (see `tools/commune-cli/CLAUDE.md` roadmap) or a
bug to file against the CLI maintainer.

## Gotchas

- **`auth login` stores a session JWT (from the `access_token` cookie), not a
  `cmc_*` API token.** For long-lived CLI sessions, immediately follow
  login with `token create` and store the returned token — or just use
  `dev bootstrap`, which handles this automatically.
- **`dev bootstrap` step 6 (API token) is only partially idempotent.** If the
  `commune-cli-bootstrap` token already exists we cannot recover its raw
  value (the gateway stores only the hash). The step reports `skipped` and
  we rely on the profile's cached value. If you deleted the profile but not
  the token, run `dev bootstrap --fresh` to revoke + recreate.
- **`user create` is dev-only in MVP.** It wraps `/api/v1/dev/users` and
  requires a dev bootstrap token — resolved in order from `--dev-token`,
  `COMMUNE_DEV_BOOTSTRAP_TOKEN`, or `.commune-cli/dev-secret`. In local dev
  the file is auto-generated when you run `pnpm dev` so you normally never
  see this error. Normal public registration is not exposed by the CLI;
  use the web app for that.
- **`server create` uses multipart/form-data** to match the gateway contract,
  so it cannot be driven purely from stdin. Pass `--name` / `--description` /
  `--icon <path>` as flags. The icon must be PNG/JPG/GIF, ≤ 8 MB — both
  constraints are checked locally before the upload (wrong ext or oversized
  exits `3` / `E_VALIDATION`; missing file exits `2` / `E_USAGE`).
- **DM / webhook / admin commands are phase 2.** The schema dump will not
  list them until they ship. Don't ask the CLI to do them yet. (File
  commands now ship — see Recipe 6.)

## Recipe 11 — Debug auth/CSRF failures

When a command fails with `E_AUTH` or an unexpected status, use `--debug` to
see exactly what was sent and received:

```bash
# See request/response diagnostics on stderr:
pnpm -s commune-cli --debug auth whoami 2>debug.log
cat debug.log | jq .

# Example output (each line is valid NDJSON):
# {"type":"debug:request","data":{"method":"GET","url":"http://localhost:3000/api/v1/users/@me","headers":{"authorization":"Bearer <redacted>","x-request-id":"req_abc123"}}}
# {"type":"debug:response","data":{"status":200,"statusText":"OK","headers":{...},"timingMs":42}}
```

For more detail (full bodies), use `--trace`:

```bash
# Includes request + response bodies:
pnpm -s commune-cli --trace token create --name test --scopes messages:send 2>trace.log
cat trace.log | jq .
```

Key things to check in debug output:

- **CSRF issues**: verify `cookie` and `x-csrf-token` headers are present
  (values are redacted but their presence confirms injection)
- **Auth issues**: verify `authorization` header exists
- **Routing issues**: check the URL matches your expectation
- **Timing issues**: `timingMs` shows latency per request

Both flags are suppressed by `--quiet` and never contaminate stdout (I11).

## Recipe 12 — Run diagnostic health checks

Before debugging a specific failure, run `doctor` to see which pieces of your
setup are healthy and which are missing:

```bash
# Human-friendly output on TTY:
pnpm -s commune-cli doctor

# Machine-readable (e.g. in an agent script):
pnpm -s commune-cli doctor --json | jq '.data.summary'
# → {"pass": 6, "warn": 0, "fail": 0}

# Check against a non-default gateway:
pnpm -s commune-cli doctor --url http://staging:3000
```

Doctor runs 6 independent checks:

1. **profile** — `.commune-cli/profile.json` exists and parses
2. **token** — active profile has a token (masked in output)
3. **gateway** — `/health` endpoint is reachable (reports latency)
4. **auth** — `GET /api/v1/users/@me` succeeds with the current token
5. **dev-token** — dev bootstrap token resolved (env var or `.commune-cli/dev-secret`)
6. **gitignore** — `.commune-cli/` is listed in `.gitignore`

Each check reports `pass`, `warn`, or `fail` independently — no short-circuiting.
Exit code 0 when all pass/warn, exit code 1 when any check fails.

## Recipe 13 — Install shell completions

Generate and install tab-completion for your shell. The scripts are
generated dynamically from the commander tree, so they always match the
current CLI surface.

```bash
# Bash — add to ~/.bashrc for persistence:
eval "$(commune-cli completion bash)"

# Zsh — add to fpath and rebuild completions:
commune-cli completion zsh > ~/.zfunc/_commune-cli && compinit

# Fish — source immediately or persist:
commune-cli completion fish | source
# Or:
commune-cli completion fish > ~/.config/fish/completions/commune-cli.fish
```

Completions cover: command/subcommand names (including nested like
`admin user list`), global options, and per-command options. Argument
values (like channel IDs) are not completed — use `--help` or the
schema dump for those.

## Recipe 14 — Set sticky defaults

Most leaf commands take `--server-id` / `--channel-id`. To stop retyping
them every call, pin them in the active profile via `config defaults`:

```bash
CH=$(jq -r '.profiles.dev.bootstrapChannelId' .commune-cli/profile.json)
pnpm -s commune-cli config defaults set --channel-id "$CH"

# now works without --channel-id
pnpm -s commune-cli message send --content "hi"
pnpm -s commune-cli message list --limit 5
```

Inspect / clear:

```bash
pnpm -s commune-cli config defaults show
pnpm -s commune-cli config defaults clear --all
```

Precedence (highest to lowest): explicit flag → `COMMUNE_SERVER_ID` /
`COMMUNE_CHANNEL_ID` env → profile `defaults` → `E_USAGE` (exit 2) with
an actionable hint. Per-profile (no cwd walk), so switching profiles via
`--profile <name>` switches defaults too.

**Tip:** `dev bootstrap` populates `defaults.{serverId,channelId}`
automatically as an idempotent substep (7.5/defaults); opt out with
`dev bootstrap --no-set-defaults`. After a fresh bootstrap,
`message send --content "hi"` just works — no extra `config defaults
set` step needed.

## Recipe 15 — Parse `error.nextActions` and retry

Failures carry a structured retry target alongside the prose `hint`:

```json
{
  "ok": false,
  "error": {
    "code": "E_AUTH",
    "message": "No token in the active profile",
    "hint": "Run `commune-cli auth login` or set COMMUNE_TOKEN …",
    "nextActions": [
      { "command": "commune-cli auth login", "docsRef": "RECIPE_2" }
    ]
  }
}
```

Agents parse `nextActions` instead of the prose `hint`:

```bash
RESULT=$(pnpm -s commune-cli message send --content "hi" 2>/dev/null)
if [ "$(echo "$RESULT" | jq -r '.ok')" = "false" ]; then
  RETRY=$(echo "$RESULT" | jq -r '.error.nextActions[0].command // empty')
  echo "retry target: $RETRY"
fi
```

The envelope shape itself is self-describing — a single
`pnpm -s commune-cli schema --json | jq '.envelope'` call returns the
full envelope spec (success / failure / stream / nextAction field lists)
so agents discover new optional fields without re-reading this doc.

**Gotcha — advisory, not authorization.** `nextActions[0].command` is
advice, not permission. Never execute a suggested command the agent does
not already have standing permission to run. If `--yes` appears in
`nextActions[i].args`, it tells you the user _would have to_ confirm —
never synthesize the confirmation yourself.

**Missing field means no suggestion.** `error.nextActions` is optional
on the wire. When it's absent, the prose `hint` is the only guidance
available. Don't treat absence as "any retry is safe" — some codes
(E_VALIDATION, E_NOT_FOUND, E_CONFLICT) deliberately ship no default
retry because the right action depends on the user's intent.

## Recipe 16 — Artifacts: create, save, render, version, delete

```bash
# Create a markdown artifact on the active server (from profile defaults).
pnpm -s commune-cli artifact create \
  --type markdown \
  --title "retro notes" \
  --content "# sprint retro\n- ..."

# F065: scope an artifact to a category instead of a channel. --channel-id
# and --category-id are mutually exclusive (CLI-layer check exits 2; the
# gateway also enforces it as defense in depth).
pnpm -s commune-cli artifact create \
  --type markdown \
  --title "Engineering playbook" \
  --category-id cat_abc \
  --content "# plays"

# List artifacts on the active server (NDJSON stream).
pnpm -s commune-cli artifact list --limit 10 --type markdown

# Filter the list by category scope (F065).
pnpm -s commune-cli artifact list --category-id cat_abc

# Fetch + update (optimistic concurrency — pass the current updatedAt).
BASE=$(pnpm -s commune-cli artifact get art_abc | jq -r '.data.artifact.updatedAt')
pnpm -s commune-cli artifact save art_abc \
  --content-file ./updated.md \
  --base-version "$BASE" \
  --save-nonce "$(uuidgen)"   # retry-idempotent

# History + restore.
pnpm -s commune-cli artifact versions art_abc          # NDJSON stream
pnpm -s commune-cli artifact version-get art_abc v_xyz # full content
pnpm -s commune-cli artifact restore art_abc v_xyz

# Render to disk (HTML → text/html body; others → raw content string).
# The content is NEVER written to stdout (I11).
pnpm -s commune-cli artifact render art_abc --output ./out.html
pnpm -s commune-cli artifact render art_abc --metadata-only   # skip content

# Lock (soft, ~5min TTL) + release.
pnpm -s commune-cli artifact lock art_abc
pnpm -s commune-cli artifact unlock art_abc --yes

pnpm -s commune-cli artifact delete art_abc --yes
```

**Gotchas**: `--save-nonce` is per-write, not per-retry — generate once per
logical edit. `--base-version` must be the exact `updatedAt` returned by the
previous `get` or `save`; a stale value returns 409 VERSION_CONFLICT
(exit 6) with the current value in `error.data.currentUpdatedAt`.

## Recipe 17 — Agent memory + context (agent-typed users only)

```bash
# Store + fetch scratch state (requires an agent-typed bearer).
pnpm -s commune-cli agent memory set task:current --value '"deploy"'
pnpm -s commune-cli agent memory set prefs --value-file ./prefs.json
pnpm -s commune-cli agent memory get task:current
pnpm -s commune-cli agent memory list --prefix task:
pnpm -s commune-cli agent memory delete task:current --yes

# Fetch channel context (messages + channel metadata) for an agent task.
pnpm -s commune-cli agent context --limit 20 --include members,pins
pnpm -s commune-cli agent activity --since 2026-04-17T00:00:00Z
```

**Gotchas**: `agent memory` requires an agent-typed bearer — a bootstrap
user (actorType="human") gets 403 NOT_AN_AGENT mapped to E_AUTH (exit 4).
`agent context` / `agent activity` only need VIEW_CHANNELS, so they work
with any member JWT. Memory `set` is rate-limited to 60/min per agent.

## Recipe 18 — Threads: branch a reply off a message

```bash
# Create a thread rooted at an existing message.
PARENT=$(pnpm -s commune-cli message list --limit 1 | head -1 | jq -r '.data.id')
THREAD=$(pnpm -s commune-cli thread create \
  --message-id "$PARENT" \
  --content "follow-up here" \
  --name "bugfix discussion" | jq -r '.data.thread.id')

# Reply + read.
pnpm -s commune-cli thread reply --thread-id "$THREAD" --content "update"
pnpm -s commune-cli thread messages --thread-id "$THREAD" --limit 20
pnpm -s commune-cli thread get --thread-id "$THREAD"

# Edit / delete a reply (hits the generic /messages/:id endpoints —
# --thread-id is for clarity only).
pnpm -s commune-cli thread patch-reply \
  --thread-id "$THREAD" --message-id msg_reply --content "fixed"
pnpm -s commune-cli thread delete-reply \
  --thread-id "$THREAD" --message-id msg_reply --yes
```

## Recipe 19 — Read-state: mark read + fetch unread counts

```bash
# Mark the active channel as fully read.
pnpm -s commune-cli read-state mark

# Mark only up to a specific message (anything newer stays unread).
pnpm -s commune-cli read-state mark --up-to-message-id msg_xyz

# Per-channel unread + mention counts (NDJSON stream, one row per channel).
pnpm -s commune-cli read-state unread --server-id srv_abc

# Current read state for the active channel.
pnpm -s commune-cli read-state get
```

## Recipe 20 — Agent–category bindings and category-scoped artifacts (F065)

Category scope lets you bind an agent to a group of channels (and scope
artifacts to the same group) without maintaining N channel-level bindings.

```bash
SRV=$(jq -r '.profiles.dev.bootstrapServerId' .commune-cli/profile.json)

# 1. Create a category on the server.
CAT=$(pnpm -s commune-cli category create --server-id "$SRV" --name Support \
  | jq -r '.data.category.id')

# 2. Bind an agent to that category. BindingTargetType now accepts
#    channel | thread | dm | category.
pnpm -s commune-cli agent bind create \
  --server-id "$SRV" \
  --agent-id u_agent \
  --target category \
  --target-id "$CAT"

# 3. Create a category-scoped artifact. `--channel-id` and `--category-id`
#    are mutually exclusive — CLI rejects with exit 2 before the HTTP call;
#    the gateway also returns 400 (defense in depth).
pnpm -s commune-cli artifact create \
  --server-id "$SRV" \
  --type markdown \
  --title Playbook \
  --category-id "$CAT" \
  --content "# Plays"

# 4. Filter the artifact list to the category.
pnpm -s commune-cli artifact list --server-id "$SRV" --category-id "$CAT"

# 5. List / tear down bindings when done.
pnpm -s commune-cli agent bind list --server-id "$SRV" --target category
pnpm -s commune-cli agent bind delete bnd_xyz --server-id "$SRV" --yes

# 6. Delete the category (child channels become uncategorized;
#    child artifacts keep their row but drop to server scope per the
#    migration's ON DELETE SET NULL).
pnpm -s commune-cli category delete "$CAT" --yes
```

**Gotchas:**

- **`agent bind create` requires `agents:manage` scope.** The dev-bootstrap
  token includes it (via `BOOTSTRAP_TOKEN_SCOPES`). Ad-hoc tokens minted
  with a narrower scope set get 403 mapped to exit 4.
- **Cross-server category bindings are rejected** with 400 (`INVALID_INPUT`)
  → exit 3. The gateway verifies the category belongs to the same server.
- **Duplicate bindings return 409** → exit 6 (`E_CONFLICT`). Probe with
  `agent bind list --agent-id <id> --target category --target-id <cat>`
  before creating if you're unsure.
- **`category list` streams rows stripped of their channels array.** Use
  `channel list --server-id <id>` separately if you need channels per category.

## Related skills

- `.claude/skills/frontend-test/SKILL.md` — the E2E browser test skill. Phase 2
  will rewrite its manual user-setup block around `dev bootstrap`.
- `tools/commune-cli/CLAUDE.md` — maintainer guide for agents working **on**
  the CLI (adding commands, invariants, test patterns).
