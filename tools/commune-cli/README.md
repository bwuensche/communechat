# commune-cli

An agent- and human-friendly CLI for the Commune API gateway. One command
can take a fresh gateway from nothing to a fully provisioned e2e environment;
the JSON envelope on every call is stable across versions so agents can
pipe output straight into `jq`.

> **Reading order**
>
> - Humans just getting started: keep reading this README.
> - Agents using the CLI for a task: [`.claude/skills/commune-cli/SKILL.md`](../../.claude/skills/commune-cli/SKILL.md).
> - Agents changing the CLI: read [`DESIGN.md`](./DESIGN.md) (first principles) _first_, then [`CLAUDE.md`](./CLAUDE.md) (maintainer playbook).
> - Anyone planning the next PR: [`ROADMAP.md`](./ROADMAP.md).
> - Full machine-readable command reference: `pnpm -s commune-cli schema --json`.

## Installation

Inside this repo: nothing to install — `pnpm commune-cli` is already wired in the workspace.

Outside this repo (CI worker, remote admin box, OpenClaw host), install the standalone binary. One-liner:

```bash
curl -fsSL https://raw.githubusercontent.com/bwuensche/communechat/main/tools/commune-cli/install.sh | sh
```

The installer detects your platform (`uname -sm`), downloads the matching binary from the GitHub Release, verifies the SHA-256 checksum, and installs it as `${PREFIX:-$HOME/.local}/bin/commune-cli` with mode 0755. Supported targets: `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`.

To pin a version or install to a custom prefix:

```bash
COMMUNE_CLI_VERSION=commune-cli-v0.1.0 curl -fsSL https://raw.githubusercontent.com/bwuensche/communechat/main/tools/commune-cli/install.sh | sh
PREFIX=/opt/commune                    curl -fsSL https://raw.githubusercontent.com/bwuensche/communechat/main/tools/commune-cli/install.sh | sh
```

For a private repo, forward a GitHub token so the installer can see the release assets:

```bash
GITHUB_TOKEN="$(gh auth token)" curl -fsSL https://raw.githubusercontent.com/bwuensche/communechat/main/tools/commune-cli/install.sh | sh
```

There is no self-update in the binary (DESIGN §7 non-goal) — re-run the installer to upgrade. Each release is tagged against a specific gateway version; running a binary against a gateway whose route set has drifted exits with code 10 (`E_GATEWAY_VERSION_MISMATCH`). Override with `--allow-version-drift` only if you know the drift is benign.

Alternative npm distribution (ESM, Node 20+) is still available via `@commune/cli` on the GitLab project registry — see `tools/commune-cli/package.json`. The standalone binary is the recommended path for agents on non-monorepo hosts.

## Quickstart (human)

```bash
# 1. Start the gateway. On first dev startup it writes
#    `.commune-cli/dev-secret` (mode 0600, gitignored) and mounts the
#    env-gated dev routes — no env vars to export.
pnpm dev  # or: pnpm --filter @commune/gateway dev

# 2. Provision an entire test environment in one command. Bootstrap also
#    pins the bootstrap server/channel IDs as profile defaults, so leaf
#    commands work without --server-id / --channel-id afterwards.
pnpm commune-cli dev bootstrap

# 3. Inspect the generated profile.
cat .commune-cli/profile.json

# 4. Send a message and list the most recent ones — no flags needed,
#    the channel is resolved from the profile's `defaults` block.
pnpm commune-cli message send --content 'hello from the CLI'
pnpm commune-cli message list --limit 5

# 5. To target a different channel, pass --channel-id explicitly; the
#    flag always wins over the profile default.
pnpm commune-cli message send --channel-id ch_other --content 'elsewhere'

# 6. Preserve an existing custom default? Opt out of the auto-mirror:
pnpm commune-cli dev bootstrap --no-set-defaults

# 7. F065: group related channels under a category, bind an agent, and
#    create a category-scoped artifact (`--channel-id` and `--category-id`
#    on artifacts are mutually exclusive).
CAT=$(pnpm commune-cli category create --name Support \
  | jq -r '.data.category.id')
pnpm commune-cli agent bind create \
  --agent-id u_agent --target category --target-id "$CAT"
pnpm commune-cli artifact create \
  --type markdown --title Playbook --category-id "$CAT" \
  --content '# Plays'
pnpm commune-cli artifact list --category-id "$CAT"
```

> **Escape hatch.** `DEV_BOOTSTRAP_TOKEN` on the gateway and
> `COMMUNE_DEV_BOOTSTRAP_TOKEN` / `--dev-token` on the CLI still work and
> take precedence over the file — useful for CI or non-local-dev setups.
> Precedence: `--dev-token` flag > env var > `.commune-cli/dev-secret`.

## Quickstart (agent)

```bash
pnpm commune-cli schema --json | jq '.commands[].name'
```

This one call surfaces every available command, its flags, and its example
invocations. Prefer it over re-reading skill docs: the schema dump is the
single source of truth for what the CLI can do.

## Output contract

Every non-streaming call produces exactly one JSON envelope on stdout:

```json
{ "ok": true, "data": { ... }, "requestId": "req_…", "warnings": [] }
```

or, on failure:

```json
{
  "ok": false,
  "error": { "code": "E_AUTH", "message": "…", "hint": "…" },
  "requestId": "req_…"
}
```

Streaming commands (currently `message list` and long-running progress) emit
NDJSON: one `{ok: true, seq, data}` object per line, followed by a
`{ok: true, done: true, seq, count}` sentinel. Progress events for
`dev bootstrap` go to stderr as NDJSON and are suppressed by `--quiet`.

When stdout is a TTY the CLI renders pretty output (indented key/value pairs,
simple ASCII tables for arrays of objects) unless you pass `--json`. The
underlying data shape never changes.

## Exit codes

| Code | Meaning                 | HTTP origin              |
| ---- | ----------------------- | ------------------------ |
| 0    | Success                 | 2xx                      |
| 1    | Generic failure         | —                        |
| 2    | Usage error (bad flags) | — (commander)            |
| 3    | Validation error        | 400 / 422                |
| 4    | Auth error              | 401 / 403                |
| 5    | Not found               | 404                      |
| 6    | Conflict                | 409                      |
| 7    | Rate limited            | 429                      |
| 8    | Network / transport     | ECONNREFUSED, timeout, … |
| 9    | Server error            | 5xx                      |
| 10   | Gateway route mismatch  | standalone binary only   |

## Profile storage

Credentials live in one of four locations, resolved in this precedence order:

1. `--profile-dir <dir>` flag (highest).
2. `COMMUNE_CLI_PROFILE_DIR` env var.
3. Monorepo mode: `.commune-cli/profile.json` at the repo root (walks up from cwd for `pnpm-workspace.yaml`).
4. Standalone fallback: `$XDG_CONFIG_HOME/commune-cli/profile.json` (default `~/.config/commune-cli/profile.json`).

In all cases the directory is created mode 0700 and the file mode 0600. Writes are atomic (tmp → fsync → rename) and protected by `proper-lockfile`. `commune-cli doctor` prints which tier is active.

In monorepo mode, `.commune-cli/` is in the repo `.gitignore`; `dev bootstrap` self-tests that rule on startup and warns if it is missing. Standalone mode skips the gitignore check (the profile is outside any git tree).

## Environment variables

- `COMMUNE_API_URL` — default API URL (default: `http://localhost:3000`)
- `COMMUNE_TOKEN` — default bearer token for authenticated calls
- `COMMUNE_DEV_BOOTSTRAP_TOKEN` — dev bootstrap token override for
  `dev bootstrap` and `user create`. Normally unset in local dev — the
  gateway writes `.commune-cli/dev-secret` on first startup and the CLI
  reads it from there automatically.
- `COMMUNE_SERVER_ID` / `COMMUNE_CHANNEL_ID` — fallback when `--server-id`
  / `--channel-id` is omitted. Lower priority than the flag, higher than
  the profile's `defaults` block.
- `COMMUNE_CLI_PROFILE_DIR` — override the profile directory. Lower priority
  than `--profile-dir`.
- `COMMUNE_ALLOW_VERSION_DRIFT` — set to `1` to bypass the route-hash
  handshake (standalone binaries only; dev `tsx` runs never check). Lower
  priority than `--allow-version-drift` flag.

Precedence:

- Profile fields (`--token`, `--url`): flag > env var > profile file.
- Dev bootstrap token (`--dev-token`): flag > env var > `.commune-cli/dev-secret` file.
- Server / channel IDs (`--server-id` / `--channel-id`): flag > env var >
  profile `defaults.{serverId,channelId}` > fail with `E_USAGE`. Set via
  `commune-cli config defaults set --channel-id <id>`.

## Debugging

Two flags emit HTTP diagnostics to stderr (never stdout — I11 is preserved):

```bash
# Show method, URL, redacted headers, status, timing on every request:
pnpm -s commune-cli --debug auth whoami 2>debug.log

# Everything --debug does, plus full request/response bodies:
pnpm -s commune-cli --trace auth whoami 2>trace.log

# Inspect the NDJSON output:
cat debug.log | jq .
```

`--trace` implies `--debug`. Both are suppressed by `--quiet`. All sensitive
headers (Authorization, Cookie, X-CSRF-Token, Set-Cookie) are automatically
redacted — JWTs appear as `Bearer <redacted>`, API tokens as
`Bearer cmc_<redacted>`.

## Schema dump

```bash
pnpm commune-cli schema --json
```

Produces the full command catalog as a single JSON envelope. Every command
carries a summary, description, args, options (with types), exit codes, and
at least one example invocation. This is the agent-facing reference: read it
once instead of re-reading skill docs.

## Admin commands

The `admin *` subcommands (`admin user`, `admin server`, `admin audit`,
`admin settings`) hit the admin gateway on port 3005, which is restricted
to the VPN in production. If the admin gateway is unreachable the commands
fail fast with exit code 8 (network error) and a hint pointing at the URL.

Configure the admin gateway URL via `--admin-url`, `COMMUNE_ADMIN_URL` env
var, or the `adminUrl` field in your profile entry.

## Writing new commands

See [CLAUDE.md](./CLAUDE.md) for the 5-step playbook, the output contract
invariants, and the test patterns.
