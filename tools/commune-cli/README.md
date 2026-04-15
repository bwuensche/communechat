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

## Quickstart (human)

```bash
# 1. Make sure your gateway is running with the dev bootstrap env var set.
#    (The token value can be anything — use a random string in local dev.)
export DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local
pnpm dev  # start the gateway, docker-compose, etc.

# 2. In another shell, tell the CLI what token to use.
export COMMUNE_DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local

# 3. Provision an entire test environment in one command.
pnpm commune-cli dev bootstrap

# 4. Inspect the generated profile.
cat .commune-cli/profile.json

# 5. Send a message and list the most recent ones.
pnpm commune-cli message send \
  --channel-id $(jq -r '.profiles.dev.bootstrapChannelId' .commune-cli/profile.json) \
  --content 'hello from the CLI'

pnpm commune-cli message list \
  --channel-id $(jq -r '.profiles.dev.bootstrapChannelId' .commune-cli/profile.json) \
  --limit 5
```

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

## Profile storage

Credentials live at `.commune-cli/profile.json` at the repo root. The
directory is created mode 0700 and the file mode 0600. Writes are atomic
(tmp → fsync → rename) and protected by `proper-lockfile`. `.commune-cli/`
is in the repo `.gitignore`; `dev bootstrap` also self-tests that rule on
startup and warns (but does not fail) if it is missing.

## Environment variables

- `COMMUNE_API_URL` — default API URL (default: `http://localhost:3000`)
- `COMMUNE_TOKEN` — default bearer token for authenticated calls
- `COMMUNE_DEV_BOOTSTRAP_TOKEN` — dev bootstrap token; required for
  `dev bootstrap` and `user create`

CLI flags (`--token`, `--url`, `--dev-token`, `--profile`) always win over
env vars, which win over the profile file.

## Schema dump

```bash
pnpm commune-cli schema --json
```

Produces the full command catalog as a single JSON envelope. Every command
carries a summary, description, args, options (with types), exit codes, and
at least one example invocation. This is the agent-facing reference: read it
once instead of re-reading skill docs.

## Writing new commands

See [CLAUDE.md](./CLAUDE.md) for the 5-step playbook, the output contract
invariants, and the test patterns.
