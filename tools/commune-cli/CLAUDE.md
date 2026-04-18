# commune-cli — Maintainer Guide

This file is for agents working **on** the CLI. The reading order matters:

1. **[DESIGN.md](./DESIGN.md)** — first principles, architecture, invariants.
   **Read this before making any non-trivial change.** If a change violates a
   principle, either the principle is wrong (fix the doc + the enforcement)
   or the change is wrong (fix the change). Don't silently drift.
2. **CLAUDE.md** (this file) — the "how to add a command" playbook. Concrete
   steps, test patterns, ownership rules.
3. **[ROADMAP.md](./ROADMAP.md)** — what's done, what's next, what's deferred.
   Pick a checkbox before you start.
4. **[README.md](./README.md)** — human-facing quickstart (not for you).
5. **[.claude/skills/commune-cli/SKILL.md](../../.claude/skills/commune-cli/SKILL.md)** — task recipes for agents _using_ the CLI (also not for you, but it's what
   your changes will be graded against).

## Directory map

```
tools/commune-cli/
├── README.md              # human quickstart
├── CLAUDE.md              # you are here
├── package.json           # name: @commune/cli, bin: commune-cli
├── tsconfig.json          # bundler resolution + DOM lib (for fetch types)
├── vitest.config.ts       # unit suite
├── vitest.integration.config.ts  # __integration__/**, gated on COMMUNE_INTEGRATION
├── src/
│   ├── cli.ts             # entry point, commander wiring, top-level dispatcher
│   ├── lib/
│   │   ├── client.ts      # CliClient — the ONLY fetch surface in the package
│   │   ├── profile.ts     # repo-local .commune-cli/profile.json with lock + atomic write
│   │   ├── output.ts      # envelope + NDJSON + TTY renderer — the ONLY stdout/stderr surface
│   │   ├── errors.ts      # CliError class + HTTP→exit-code table
│   │   ├── bootstrap.ts   # `dev bootstrap` state machine
│   │   ├── schema.ts      # walks the commander tree → JSON catalog
│   │   ├── context.ts     # per-invocation CommandContext
│   │   ├── dev-secret.ts  # read-only accessor for .commune-cli/dev-secret (gateway-generated)
│   │   ├── permissions.ts # CLI-side BigInt permission helpers (parse/format/decode/resolve names)
│   │   ├── completion.ts  # shell completion script generators (bash/zsh/fish)
│   │   ├── ws-client.ts   # reconnecting WebSocket wrapper (ws package, Bearer auth at upgrade)
│   │   ├── csrf.test.ts   # CSRF double-submit header injection tests
│   │   ├── completion.test.ts  # shell completion generators + collectCompletionData tests
│   │   ├── debug.test.ts  # --debug/--trace HTTP diagnostics + header redaction tests
│   │   ├── exit-code-coverage.test.ts  # meta-test: walks schema, validates every
│   │   │                               # declared exit code has a test (drift gate)
│   │   ├── schema-perf.test.ts  # performance budget: buildSchema() < 50ms (median of 3)
│   │   └── version.ts     # CLI_VERSION string
│   ├── commands/
│   │   ├── _helpers.ts    # runHandler(), emitSuccess(), withMeta()
│   │   ├── _test-helpers.ts  # makeJsonResponse(), makeClient(), makeAdminClient()
│   │   ├── auth.ts        # login (extracts csrf_token), logout (clears it), whoami
│   │   ├── auth.test.ts   # login/whoami handler tests + cookie extraction + profile persistence
│   │   ├── token.ts
│   │   ├── token.test.ts  # createToken/listTokens/revokeToken handler tests
│   │   ├── user.ts
│   │   ├── server.ts
│   │   ├── server.test.ts # createServer handler tests
│   │   ├── channel.ts
│   │   ├── category.ts     # F065 category CRUD
│   │   ├── binding.ts      # F065 `agent bind` subtree (registered from agent.ts)
│   │   ├── message.ts
│   │   ├── file.ts
│   │   ├── role.ts
│   │   ├── dm.ts
│   │   ├── webhook.ts
│   │   ├── events.ts
│   │   ├── dev.ts
│   │   ├── dev.test.ts    # runResetState handler tests
│   │   ├── doctor.ts      # diagnostic health checks (profile, token, gateway, auth, dev-token, gitignore)
│   │   ├── doctor.test.ts # doctor handler tests
│   │   ├── status.ts
│   │   ├── completion.ts  # generate shell completion scripts (bash/zsh/fish)
│   │   ├── completion.test.ts
│   │   └── schema.ts
│   └── lib/**/*.test.ts   # unit tests (co-located)
└── __integration__/
    └── bootstrap.test.ts  # live-gateway e2e, gated on COMMUNE_INTEGRATION
```

## How to add a new command (5 steps)

1. **Create `src/commands/<noun>.ts`.** Copy the shape of `message.ts` — one
   `register(program: Command)` export, one command per action. Use
   `runHandler<OptionsInterface>()` from `_helpers.ts` so errors flow through
   the envelope writer automatically.

2. **Call the gateway via `ctx.client.raw<T>(path, init)`.** Declare `<T>`
   from the route's expected response body. Use
   `ctx.client.rawResponse(path, init)` when you need the raw `Response`
   (cookie/header extraction, binary streams, multipart uploads).
   Route-signature drift is caught at runtime by the route-hash handshake,
   not at compile time — see DESIGN §P7 for the rationale.

3. **Register the command in `src/cli.ts`.** Add the import near the top and
   a `xxxCmd.register(program)` line alongside the others.

4. **Attach schema metadata.** Every command must go through `withMeta(cmd, …)`
   with a `summary`, at least one `example`, and the list of `exitCodes` it
   can legitimately produce. The schema walker throws at runtime if any
   leaf command is missing meta — this is the forcing function.

4b. **Where a retry is obvious, declare `nextActions` on the thrown
`CliError`.** Structured retry targets let agents compose without parsing
prose (DESIGN P1). Generic E_AUTH / E_NETWORK / E_GATEWAY_VERSION_MISMATCH
already get defaults from `DEFAULT_NEXT_ACTIONS_BY_CODE` — only add
per-site when the advice is MORE specific than the default (e.g., a 403
from `message send` where the right retry is `role add`, not `auth
   login`). If you seed per-site nextActions, add the referenced command to
the `PER_SITE_COMMANDS` registry in `lib/next-actions-coverage.test.ts`
so the I13 meta-test walks it. Invariant I13 enforces that every
`nextAction.command` resolves to a real leaf command.

5. **Add tests.** Unit test the happy path AND at least one error path in
   `src/lib/<something>.test.ts` or `src/commands/<noun>.test.ts`. If your
   command touches the bootstrap state machine, add an assertion to the
   integration test in `__integration__/bootstrap.test.ts` too.

Run `pnpm --filter @commune/cli typecheck`, `test`, and `lint` before
committing. Then `pnpm commune-cli schema --json | jq '.commands[].name'`
to confirm the walker picked up your new command.

## Output contract invariants

These are non-negotiable. If a PR breaks any of them, it is wrong:

- **All stdout/stderr writes go through `lib/output.ts`.** No other file is
  allowed to call `process.stdout.write`, `console.log`, or `console.error`.
  Every command emits results via `emitSuccess` / `writeStream` and errors
  via a thrown `CliError` that the dispatcher converts.

- **All HTTP goes through `lib/client.ts`.** `fetch` is called in exactly
  one place — the `CliClient.customFetch` private method. Commands access
  the network via `ctx.client.raw<T>()` or `ctx.client.rawResponse()`.

- **No direct `@commune/db` imports.** The CLI is a pure HTTP client. If you
  need to query the DB, the right answer is to add a gateway route.

- **No `@commune/gateway` imports (type or value).** DESIGN §P7 settled on
  `raw<T>(path)` as the single HTTP surface; the `AppType` type import
  and the `hono/client` runtime dep were removed as the self-enforcing
  gate. A PR that re-adds either must rewrite §P7 first. Route drift is
  caught at runtime via the route-hash handshake + integration tests.

- **Errors always carry a code and (where possible) a hint.** Users who see
  `E_AUTH` should also see "Run `commune-cli auth login`". Hints are the
  difference between a good error and a bad one.

- **Exit codes are stable.** Do not change the mapping in `errors.ts` without
  a major version bump. Agents branch on these integers.

## Test patterns

- **Unit**: mock `fetch` by passing a `fetch:` option into `new CliClient(…)`
  (see `client.test.ts` for the canonical example). Mock the profile store
  by pointing it at a temp directory via `createTempProfileLocation()`.
- **Integration**: the suite in `__integration__/bootstrap.test.ts` uses
  `it.skipIf(!process.env.COMMUNE_INTEGRATION)` so normal `pnpm test` skips
  it. Run with a live gateway started in dev mode (`pnpm --filter @commune/gateway dev`
  — the gateway auto-generates `.commune-cli/dev-secret` on first startup and
  the CLI reads from the same file):
  ```bash
  COMMUNE_INTEGRATION=1 pnpm --filter @commune/cli test:integration
  ```
  If you want to force a fixed value, set both `DEV_BOOTSTRAP_TOKEN` on the
  gateway process and `COMMUNE_DEV_BOOTSTRAP_TOKEN` in the test shell — env
  beats file for both sides.

## Schema walker: what to do when it throws

If `commune-cli schema` fails with "command X has no examples" or similar:
**fix the command, not the walker.** The walker is deliberately strict so
that every command the user can invoke is also machine-describable. Attach
the missing metadata via `withMeta()` in the command file and re-run.

## Ownership split vs the rest of the repo

- **The CLI package owns everything under `tools/commune-cli/`.**
- **It does not own** `apps/gateway/src/modules/dev/` — that's the backend
  agent's territory. If the CLI needs a new gateway route (e.g., to support
  a command in phase 2), file a request against the backend agent first and
  let that land separately.
- **It does not own** `packages/utils/src/password.ts` either, technically —
  but it is the sole non-test consumer. Treat changes there as breaking for
  the CLI until proven otherwise.

## Phase 2+ roadmap (reference only)

Not in MVP; do not implement without a new plan. Check
[ROADMAP.md](./ROADMAP.md) for the authoritative state.

- `dm create/list/send`.
- `webhook create/list/rotate/test/deliveries`.
- `agent memory get/set/list`, `agent context`, `agent status`.
- `admin user/server/audit/settings` (hits `:3005` — needs the admin URL wired).
- `events tail` (WebSocket stream, NDJSON output).

Shipped since the original roadmap:

- `events tail` — real-time WebSocket streaming (Phase 3.6).
- `role list/create/patch/assign/add/permissions` + `dev bootstrap
--grant-artifacts` (Phase 3.4).
- `file upload/get/delete` (Phase 3.2).
- Dev-secret auto-discovery (Phase 2.5).
