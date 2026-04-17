# commune-cli — Design & First Principles

> Read this before you change anything. [CLAUDE.md](./CLAUDE.md) tells you _how_ to add
> a command. This file tells you _why_ the CLI looks the way it does, and which rules
> must not be broken when you extend it.

---

## 1. Why this CLI exists

### The problem we are actually solving

Before commune-cli, any agent that wanted to script the Commune backend did so with
a ~300-line `.claude/skills/frontend-test/SKILL.md` block containing 17 hand-rolled
`curl` calls. That block had to:

- Client-hash passwords (SHA-256 before sending).
- Mark email verified with a raw `psql UPDATE`.
- Extract session tokens out of JSON responses with `jq`.
- Walk a login → register → verify → login → token-create → server-create →
  invite → join → role-patch chain, one curl per step, no typing, no error
  mapping, no idempotency.

Every new route agents wanted to use meant another block of curl in another skill.
Every gateway route change silently rotted existing skills. Every agent session
re-read the same 300 lines of setup context. Humans didn't fare better — they
opened the Hono routes files and copied curl out of comments.

**commune-cli exists to make Commune's API surface easy for agents _and_ humans to
use, easy to discover, cheap in context, and hard to silently break.**

The 17-curl block is the canonical failure case. If a future change to the CLI makes
that block look tempting again, the change is wrong.

### Two users, one design

| User      | Needs from the CLI                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Agent** | Structured output, stable exit codes, low context overhead, machine-readable catalog, no interactive prompts, deterministic idempotent ops. |
| **Human** | Pretty TTY output, good `--help`, readable error hints, fast local dev, memorable command names.                                            |

These are not in conflict. Almost every choice that makes the CLI good for agents
also makes it good for humans; the rare exceptions (pretty tables vs JSON envelope)
are resolved by runtime TTY detection, not by forking the code paths.

---

## 2. First Principles

These are the non-negotiable axioms the design optimizes for. Every architectural
decision downstream either defends one of these or is deliberately weighing two
against each other.

### P1 — Context frugality

Agents pay a real cost to re-read docs every session. A CLI that forces an agent
to re-read 300 lines of SKILL.md every invocation is burning context that should
go to the actual task.

- **`commune-cli schema --json` is the single source of command reference.** Agents
  read it _once per session_ and learn the entire surface. SKILL.md holds task
  recipes (5 canonical flows), not command lookup tables.
- **Error hints are part of the error.** An agent that sees `E_AUTH` should also see
  `"Run \`commune-cli auth login\`"` in the same envelope. Don't force a second
  round-trip through docs.
- **Retry targets are structured, not prose.** Every failure envelope may
  carry an optional `error.nextActions: Array<{command, args?, docsRef?}>` —
  machine-readable retry suggestions an agent can compose without parsing the
  prose `hint`. `hint` stays a string for humans; `nextActions` is the
  structured sibling for agents. Neither is derived from the other at the
  envelope layer, so agents get exactly what the throw site declared.
  Schema-walker surfaces the envelope shape itself (see §3) so agents
  discover the field once from `schema --json` and never re-read docs.
- **Output shapes are stable forever.** Additive change only. An agent writing
  `jq '.data.messageId'` should never need to re-learn the shape.

### P2 — Structured, deterministic output

- **JSON envelope by default when stdout is not a TTY** (piped to jq, redirected
  to a file, captured by a test runner). Pretty TTY rendering is a convenience
  for humans, never the authoritative output.
- **Same envelope shape on every command.** Success:
  `{ok: true, data, requestId, warnings: []}`. Failure:
  `{ok: false, error: {code, message, hint?, docs?}, requestId?}`.
- **Every envelope carries a `requestId`.** Correlates with gateway logs. Cheap to
  add, painful to retrofit.
- **No side-channel output.** Progress NDJSON goes to stderr; primary envelope to
  stdout. This is the only allowed bifurcation. Nothing else may print.

### P3 — Streams are streams

- **Lists and long operations emit NDJSON, one envelope per line.** Agents piping
  `message list` into `jq` should see the first message before the last one
  arrives. A 10k-message list must not buffer.
- Terminate with a `{ok: true, done: true, seq, count}` envelope so consumers
  know the stream ended intentionally.
- **Progress events** (like `dev bootstrap`'s 8 steps) flow on stderr as NDJSON so
  they don't contaminate the primary stdout stream.

### P4 — Predictable exit codes

Agents branch on exit codes without parsing message strings. The table must be
stable forever, documented in `--help`, and mapped mechanically from HTTP status.

```
0  success
1  generic failure (catch-all, avoid)
2  usage error (bad flags, unknown command)
3  validation error (HTTP 400 / 422)
4  auth error (HTTP 401 / 403)
5  not found (HTTP 404)
6  conflict (HTTP 409)
7  rate limited (HTTP 429)
8  network / transport failure
9  server error (HTTP 5xx)
```

```
10 gateway route-hash mismatch (standalone binary only — see §8 and Phase 4.1)
```

Never add new codes without a major version bump. Never reuse a code with a
different meaning.

### P5 — No interactive prompts, ever

- TTY detection is only used to switch _rendering_ (pretty vs JSON). It never
  changes _semantics_.
- Destructive operations require `--yes`. Absent and required ⇒ **hard fail with
  an actionable hint**. Never block on stdin.
- Rationale: a CLI that prompts can't be scripted. The entire value of this CLI
  is being scriptable.

### P6 — Idempotency where the API allows

- **Create commands return `{created: bool, resource}`** where the gateway supports
  find-or-create. `dev bootstrap` relies on this — re-running it on a provisioned
  environment must exit 0 with every mutating step reporting `skipped`.
- **409 conflicts auto-resolve** for create paths in the bootstrap flow by fetching
  the existing resource.
- **Deterministic identifiers** — `dev bootstrap` uses fixed emails and server
  names so re-runs are detectable by name, not by UUID.
- **Dedup-on-re-mint** — when the gateway issues a new resource (like a token)
  that supersedes an existing one, the old one is revoked in the same operation.
  Idempotent ≠ accumulating cruft.

### P7 — One HTTP surface, drift enforced at the network boundary

- **`CliClient.raw<T>(path, init)` is the default HTTP surface.** Path is a
  plain string; the response type `<T>` is declared at the call site from
  the route's expected body. `rawResponse(path, init)` is the sibling for
  callers that need the raw `Response` (cookie/header extraction, binary
  streams, multipart uploads).
- **Route-signature drift is caught at runtime, not at compile time.** Every
  standalone binary embeds `BUILD_ROUTE_HASH` at bun `--define` time and
  calls `GET /api/v1/meta/version` on first use per process. Mismatch ⇒
  exit 10 (`E_GATEWAY_VERSION_MISMATCH`) with a hint pointing at
  `--allow-version-drift`. See §8 and Phase 4.1.
- **Why runtime, not compile-time?** An earlier iteration tried `hc<AppType>()`
  from `hono/client` as the typed surface. Every new command settled on the
  string-path `raw<T>(path)` for ergonomic reasons (multipart bodies,
  dynamic path segments, mixed query/body shapes), and after ~100 call
  sites the typed proxy had zero use. Rather than fight the observed
  preference, the doctrine follows the code: `raw<T>(path)` is primary and
  the type-only `AppType` import has been removed. The `hono` runtime dep
  has been dropped from `package.json` as a consequence.
- **Dev (`tsx` / in-monorepo) drift protection is integration-test-shaped,
  not compile-time-shaped.** `__integration__/bootstrap.test.ts` exercises
  the full noun-graph against a live gateway (`COMMUNE_INTEGRATION=1`)
  and will fail loudly on a route rename. CI runs both the gateway and
  CLI off the same commit, so drift is a cross-PR regression detector,
  not an intra-PR one.
- **Gate against regression.** Deleting `client.rpc` + `hc` + the
  `AppType` import makes any reintroduction a typecheck / dep-install
  failure — that's the lint gate. If a future PR wants a typed client
  back, it has to rewrite this section first (see §11).

### P8 — Separation of concerns: "use" vs "maintain"

Different audiences, different files, different sizes:

- **[README.md](./README.md)** — human quickstart. Install, bootstrap, one message
  send example, exit-code table. Short.
- **[DESIGN.md](./DESIGN.md)** (this file) — first principles, rationale, invariants.
  The north star for future agents. Read this _before_ changing architecture.
- **[CLAUDE.md](./CLAUDE.md)** — maintainer playbook for agents working _on_ the CLI.
  5-step "how to add a command", test patterns, forbidden operations, ownership.
- **[.claude/skills/commune-cli/SKILL.md](../../.claude/skills/commune-cli/SKILL.md)**
  — task recipes for agents _using_ the CLI. Five canonical flows. Points at
  `commune-cli schema --json` for anything beyond the recipes.
- **[ROADMAP.md](./ROADMAP.md)** — checkboxes. What's done, what's next.

Do not collapse these into one file. The schema dump is what shortens them, not
consolidation.

### P9 — The killer feature is `dev bootstrap`

- One command takes a fresh gateway from zero to a fully provisioned e2e
  environment (pre-verified users, cmc\_\* API token, server, channel, profile on
  disk). That's 90% of day-one CLI value.
- Every other command is a leaf case of the same machinery (typed client,
  envelope output, exit codes). Adding a noun should feel routine; adding
  bootstrap-class machinery should feel rare.
- **When in doubt, optimize for the bootstrap path first.** The M-004 token dedup
  fix is a good example: a purely theoretical concern for other commands, but a
  real pollution bug for bootstrap re-runs in CI.

### P10 — Sources of truth, override precedence

Resolve every runtime decision (URL, bearer, profile) through one pipeline with
a fixed precedence, from highest to lowest:

1. Explicit CLI flag (`--token`, `--url`, `--profile`, `--dev-token`)
2. Environment variable (`COMMUNE_TOKEN`, `COMMUNE_API_URL`, `COMMUNE_DEV_BOOTSTRAP_TOKEN`)
3. File on disk:
   - Active profile entry in `.commune-cli/profile.json` (for token/url)
   - `.commune-cli/dev-secret` file written by the gateway on first dev startup (for dev bootstrap token)
4. Hard-coded default (`http://localhost:3000`)

Never let a command invent its own lookup path. Everything routes through
`context.ts` and `profile.ts`.

**Runtime convenience defaults (`--server-id` / `--channel-id`).** The same
layered precedence applies to these two flags, extended with profile-scoped
defaults stored in `.commune-cli/profile.json` under `profiles.<name>.defaults`:

1. Explicit flag (`--server-id` / `--channel-id`)
2. Environment variable (`COMMUNE_SERVER_ID` / `COMMUNE_CHANNEL_ID`)
3. Active profile's `defaults.serverId` / `defaults.channelId`
4. Unresolved ⇒ `E_USAGE` (no hard-coded default — prompting is
   forbidden by P5, so we fail fast with a hint pointing at
   `commune-cli config defaults set`)

The defaults are a separate block from the bootstrap-reserved `bootstrapServerId` /
`bootstrapChannelId` fields — those describe `dev bootstrap` state, and
collapsing the two concepts would break idempotency reasoning (P6). Defaults
are edited via `config defaults set|show|clear`; commands consult them through
`resolveServerId` / `resolveChannelId` in `commands/_helpers.ts`.

`dev bootstrap` mirrors the freshly-created `bootstrapServerId` /
`bootstrapChannelId` into this `defaults` block as a final idempotent
substep (7.5/defaults). This closes the bootstrap-path loop: after one
`dev bootstrap`, leaf commands resolve without `--server-id` /
`--channel-id` flags. Opt out with `--no-set-defaults` to preserve a
previously-set custom default.

---

## 3. Architecture (at a glance)

```
user invocation
     │
     ▼
┌────────────────────────┐
│ src/cli.ts             │  commander wiring, global flags, dispatcher,
│                        │  top-level CliError → envelope → exit code
└────────┬───────────────┘
         ▼
┌────────────────────────┐
│ src/commands/*.ts      │  one file per noun. register(program), withMeta(),
│                        │  runHandler(). Throws CliError, never exits itself.
└────────┬───────────────┘
         ▼
┌────────────────────────┐
│ src/lib/context.ts     │  per-invocation CommandContext. Resolves profile,
│                        │  builds CliClient, passes both to the handler.
└────────┬───────────────┘
         ▼
┌────────────────────────┐      ┌────────────────────────┐
│ src/lib/client.ts      │◀─────│ src/lib/profile.ts     │
│                        │      │                        │
│ raw<T>() / rawResponse │      │ .commune-cli/*,        │
│ + customFetch (bearer, │      │ atomic writes, locks,  │
│ request id, timeout,   │      │ Zod validation, perms. │
│ HTTP→exit-code map,    │      │ THE sole state store.  │
│ route-hash handshake)  │      │                        │
└────────┬───────────────┘      └────────────────────────┘
         │
         ▼
 Commune gateway (HTTP)
```

And three cross-cutting modules that **every command must go through**:

- **`src/lib/output.ts`** — the _only_ writer to stdout or stderr in the entire
  package. Envelope, NDJSON streamer, TTY pretty renderer, progress emitter. If
  any other file calls `process.stdout.write` or `console.*`, it is a bug.
- **`src/lib/errors.ts`** — the `CliError` class + HTTP → exit code map + default
  hints by code. Every failure in the package becomes a `CliError` and flows
  through the top-level dispatcher.
- **`src/lib/schema.ts`** — walks the commander tree into the JSON catalog that
  agents read. **Throws at runtime** if any leaf command lacks a description,
  summary, or example. This is the forcing function.

---

## 4. Invariants (never break these)

If a PR violates any of these, the PR is wrong. Fix the PR; do not relax the
invariant.

| #       | Invariant                                                                                | What it defends                           |
| ------- | ---------------------------------------------------------------------------------------- | ----------------------------------------- |
| **I1**  | No `console.*` or `process.stdout.write` outside `lib/output.ts`.                        | Structured output contract (P2, P3)       |
| **I2**  | No raw `fetch` outside `lib/client.ts`.                                                  | Typed client + uniform error mapping      |
| **I3**  | No `@commune/db` import anywhere in the CLI.                                             | CLI is a pure HTTP client                 |
| **I4**  | No `@commune/gateway` import (type or value). Route drift caught at runtime (P7).        | No gateway runtime in the CLI bundle      |
| **I5**  | Every leaf command has `withMeta({summary, examples, exitCodes})`.                       | Schema walker as forcing function (P1)    |
| **I6**  | Every exit code in a command's `exitCodes` meta must actually be reachable.              | No lying about behavior                   |
| **I7**  | Profile writes go through `writeProfileFile()` (atomic tmp+rename+lock).                 | No corrupted profile on crash / race      |
| **I8**  | Bootstrap steps are idempotent: re-run ⇒ all mutating steps report `skipped`.            | P6, re-runnable CI                        |
| **I9**  | Every command throws `CliError`; never calls `process.exit()` itself.                    | One dispatcher owns exit codes (P4)       |
| **I10** | Destructive ops require `--yes`; absent ⇒ throw `E_USAGE` with a hint.                   | P5, no interactive prompts                |
| **I11** | Output on stdout is valid JSON (or NDJSON) when `--json` is set OR stdout is not a TTY.  | Agent parseability (P2)                   |
| **I12** | Add a command → `commune-cli schema --json` still parses cleanly.                        | Schema walker is the gate                 |
| **I13** | Every `error.nextActions[i].command` resolves to a real leaf command in `buildSchema()`. | Retry advice can't reference nothing (P1) |

---

## 5. How to extend without breaking the principles

The 5-step playbook is in [CLAUDE.md](./CLAUDE.md). Before following it, ask:

1. **Is this command actually needed?** Or would an existing one plus a `jq`
   pipeline suffice? Every command is a forever-maintained surface.
2. **Does the route already exist on the gateway?** If yes, wire it with
   `client.raw<T>(path)`; declare `<T>` from the route's expected response
   shape. If no, the right answer is usually to add the gateway route
   first, not to invent a CLI-only workaround.
3. **Is the output a single value, a list, or a stream?** Single ⇒ `emitSuccess`.
   List/stream ⇒ `writeStream`. Don't invent a fourth shape.
4. **What are the legitimate exit codes?** Write them down first and pick
   hints to match. If the command has more than 6 exit codes, consider
   splitting it.
5. **What's the idempotency story?** If the command creates state, can you
   re-run it safely? If not, document why not in the command file's header
   comment.

If any of those answers is uncomfortable, the command isn't ready.

---

## 6. Testing philosophy

- **Unit tests** cover `lib/*` in isolation. Mock `fetch` via `new CliClient({fetch: ...})`.
  Mock the profile store via `createTempProfileLocation()`. These run in CI on
  every commit.
- **Integration tests** (`__integration__/bootstrap.test.ts`) exercise the full
  state machine against a live gateway. Gated on `COMMUNE_INTEGRATION=1` so
  they don't fire in standard `pnpm test`. **The bootstrap integration test is
  the acceptance test for the entire CLI.** If it passes, the CLI works; if
  it fails, the CLI is broken regardless of how many unit tests are green.
- **Schema walker** is run at every test start (because `schema --json` is
  itself tested). A new command with missing metadata breaks the whole package.
- **Manual live verification** for anything touching auth, profile I/O, or
  bootstrap — unit tests can't tell you CSRF middleware blocked you.

Testing pyramid: unit (fast, many) → integration (slow, one per flow) → live
probe (sanity, before shipping).

- **Performance budget** — `lib/schema-perf.test.ts` asserts that
  `buildSchema()` on the full 45-command tree completes in < 50ms (median of
  3 runs). This catches slow imports or blocking calls introduced during
  command registration. The budget covers the in-process walker only — tsx
  startup (~500ms) is runtime overhead we don't control. Current baseline is
  < 2ms, so the 50ms budget is generous enough to avoid flakiness while still
  catching real regressions.

---

## 7. Non-goals (deliberately out of scope)

Writing these down is as important as writing the goals. Every item here is
something we _considered_ and said no to on purpose.

- **No interactive REPL / wizard mode.** Would violate P5. Use env vars + flags.
- **No cross-gateway features.** The CLI talks to one gateway per invocation
  (except `admin-url` when that ships for admin-gateway). No federation, no
  multi-cluster.
- **No state caching beyond the profile.** No request memoization, no offline
  mode, no "saved queries". The gateway is the source of truth.
- **No auto-update, telemetry, or crash reporting.** Dev tool. If the user wants
  something different, they update the repo and re-run. Standalone binaries
  installed via `install.sh` follow the same rule — there is no self-update
  code in the binary. Re-run the installer to upgrade.
- **No plugin system.** Every command lives in-repo, passes through the schema
  walker, is version-pinned. Plugins mean unreviewed code in an authenticated
  context — trivial supply-chain attack.
- **No "fuzzy" command matching.** Typos throw `E_USAGE`. Commander's
  "did-you-mean" is enough; an edit-distance matcher hides bugs.
- **No cwd-aware config walk for defaults.** `config defaults` is
  profile-scoped, not directory-scoped. A command run from any subdirectory
  of the repo sees the same defaults as at the root — output stays
  deterministic. `.editorconfig`-style discovery was considered and
  rejected because it adds a hidden-state axis agents would need to reason
  about. Use multiple profiles (`--profile`) when you need
  per-context defaults.

---

## 8. Known limits & open questions

Documented so future agents don't rediscover them from scratch.

- **CSRF + JWT bearer — Resolved.** `auth login` extracts the `csrf_token`
  from the login response's `Set-Cookie` and stores it in the profile.
  `CliClient.customFetch` injects both `Cookie: csrf_token=<value>` and
  `X-CSRF-Token: <value>` on POST/PUT/PATCH/DELETE when using JWT auth.
  `cmc_*` tokens remain CSRF-exempt and skip injection. See ROADMAP Phase 3.1.
- **FormData routes.** `server create`, `server patch`, and `file upload`
  use `rawResponse()` with a `FormData` body so fetch auto-sets the
  multipart boundary. Post-P7-doctrine this is no longer a "bypass" — the
  CLI has a single HTTP surface and multipart just sits on it naturally.
- **Binary downloads.** `file get` cannot put raw bytes in the JSON envelope.
  Shipped behavior: the command requires exactly one of `--output <path>`
  (download binary to disk, return a metadata envelope describing the saved
  file) or `--metadata-only` (skip the binary, return the `file` metadata
  envelope). Passing neither is a hard `E_USAGE` — the CLI never writes
  binary content to stdout (I11).
- **CJS/ESM — Resolved (Phase 4.2).** `@commune/utils`, `@commune/types`,
  `@commune/permissions`, and `tools/commune-cli` all declare
  `"type": "module"` in their `package.json`. All source is already ESM
  syntax (no `require()` / `module.exports`); Node-style `__dirname`
  usage in `cli.test.ts` and `scripts/generate-schema.ts` was replaced
  with `fileURLToPath(import.meta.url)`. `moduleResolution: "bundler"`
  in tsconfig still handles in-repo `.ts` imports without extensions,
  and `bun build --compile` produces an identically-sized bundle (155
  modules, ~186ms).
- **Route-hash handshake for standalone binaries.** A compiled CLI embeds
  `BUILD_ROUTE_HASH` and `BUILD_COMMIT` at bun --define time. The first
  HTTP call per process fetches `GET /api/v1/meta/version` (unauth, no
  CSRF) and compares the live hash to the embedded one. Mismatch ⇒
  `CliError(E_GATEWAY_VERSION_MISMATCH, exit 10)` with a hint pointing at
  `--allow-version-drift`. Route-set coverage only — body-schema drift
  inside a stable `(METHOD, PATH)` is surfaced by the live-gateway
  integration tests in `__integration__/`, which CI runs against the same
  commit that built the CLI.
- **WebSocket streams.** The route-hash handshake covers HTTP only.
  `events tail` uses a native WebSocket client (`lib/ws-client.ts`); its
  contract with the gateway is exercised by the same integration harness.
- **Admin gateway.** `admin *` commands hit `:3005`, which is VPN-scoped in
  production and needs a different auth flow. Deferred.
- **`hint` and `nextActions` can diverge.** The envelope carries both
  independently — neither is synthesized from the other (TTY render is
  the one exception, display-only). I13 enforces that every
  `nextAction.command` resolves to a real leaf, but it does NOT enforce
  that the prose `hint` prose-matches the structured action. Divergence is
  rare and intentional (e.g., prose adds stakeholder context a command can't).
  If prose and action drift apart over time, fix the prose — agents trust
  the structured field.

---

## 9. Evolution guardrails

How to tell if a proposed change is making the CLI better or worse:

| Good signals                                             | Bad signals                                                 |
| -------------------------------------------------------- | ----------------------------------------------------------- |
| Shrinks SKILL.md or .claude/skills/\*/SKILL.md           | Grows the maintainer guide without growing the user surface |
| Fewer files call `fetch` / `console.*`                   | New file calls them directly                                |
| `schema --json` gets a new entry cleanly                 | A command needs a special-case in the walker                |
| Error surface gains actionable `hint` fields             | Error surface gains untyped `details` grab-bags             |
| Bootstrap integration test still passes after the change | A new "helper" script is needed to unblock the CI run       |
| Output envelope stays identical shape                    | A command invents a new top-level field                     |
| Unit tests get faster or stay the same                   | New tests require a live gateway                            |

---

## 10. A short list of things that were tried and rejected

Preserved so future agents don't redo the work:

1. **`hc<AppType>()` from `hono/client` as the primary HTTP surface.** Tried
   first (through Phase 3), and the typed proxy had zero call sites once
   ~100 commands had shipped. Multipart bodies, dynamic path segments, and
   mixed query/body shapes all pushed every command to `raw<T>(path)`.
   Retired in the P7 doctrine PR; the `AppType` import and `hono` runtime
   dep were removed as the self-enforcing gate against reintroduction.
   Route drift now surfaces at the network boundary via the
   `BUILD_ROUTE_HASH` handshake (§8) and live-gateway integration tests.
2. **Imperative dev route mount after the main chain.** Rejected because the
   `/api/v1` catch-all `.use("*", authMiddleware)` from sibling modules
   intercepted the request before the dev handler could run. Fixed by mounting
   in the chain _before_ the catch-alls, with a runtime env-gate middleware
   that returns 404 when `DEV_BOOTSTRAP_TOKEN` is unset.
3. **Skipping the gateway dev/users endpoint and writing to Postgres directly.**
   Rejected because it would couple the CLI to `@commune/db` and database
   credentials, breaking I3.
4. **One global `commune-cli --verbose` flag that changes output format.**
   Rejected because TTY detection + `--json` already cover every use case and
   the extra flag creates a combinatorial matrix of outputs to test.
5. **Collapsing SKILL.md, CLAUDE.md, and README.md into one file.** Rejected
   because the audiences and lifecycles are different. The schema dump already
   compresses each of them; consolidation would compress _again_ to no benefit.
6. **Login-then-token-create in the bootstrap state machine.** Rejected because
   `POST /api/v1/tokens` via JWT bearer hits CSRF middleware. The fix was to
   extend the dev endpoint with `createApiToken` for an atomic find-or-create +
   token-mint response.
7. **A pnpm-managed `--dev-token` flag as the primary token-passing mechanism.**
   Rejected (after security review) because argv is visible in `ps aux`. The
   flag still exists but its help text warns, and `COMMUNE_DEV_BOOTSTRAP_TOKEN`
   is the documented path.

---

## 11. When this document is wrong

If you're reading this and a principle no longer matches reality — either the
reality changed, or the document rotted. In either case:

1. **Do not silently "fix" code to match the doc.** Update the doc to match
   reality _in the same PR_ that changes the code.
2. **If a principle is wrong, update the doc and the tests that enforce it.**
   Principles without tests are aspirations. If you relax I1, the lint rule or
   unit test that enforced it must go in the same commit.
3. **If a principle is right but the code drifted, fix the code.** The CLI is
   small enough that drift should be rare and fixable in an hour.

The goal of this document is to make the CLI _maintainable_ by agents for
years. That only works if the north star is still pointing north.
