# commune-cli — Roadmap

Checkbox-tracked plan for the CLI. Ship one phase at a time, keep the
[first principles](./DESIGN.md) intact, and re-verify the bootstrap
integration test after every merge.

Legend: ✅ done · 🟡 in progress · ⬜️ planned · ❄️ deferred (explicit)

---

## Phase 0 — Gateway unblockers ✅

Merged in commit `5a21c11` (feat(commune-cli): add agent + human friendly CLI
with dev bootstrap).

- [x] New module `apps/gateway/src/modules/dev/` with `POST /api/v1/dev/users`
- [x] Env-gated via `DEV_BOOTSTRAP_TOKEN` (runtime check in a pre-validator
      middleware, so the route appears to not exist when unset)
- [x] Constant-time bearer compare with length-padding (no timing oracle)
- [x] CSRF exempt at exact path (`/api/v1/dev/users`, not prefix)
- [x] Route-security policy entry with rationale
- [x] `createApiToken` branch: find-or-create user + mint fresh `cmc_*` token
      atomically (201 on create, 200 on existing)
- [x] Token dedup: revoke existing tokens with the same name on the same user
      before minting
- [x] 17 unit tests covering happy path, auth variants, validation, conflicts,
      createApiToken, find-or-create, INVALID_SCOPE propagation, dedup
- [x] `DEV_BOOTSTRAP_TOKEN` documented in `.env.example`
- [x] `apps/gateway/CLAUDE.md` — Env-Gated Modules section with mounting rules
- [x] **dev route mount in `apps/gateway/src/index.ts`** — landed alongside
      the F063 artifact-metrics changes; `.route("/api/v1", devRoutes)` is
      positioned before the broad `/api/v1` catch-alls so Hono's prefix
      precedence keeps the dev path from being intercepted.

---

## Phase 1 — CLI MVP ✅

Merged in `5a21c11`.

### Package scaffold

- [x] `tools/commune-cli/` as pnpm workspace package (`@commune/cli`, `bin: commune-cli`)
- [x] `tools/*` added to `pnpm-workspace.yaml`
- [x] Root `pnpm commune-cli` script
- [x] `moduleResolution: "bundler"` tsconfig; NOT `"type": "module"` (CJS/ESM quirk)
- [x] `.commune-cli/` in `.gitignore` AND `.dockerignore`

### Core library (`src/lib/`)

- [x] `client.ts` — `hc<AppType>()` wrapper, bearer injection, `x-request-id`
      extraction, timeout, HTTP→exit-code mapping, `raw()`/`rawResponse()` escape hatch
- [x] `profile.ts` — repo-local `.commune-cli/profile.json`, atomic write, `proper-lockfile`,
      0600 perms, 0700 dir, Zod schema validation, gitignore self-test
- [x] `output.ts` — envelope, NDJSON streamer, TTY pretty renderer, progress
      emitter (stderr), the ONLY stdout/stderr writer
- [x] `errors.ts` — `CliError` class, HTTP→exit-code table, default hints
- [x] `bootstrap.ts` — 8-step state machine, NDJSON progress, incremental profile
      writes
- [x] `schema.ts` — commander tree walker, throws on missing metadata
- [x] `context.ts` — per-invocation `CommandContext` construction

### MVP commands (16)

- [x] `auth login/logout/whoami`
- [x] `token create/list/revoke`
- [x] `user create` (dev-mode only, wraps `/api/v1/dev/users`)
- [x] `server create`
- [x] `channel create`
- [x] `message send/list` (list is NDJSON)
- [x] `dev bootstrap/reset/impersonate` (impersonate is a template-only stub)
- [x] `schema` (JSON catalog dump)
- [x] `status` (gateway reachability + auth summary)

### Shared helper extraction

- [x] `packages/utils/src/password.ts` — canonical `getClientPasswordHash()`
- [x] `packages/test-utils/src/factories/user-factory.ts` — now delegates to `@commune/utils/password`

### Docs

- [x] `README.md` — human quickstart
- [x] `CLAUDE.md` — maintainer playbook
- [x] `DESIGN.md` — first principles (this doc's sibling)
- [x] `ROADMAP.md` — you are here
- [x] `.claude/skills/commune-cli/SKILL.md` — task recipes for using the CLI
- [x] `.claude/skills/frontend-test/SKILL.md` — rewritten around `dev bootstrap`
- [x] Root `CLAUDE.md` — commune-cli command row
- [x] Project memory entry `project_commune_cli.md` + MEMORY.md link

### Tests

- [x] 41 unit tests (errors, output, profile, client, schema walker)
- [x] `__integration__/bootstrap.test.ts` gated on `COMMUNE_INTEGRATION=1`
- [x] Typecheck clean (gateway + CLI)
- [x] CLI lint clean (0 warnings after per-package override for FP security advisories)

---

## Phase 2 — Hardening ✅

Addressed the security review (1 High + 4 Medium) plus bugs caught during
end-to-end grounded verification on a live `:3100` gateway. All in `5a21c11`.

### Security review findings

- [x] **H-001** CSRF prefix over-match — tightened from `/api/v1/dev` to
      exact-path `/api/v1/dev/users`
- [x] **M-001** Length-mismatch timing oracle in `isAuthorized` — padded to
      equal length before `timingSafeEqual`, final AND with length comparison
- [x] **M-002** `.commune-cli/` missing from `.dockerignore` — added
- [x] **M-003** `--token` / `--dev-token` argv leak via `ps aux` — help text
      now warns and points at env vars as preferred
- [x] **M-004** Token pollution on idempotent re-runs — dev endpoint now lists
      user's tokens by name and revokes stale ones before minting; dedicated
      unit test asserts the revoke-then-create order

### Bugs caught during grounded verification

- [x] Bootstrap blocked by CSRF middleware on the real gateway (Phase 0 unit
      tests bypassed the full stack)
- [x] Dev route intercepted by `/api/v1` catch-all `authMiddleware` — moved
      from imperative post-chain mount to in-chain mount before catch-alls
- [x] `POST /api/v1/tokens` via JWT bearer blocked by CSRF — replaced with
      atomic `/dev/users + createApiToken` path
- [x] Bootstrap token scopes insufficient to create server/channel — added
      `server:manage`, `channels:manage`, `members:manage`
- [x] Schema walker reported every option as `required: true` — fixed to use
      `o.mandatory` (commander semantics)
- [x] `pnpm commune-cli …` banner broke `jq` pipes — documented `pnpm -s …` everywhere
- [x] `auth whoami` envelope had double-nested `data.data` — unwrap gateway wrapper
- [x] `message list` returned empty — extract `.messages` from `{messages,
hasMore, firstUnreadMessageId}` response
- [x] `status` advertised `exitCodes: [0, 8]` but always exited 0 — narrowed to `[0]`
- [x] 31 FP security-plugin lint warnings — per-package eslint override for
      `tools/commune-cli/**`

### Deferred (explicit, documented rationale)

- [ ] ❄️ **L-001** Diagnostic log at startup reveals DEV_BOOTSTRAP_TOKEN is set
      — intentional operator hint, no token material logged
- [ ] ❄️ **L-002** `devBootstrapToken` held in CliClient instance memory for
      process lifetime — process exits, non-issue until a daemon mode exists
- [ ] ❄️ **L-003** Gitignore self-test is advisory-only — promote to pre-commit
      hook if/when the CLI ships standalone

### Remaining phase 2 polish

- [x] `code-simplifier` pass on the CLI package — partial in `40a2b87`
      (file.ts / server.ts / auth.ts / dev.ts / bootstrap.ts / token.ts
      via shared `lib/client.ts` helpers). Follow-up audit of `message.ts`,
      `status.ts`, `channel.ts`, `user.ts` found no hand-rolled helpers to
      lift — they already use `ctx.client.raw()` idiomatically.
- [x] Unit-test coverage for every command file — `message.test.ts`,
      `status.test.ts`, `channel.test.ts`, `user.test.ts` added alongside
      a small handler-extraction refactor that mirrors the `file.ts` pure-
      function + `register()` split. `WithRequestId<T>` lifted from
      `file.ts` into `lib/client.ts` as a shared export. Baseline: 74
      passing unit tests (was 56), 19 leaf commands unchanged.

---

## Phase 2.5 — Dev-secret auto-discovery ✅

Shipped by a parallel agent alongside the phase 2 polish work. Removes the
biggest remaining onboarding papercut: manual `DEV_BOOTSTRAP_TOKEN` /
`COMMUNE_DEV_BOOTSTRAP_TOKEN` env var synchronization between the gateway
and the CLI shell.

### Gateway side — `apps/gateway/src/platform/dev-secret.ts`

- [x] `resolveDevBootstrapSecret(logger, opts?)` runs once at gateway startup
      from `apps/gateway/src/index.ts` and populates `process.env.DEV_BOOTSTRAP_TOKEN`
      before `modules/dev/routes.ts` evaluates it
- [x] Resolution precedence: `NODE_ENV === "production"` → `undefined` (hard
      short-circuit, never touches disk) → `DEV_BOOTSTRAP_TOKEN` env var if
      set → `.commune-cli/dev-secret` file if present and ≥16 bytes → generate
      256 bits via `crypto.randomBytes(32).toString("base64url")` and persist
- [x] Atomic write: `<file>.<pid>.<ts>.tmp` → `renameSync` so partial writes
      never leave a corrupt file
- [x] Mode 0600 on the file, 0700 on the parent directory
- [x] `findRepoRoot()` walks up from `import.meta.url` looking for
      `pnpm-workspace.yaml` — deterministic across turbo, bun-direct, and
      docker bind-mount launch paths, not `process.cwd()`-dependent
- [x] 6 unit tests covering production short-circuit, env precedence, existing-file
      read, generation + atomic write, regeneration on short file, reuse
- [x] `apps/gateway/CLAUDE.md` → "Env-Gated Modules" section documents the
      mechanism end-to-end

### CLI side — `tools/commune-cli/src/lib/dev-secret.ts`

- [x] `readDevSecretFile(profileDir)` — read-only accessor returning `string |
undefined`, never creates the file
- [x] `DEV_BOOTSTRAP_TOKEN_HINT` constant — single source of truth for the
      error message shown when no token can be resolved, wired into
      `commands/dev.ts`, `commands/user.ts`, `lib/bootstrap.ts`
- [x] `buildContext()` in `lib/context.ts` consults the file lazily per CLI
      invocation — precedence `--dev-token` > `COMMUNE_DEV_BOOTSTRAP_TOKEN`
      env > `.commune-cli/dev-secret` file > `undefined`
- [x] 4 unit tests: ENOENT, valid-file-with-newline, too-short, empty

### Practical impact

The CLI's "one-time setup" block collapses from:

```bash
DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local pnpm --filter @commune/gateway dev
export COMMUNE_DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local
pnpm -s commune-cli dev bootstrap
```

to:

```bash
pnpm dev                         # gateway auto-writes .commune-cli/dev-secret
pnpm -s commune-cli dev bootstrap
```

Override paths still work — `--dev-token <value>` and
`COMMUNE_DEV_BOOTSTRAP_TOKEN` env var still win, matching the gateway side's
precedence so CI and remote-gateway workflows are unchanged.

### Security invariants preserved

- Production short-circuits untouched (`NODE_ENV === "production"` → no file,
  dev routes unmounted unless operator explicitly exports the env var)
- Constant-time bearer comparison in `modules/dev/routes.ts::isAuthorized` is
  unchanged — the file is just a bearer-value source, not a new auth path
- CSRF exemption still at exact-path `/api/v1/dev/users` (phase 2 H-001 fix)
- `.commune-cli/` remains in both `.gitignore` and `.dockerignore`

### Docs refresh (Step 0 of the next-steps plan)

- [x] `ROADMAP.md` — this section
- [x] `.claude/skills/commune-cli/SKILL.md` — drop the manual env-var export
      from "One-time setup", add a zero-env quickstart, refresh "Gotchas"
- [x] `tools/commune-cli/CLAUDE.md` — add `lib/dev-secret.ts` to the module
      map, update the integration-test recipe to reflect the new default

---

## Phase 3 — Surface expansion

One noun per PR. Each PR must: (a) pass the schema walker, (b) add unit
tests, (c) add an integration assertion where mutating, (d) add a recipe to
`SKILL.md`, (e) leave the envelope shape unchanged.

Rough priority order — ship the one that unlocks the most agent value next.

### 3.1 Cookie jar + CSRF header support ✅

Unblocks general-purpose auth flows (`auth login` → `token create` →
everything) currently only reachable via `dev bootstrap`.

- [x] ✅ Store `csrf_token` from login `Set-Cookie` in profile (`csrfToken` field)
- [x] ✅ `CliClient.customFetch` injects `Cookie: csrf_token=<value>` and
      `X-CSRF-Token: <value>` on POST/PUT/PATCH/DELETE with JWT auth
- [x] ✅ `cmc_*` API token requests skip CSRF injection (already exempt)
- [x] ✅ `devBootstrapToken` requests skip CSRF injection
- [x] ✅ Profile schema backward-compatible (`csrfToken` is optional)
- [x] ✅ `auth logout` clears `csrfToken` alongside `token`
- [x] ✅ 19 new unit tests: 9 CSRF injection (csrf.test.ts) + 10 auth helpers + cookie extraction + profile persistence (auth.test.ts). Baseline
      192 → 211.
- [x] ✅ `extractSetCookies` / `extractCookie` exported from auth.ts for testing
- [x] ✅ `DESIGN.md` section 8: CSRF known limit retired
- [ ] ❄️ Full cookie jar with domain/path/expiry — deliberately not implemented;
      only `csrf_token` is needed for the double-submit pattern
- [ ] ❄️ Integration test: `auth login` → `token create` — deferred to grounded
      verification against a live gateway

### 3.2 File commands ✅

Highest-value phase 3 noun — removes the raw-curl artifact upload from the
frontend-test skill. Shipped in this PR.

- [x] `file upload --channel-id --path [--name]` — multipart upload via
      `rawResponse()` (FormData bypasses `hc<AppType>()` type inference)
- [x] `file get <fileId> [--output <path> | --metadata-only]` — binary
      download to disk OR metadata-only envelope; never writes bytes to
      stdout (I11)
- [x] `file delete <fileId> --yes` — destructive op gated on `--yes` (I10)
- [x] Unit tests — 13 tests covering happy paths, `resolveGetMode`
      validation, missing-file E_USAGE, 403/404 error mapping, and
      filesystem round-trip for download
- [x] Integration test — upload → metadata → download → delete chain
      added to `__integration__/bootstrap.test.ts`
- [x] SKILL.md Recipe 6 — "upload an artifact as the agent"

### 3.3 DM commands ✅

All REST, no WS needed, no bootstrap changes, no scope gating.

- [x] `dm create --user-id` → `POST /api/v1/dm/conversations/find-or-create`
      (idempotent 1:1 DM)
- [x] `dm create-group --user-ids <ids,...> [--name]` → `POST /api/v1/dm/conversations`
      (group DM, 1-9 participants)
- [x] `dm list [--limit] [--before]` → `GET /api/v1/dm/conversations`
      (NDJSON stream of conversation previews)
- [x] `dm send --conversation-id --content [--nonce]` → `POST /api/v1/dm/conversations/:id/messages`
      (REST, not WS — simpler for point operations)
- [x] `dm messages --conversation-id [--limit] [--before]` → `GET /api/v1/dm/conversations/:id/messages`
      (NDJSON stream)
- [x] 13 new unit tests. Baseline 146 → 159. Schema walker: 26 → 31.
- [x] Grounded: create 1:1 DM → send message → list messages → list conversations.
- [ ] ❄️ `dm edit` / `dm delete` — gateway REST endpoints exist, trivial
      to add when needed

### 3.4 Role commands ✅

Shipped. Removes the last manual curl from `frontend-test` skill (the
`UPLOAD_ARTIFACTS` grant collapsed into a single `--grant-artifacts`
flag on `dev bootstrap`).

- [x] `role list --server-id` → `GET /api/v1/servers/:serverId/roles`
- [x] `role create --server-id --name [--color] [--permissions]` → `POST /api/v1/servers/:serverId/roles`
- [x] `role patch --role-id [--name] [--color] [--permissions] [--add NAMES] [--remove NAMES]`
      → `GET /api/v1/roles/:roleId` + `PATCH /api/v1/roles/:roleId`. `--add` /
      `--remove` do a read-modify-write with symbolic name resolution via
      `lib/permissions.ts::resolvePermissionNames` (fails closed on unknown names).
- [x] `role assign --server-id --user-id --role-ids <ids,...>` —
      **primary SET verb**. Exposes the gateway's replace-all semantics
      honestly; safe for parallel/scripted workflows.
- [x] `role add --server-id --user-id --role-id <one>` — **convenience
      read-modify-write** wrapper that emits a `warnings` envelope entry
      when the member had existing non-trivial roles (race window is
      non-zero; the warning tells agents to reach for `role assign`
      instead).
- [x] `role permissions --describe <decimal>` — **local-only** catalog
      decode using `@commune/permissions::PERMISSION_CATALOG`. Never
      hits the network, exit codes `[0, 2, 3]`.
- [x] `dev bootstrap --grant-artifacts` — new idempotent step 6.5 that
      finds `@everyone` via `isDefault: true`, computes `current |
VIEW_ARTIFACTS | UPLOAD_ARTIFACTS`, and PATCHes only if the bits
      differ. Re-running reports `step 6.5/grant-artifacts: skipped`.
- [x] `BOOTSTRAP_TOKEN_SCOPES` annotated inline and extended with
      `roles:manage` (unconditional, documented reason — the bootstrap
      token is dev-only and ephemeral, conditional scopes on a flag are
      fragile).
- [x] `tools/commune-cli/src/lib/permissions.ts` — new 4-function helper
      module: `parsePermissionBits`, `formatPermissionBits`,
      `decodePermissions`, `resolvePermissionNames`. Wraps
      `@commune/permissions::PERMISSION_CATALOG_BY_KEY` with
      `hasOwnProperty` name resolution and range-checked bigint parsing
      (0 ≤ x ≤ 2^64-1, mirrors the gateway's `permissionBitmapSchema`).
- [x] 47 new unit tests (23 permissions + 24 role commands). Baseline
      goes from 78 → 125. Schema walker: 19 → 25 leaf commands.
- [x] Grounded verification: ran `dev bootstrap --grant-artifacts`
      against a live gateway; `@everyone` permissions went from
      `6948561` → `15337169`; idempotent re-run reported 6.5 as skipped.
- [x] SKILL.md Recipe 7 (role management) + `frontend-test` skill
      section 2a rewritten to use `--grant-artifacts`.
- [ ] ❄️ `role delete` — exists on the gateway (DELETE /roles/:id) but
      deferred because it isn't on any skill's critical path today.
- [ ] ❄️ `role positions --reorder` — bulk reorder exists on the gateway
      but deferred; the @everyone-at-position-0 invariant makes reorder
      user-facing rather than a CLI convenience.

### 3.5 Webhook commands ✅

All REST, MANAGE_SERVER permission (not scope-gated). Every command takes
`--server-id` because the gateway puts `serverId` in every webhook path.

- [x] `webhook create --server-id --channel-id --name [--type]`
      → `POST /api/v1/servers/:id/webhooks`. Token shown ONCE (cwh\_...).
      Types: generic | alertmanager | grafana | github | gitlab.
- [x] `webhook list --server-id`
      → `GET /api/v1/servers/:id/webhooks`. NDJSON stream.
- [x] `webhook rotate --server-id --webhook-id`
      → `POST /api/v1/servers/:id/webhooks/:wid/regenerate`. New token ONCE.
- [x] `webhook test --server-id --webhook-id`
      → `POST /api/v1/servers/:id/webhooks/:wid/test`. Sends a real message.
- [x] `webhook deliveries --server-id --webhook-id [--limit] [--offset]`
      → `GET /api/v1/servers/:id/webhooks/:wid/deliveries`. Offset pagination.
- [x] 11 new unit tests. Baseline 159 → 170. Schema walker: 31 → 36.
- [ ] ❄️ `webhook update` / `webhook delete` — gateway has both, trivial
      to add when needed
- [x] Grounded verification: all 5 commands verified against a live gateway.
      `webhook create` was initially blocked by a CHECK constraint gap
      (migration 0042 added webhook actors with `actorType: "webhook"` but
      migration 0035's `chk_actor_type` only allowed `('human', 'agent')`).
      Fixed by migration 0048. Create/list/rotate/deliveries all work.
      `webhook test` has a separate pre-existing issue: newly created webhook
      actors lack permission projection entries, causing "Permission
      projection data is unavailable" — a gateway permission-projection
      concern, not a CLI defect.

### 3.6 Events tail (WebSocket) ✅

First WebSocket surface in the CLI. Streams real-time events as NDJSON.

- [x] `ws` package as runtime dep — Bun's native `WebSocket(url)` can't set
      custom headers at upgrade, and the gateway requires `Authorization:
Bearer <cmc_*>` header. `ws` is the only option that works.
- [x] `lib/ws-client.ts` — reconnecting `WsClient` class wrapping `ws`.
      Exponential backoff 1s/2s/4s/8s/16s, max 5 attempts (mirrors web
      client). Close codes 1000 (normal), 1008 (rate limit), 4001 (auth)
      are non-reconnectable; everything else retries.
- [x] `events tail [--channel-id <id>] [--type <types>] [--limit <n>]
[--timeout <ms>]` — single leaf command. Filter flags are CLIENT-SIDE
      (the gateway auto-subscribes all user servers on connect; no explicit
      subscribe message). The command wraps an async generator that yields
      filtered events via `writeAsyncStream` (new output.ts addition).
- [x] Clean SIGINT shutdown via `AbortController` — the async generator
      `return`s on abort; `writeAsyncStream` emits the final `done` envelope
      after the `for await` loop exits (architect recommendation — avoids
      timing issues in generator `finally` blocks).
- [x] `writeAsyncStream<T>(items: AsyncIterable<T>, opts?)` added to
      `lib/output.ts` — mirrors `writeStream` with `for await`, sets the
      precedent for any future streaming commands.
- [x] Gateway change: API-token-bearing WS upgrades (`Authorization:
Bearer <token>`) bypass the Origin header check. Tokens are NOT
      ambient credentials (they must be explicitly placed in the header,
      which the browser WebSocket API cannot do), so no CSRF risk. Cookie-
      based connections still get the full Origin validation. This follows
      OWASP guidance: "If a token is used for authentication, the token
      replaces the need for an Origin check."
- [x] 14 new unit tests (7 matchesFilters + 7 tailEvents async generator
      with mock WsClient). Baseline 132 → 146.
- [x] Grounded verification: spawned `events tail --channel-id --limit 1
--timeout 3000`, sent a message via `commune-cli message send`, tail
      received the `message:new` event envelope within 1s, exit 0.
- [x] SKILL.md Recipe 8 with the self-test pattern (background tail +
      send + wait).
- [ ] ❄️ `--server-id` filter — trivial to add (check event.serverId) but
      deferred; `--channel-id` is more specific and covers the primary use
      case. Events without `serverId` would need a lookup.
- [ ] ❄️ `ws-client.test.ts` with in-process ws server for reconnection
      coverage — deferred to a follow-up PR; the mock-based events.test.ts
      covers the async generator logic, and grounded verification proved
      the real WS chain end-to-end.

### 3.7 Admin commands (hits `:3005`)

- [x] ✅ `--admin-url` flag + `adminUrl` in profile entry, precedence matches P10
- [x] ✅ Admin auth spike — uses API key auth (`adminkey_` prefix) via
      `COMMUNE_ADMIN_API_KEY` env / `--admin-key` flag / profile `adminApiKey` field.
      CSRF bypassed for API key auth (gateway-shared csrf.ts line 40).
- [x] ✅ `admin user list/get/suspend/unsuspend/delete`
- [x] ✅ `admin server list` — `admin server get` blocked (no GET /servers/:id
      endpoint in admin gateway)
- [x] ✅ `admin audit list --server-id --action --actor-id --target-type --limit --before`
      (ROADMAP originally said `--since`; actual API uses cursor pagination via `--before`)
- [x] ✅ `admin settings get/set`
- [x] ✅ Document in README that admin commands fail fast outside the VPN

---

## Phase 4 — Distribution & hygiene

Lower priority than surface expansion. Ship when someone has a concrete reason.

### 4.1 Standalone install ✅

Shipped. Empirical spike confirmed `bun build --compile` produces a working
binary on the current tree in ~216ms (155 modules, 58 MB), so Phase 4.2
(ESM migration) was deferred rather than gated.

- [x] ✅ `bun build --compile --target=bun-<platform>` for 4 targets
      (darwin-arm64, darwin-x64, linux-x64, linux-arm64). Build happens in
      `.github/workflows/commune-cli-release.yml` and is tagged per release
      (tag pattern `commune-cli-v*`).
- [x] ✅ `tools/commune-cli/install.sh` — platform detection via `uname -sm`,
      sha256 verification, install to `${PREFIX:-$HOME/.local}/bin/commune-cli`.
      One-liner: `curl -fsSL <raw-url>/install.sh | sh`. No self-update in the
      installed binary (DESIGN §7 non-goal).
- [x] ✅ Gateway `GET /api/v1/meta/version` endpoint — unauth JSON
      handshake for standalone binaries. Serves `{commune, routeHash, gitCommit}`.
      Policy entry added to `route-security.ts`.
- [x] ✅ `computeRouteHash(app)` in `apps/gateway/src/meta/route-hash.ts` —
      stable sha256 of sorted (METHOD, PATH) pairs, sliced to 16 hex chars.
      Middleware catch-alls filtered out. 8 unit tests cover determinism,
      order-insensitivity, and drift sensitivity.
- [x] ✅ CLI side: `tools/commune-cli/src/lib/client.ts::ensureGatewayCompatible()`
      runs at most once per process, compares live hash to embedded
      `BUILD_ROUTE_HASH`, throws `E_GATEWAY_VERSION_MISMATCH` (exit 10) on
      mismatch unless `--allow-version-drift` / `COMMUNE_ALLOW_VERSION_DRIFT=1`.
- [x] ✅ Standalone profile path: `resolveProfileLocation()` with 4-tier
      precedence — flag, env, monorepo walk, XDG fallback
      (`~/.config/commune-cli/`). 9 unit tests. `doctor` surfaces the
      active tier.
- [x] ✅ Post-install smoke in CI: `./commune-cli schema --json | jq '.data.commands | length'`
      asserts ≥50.
- [x] ✅ Schema walker: 50 leaf commands unchanged. Globals (`--profile-dir`,
      `--allow-version-drift`) parse cleanly through `schema --json`.

### 4.1b Homebrew tap (deferred)

- [ ] ⬜️ `homebrew-commune-cli` repo with formula auto-updated on release
- [ ] ⬜️ Document `brew tap <org>/commune-cli && brew install commune-cli`

### 4.2 ESM migration for `@commune/utils` ✅

- [x] ✅ `"type": "module"` added to `packages/utils/package.json`,
      `packages/types/package.json`, `packages/permissions/package.json`,
      and `tools/commune-cli/package.json`. All four already contained
      pure ESM syntax (no `require()` / `module.exports`) so no code
      rewrite was needed — only the `package.json` flag.
- [x] ✅ `__dirname` replaced with `fileURLToPath(import.meta.url)` in
      `tools/commune-cli/src/cli.test.ts` and the `typeof __dirname`
      fallback removed from `tools/commune-cli/scripts/generate-schema.ts`.
- [x] ✅ Verified `hc<AppType>()` + commander + zod imports still work:
      560 CLI tests pass, `bun build --compile` still produces a working
      binary (155 modules, ~186ms, identical shape) that responds
      `exit=0` to `status` against a live gateway.
- [x] ✅ Full suite: 560 CLI + 998 gateway + 29 admin-gateway + 119
      gateway-shared + 21 permissions + 14 utils = **1741 tests green**.
      Typecheck + lint clean monorepo-wide.
- [x] ✅ DESIGN.md §8 CJS/ESM note retired.

### 4.3 Schema catalog as a published artifact ✅

- [x] ✅ `pnpm --filter @commune/cli schema:generate` → committed to
      `docs/commune-cli-schema.json` (1611 lines, 47 commands, pretty-printed).
      Uses `scripts/generate-schema.ts` which calls the library directly
      (no CLI process overhead, no envelope wrapper).
- [x] ✅ SKILL.md updated to reference `docs/commune-cli-schema.json` as
      the read-only fallback when the CLI isn't invokable locally.

### 4.4 Telemetry opt-in (maybe)

- [ ] ❄️ Deliberately deferred. Any telemetry would need to be (a) opt-in,
      (b) local-only by default, (c) structured JSON to stderr. Non-goal
      until there's a real debugging need.

### 4.5 Shell completion ✅

- [x] ✅ `commune-cli completion bash` / `zsh` / `fish` — generates a shell
      completion script to stdout. Scripts are generated dynamically by
      walking the commander tree, so they stay in sync with the actual
      commands. Install via `eval "$(commune-cli completion bash)"`.
- [x] ✅ `lib/completion.ts` — pure functions: `collectCompletionData()` tree
      walker, `generateBash()` / `generateZsh()` / `generateFish()` script
      generators. No new dependencies.
- [x] ✅ `writeRaw()` in `lib/output.ts` — raw text output for shell scripts
      (deliberate I11 exception: completion scripts must be source-able).
- [x] ✅ 36 new tests (27 lib/completion.test.ts + 5 commands/completion.test.ts + 4 via exit-code-coverage meta-test). Baseline 469 → 505. Schema
      walker: 46 → 47 leaf commands.
- [x] ✅ Grounded verification: all three shells generate valid scripts with
      correct command names, subcommands, options, and descriptions.

### 4.6 Pre-commit hook for `.commune-cli/` gitignore

- [ ] ⬜️ Husky pre-commit hook greps the staged tree for `.commune-cli/` and
      blocks the commit if anything slipped in

---

## Phase 5 — Observability and DX polish ✅

### 5.1 Verbose error diagnostics ✅

- [x] ✅ `--debug` flag — emits `debug:request` and `debug:response`
      NDJSON envelopes to stderr on every HTTP request. Includes method,
      URL, redacted headers (Authorization, Cookie, X-CSRF-Token, Set-Cookie
      all redacted), body preview (first 200 chars), status, and timing.
- [x] ✅ `--trace` flag — everything `--debug` does, plus full request body
      and response body (first 2000 chars). `--trace` implies `--debug`.
- [x] ✅ Security hardened: Authorization fully redacted for JWT/devBootstrap
      tokens, `cmc_<redacted>` for API tokens. Cookie values redacted.
      Set-Cookie values redacted (preserves attributes). Passed security review.
- [x] ✅ 18 new unit tests (12 debug/trace + 3 security redaction + 3 format).
      Baseline 213 → 231. Schema walker: 45 commands unchanged.

### 5.2 Performance budget for `commune-cli schema` ✅

- [x] ✅ In-process `buildSchema()` budget: < 50ms (median of 3 runs).
      Measured cold-start end-to-end at ~520ms (dominated by tsx startup);
      in-process walker time is < 2ms on the current 45-command tree.
- [x] ✅ CI check: `lib/schema-perf.test.ts` — builds the full commander
      tree, measures `buildSchema()` wall-clock time, asserts median of 3
      iterations completes in < 50ms. Fails CI if a slow import or
      blocking call regresses the walker.
- [x] ✅ Also validates walker still reports 45 leaf commands (structural
      guard alongside the performance gate).
- [x] ✅ DESIGN.md updated with performance budget note (section 6).

### 5.3 Error code coverage sweep ✅

- [x] ✅ Handler extraction: `token.ts`, `server.ts`, `auth.ts` handlers
      exported as pure functions for unit testing; `dev.ts` `runResetState`
      exported
- [x] ✅ Exit code gap analysis: inventoried all 45 commands × declared exit
      codes (268 total slots), identified 131 missing coverage slots
- [x] ✅ 212 new unit tests across 15 test files (231 → 443 total). Every
      leaf command's declared exit codes now have at least one test exercising
      each code path (HTTP error mocks, E_NETWORK fetch failures, handler-
      level E_USAGE validation, E_GENERIC edge cases)
- [x] ✅ New test files: `token.test.ts`, `server.test.ts`, `dev.test.ts`,
      `lib/exit-code-coverage.test.ts`
- [x] ✅ Meta-test (`lib/exit-code-coverage.test.ts`): walks the commander
      tree, collects declared exitCodes per command, validates a coverage
      registry. Adding a new exit code to withMeta without a test + registry
      entry fails CI. Also checks for stale registry entries.
- [x] ✅ Bug fix: `auth login` withMeta now declares exit code 1 (E_GENERIC
      for missing access_token cookie) — previously undeclared but reachable
- [x] ✅ Schema walker: 45 commands unchanged. Typecheck + lint clean.

### 5.5 Profile-scoped `--server-id` / `--channel-id` defaults ✅

Removes the repeated `--channel-id "$CHANNEL"` typing for humans and lets
agents pin a working channel for a session without re-reading the profile
file on every call.

- [x] ✅ `profileEntrySchema` gains optional `defaults: { serverId?, channelId? }`
      block. Additive, backward-compatible — profiles without the block
      still parse unchanged.
- [x] ✅ `buildContext()` surfaces `ctx.defaults` from the loaded profile
      entry — single derivation point.
- [x] ✅ `resolveServerId` / `resolveChannelId` / `resolveChannelIdOptional`
      helpers in `commands/_helpers.ts` implement the extended P10
      precedence: flag > `COMMUNE_SERVER_ID` / `COMMUNE_CHANNEL_ID` env >
      profile default > throw `E_USAGE` (or return `undefined` for the
      optional variant).
- [x] ✅ `config defaults set|show|clear` — new command surface for
      editing the block without hand-editing JSON. No HTTP, local profile
      I/O only. Uses `writeProfileFile()` so writes stay atomic (I7).
- [x] ✅ `requiredOption("--server-id"|"--channel-id")` replaced with
      `option(…)` + resolver in: `message send/list`, `channel create`,
      `role list/create/assign/add`, `file upload`, `webhook
create/list/rotate/test/deliveries`, `events tail`.
- [x] ✅ Help text on each affected flag explicitly calls out the fallback
      chain.
- [x] ✅ `doctor` grows a 7th check: "defaults" (warn when unset, pass when
      at least one is set, reports the resolved value — no HTTP
      validation in MVP).
- [x] ✅ DESIGN.md section P10 extended; section 7 non-goals adds
      "no cwd-walk for defaults" so future agents don't reopen the
      question.
- [x] ✅ 37 new unit tests (3 profile schema + 13 resolver + 17 config
      handlers + 4 doctor checkDefaults). Baseline 507 → 544. Schema
      walker: 47 → 50 leaf commands. Exit-code-coverage registry updated.
- [x] ✅ `docs/commune-cli-schema.json` regenerated.
- [x] ✅ `README.md` + `.claude/skills/commune-cli/SKILL.md` (Recipe 14)
      updated with the sticky-defaults workflow.

### 5.6 `dev bootstrap --set-defaults` (auto-mirror defaults) ✅

Closes the defaults loop (follow-up to 5.5). `dev bootstrap` now mirrors
`bootstrapServerId` / `bootstrapChannelId` into the profile's runtime
`defaults` block so leaf commands resolve without `--server-id` /
`--channel-id` flags. After one bootstrap, `message send --content "hi"`
just works.

- [x] ✅ `BootstrapOptions.setDefaults?: boolean` — default ON when
      undefined; set to `false` by `--no-set-defaults`.
- [x] ✅ Sub-step **7.5/defaults** folded into step 7's single
      `saveProfile` call (one lock + one read + one write instead of two).
      The 7.5 progress event still fires on stderr, deriving its
      `ok`/`skipped` status from the captured pre-write state so
      idempotent re-runs surface truthfully (I8).
- [x] ✅ `BootstrapResult.defaultsMirrored: boolean` surfaces the outcome
      for tests and downstream callers.
- [x] ✅ `dev bootstrap --no-set-defaults` opt-out flag in
      `src/commands/dev.ts`. Commander turns it into
      `opts.setDefaults === false`; default (undefined) means ON.
- [x] ✅ Integration assertions in `__integration__/bootstrap.test.ts`:
      first run populates `profile.defaults` + `defaultsMirrored: true`;
      idempotent re-run reports `7.5` in `skippedSteps` +
      `defaultsMirrored: false`; a dedicated case exercises
      `setDefaults: false` leaving a pre-existing custom default intact.
- [x] ✅ Fixed pre-existing integration test bitrot caught during this
      work: `dm messages` list shape (`{messages: [...]}`, not a bare
      array); file upload gated on local S3 availability to avoid red
      tests when MinIO isn't running; corrected stale
      `skippedSteps ⊇ [7, 8]` assertion (7 and 8 are unconditional).
      Swapped `cli.test.ts`'s missing-required-option probe from
      `role list` (now resolver-backed) to `auth login` (still uses
      `requiredOption`) so the test stays hermetic after profile
      defaults are populated.
- [x] ✅ Docs: DESIGN.md §2 P10 extended, SKILL.md Recipe 14 + Recipe 1/2
      note, README.md quickstart drops the `--channel-id` flag,
      `docs/commune-cli-schema.json` regenerated with the new
      `--no-set-defaults` option.

### 5.4 `commune-cli doctor` ✅

- [x] ✅ `doctor` — runs 6 independent health checks: profile valid, token
      present (masked in output), gateway reachable (with latency), auth valid
      (`GET /users/@me`), dev-bootstrap-token resolved, `.commune-cli/` in
      `.gitignore`. Single JSON envelope with per-check pass/warn/fail status
      and a summary. Exit code 0 if all pass/warn, 1 if any fail.
- [x] ✅ No new dependencies. Reuses `profile.ts` (readProfileFile, checkGitignore),
      `client.ts` (raw), `dev-secret.ts` (readDevSecretFile via context.ts).
- [x] ✅ 25 new unit tests. Baseline 444 → 469. Schema walker: 45 → 46.
- [x] ✅ Grounded verification: ran `commune-cli doctor --json` against a
      live gateway — all 6 checks pass, token properly masked.
- [x] ✅ SKILL.md Recipe 12 (diagnostic health checks).

---

## Phase 6.0 — Structured agent-retry envelope ✅

Additive evolution of the failure envelope: every `CliError` may now carry
an `error.nextActions: Array<{command, args?, docsRef?}>` field alongside
the prose `hint`. Machine-readable retry targets let agents compose
retries without parsing strings — pure DESIGN P1 enactment. No version
bump, no v2 envelope — strictly additive, so existing consumers are
untouched.

- [x] ✅ `CliNextAction` type in `src/lib/errors.ts`; `CliErrorOptions.nextActions?` wired through the constructor.
- [x] ✅ `DEFAULT_NEXT_ACTIONS_BY_CODE` — seeded for `E_AUTH` → `auth login`, `E_NETWORK` → `doctor`, `E_GATEWAY_VERSION_MISMATCH` → `--allow-version-drift`.
- [x] ✅ `ErrorEnvelope.error.nextActions?` added in `src/lib/output.ts`. Writer populates from `cli.nextActions ?? DEFAULT_NEXT_ACTIONS_BY_CODE[code]`, omits when empty.
- [x] ✅ TTY pretty-renderer synthesizes a `try: <command>` line from `nextActions[0]` when `hint` is absent — display-only, envelope JSON stays faithful (I11).
- [x] ✅ Per-site seeds at 5 throw sites: `lib/bootstrap.ts` (missing dev-bootstrap token), `commands/dev.ts` (same, top-level), `commands/file.ts` (resolveGetMode × 2 + file delete without --yes).
- [x] ✅ **Invariant I13** — meta-test in `src/lib/next-actions-coverage.test.ts` walks every `DEFAULT_NEXT_ACTIONS_BY_CODE` entry + per-site registry, asserts each `nextAction.command` resolves to a real leaf command via `buildSchema()`. Bare `commune-cli` sentinel (retry-with-different-flags) tolerated.
- [x] ✅ **Schema-walker envelope exposure** — `CliSchema` gains a top-level `envelope` key describing success/failure/stream/nextAction field shapes. Agents discover the new field from `schema --json` directly, closing the P1 discovery gap.
- [x] ✅ `docs/commune-cli-schema.json` regenerated with the new envelope block (50 commands unchanged).
- [x] ✅ DESIGN.md §2 P1 + §4 I13 + §8 known-limit row; CLAUDE.md 5-step playbook gains step 4b.
- [x] ✅ 16 new unit tests. Baseline 560 → 576. Schema walker: 50 commands unchanged.
- [ ] ❄️ Exhaustive per-site coverage across the remaining ~25 CliError throws — first pass seeds the obvious retries; rest is incremental.
- [ ] ❄️ Snapshot-test pin of envelope shape — deliberately deferred; user picked additive-only, no pin.

Unblocks future work: candidate D (runbooks) and E (op log) can both consume
`nextActions` as their primitive. A runbook step's "on failure, try X" is
trivially implemented as `nextActions[0]`. An op-log replay entry is a
pre-computed `nextAction`.

---

## Phase 7.0 — Tier 1 gateway surface expansion ✅

Closes the biggest agent-facing gaps between the gateway's ~140 REST routes
and commune-cli's coverage: artifacts, agent memory, agent context, agent
activity, threads, and per-channel read-state. Schema walker: 50 → 76 leaf
commands. Strictly uses the typed `CliClient.raw()` pattern — no new `fetch`
surface.

### Nouns shipped

- **`artifact *`** (11 leaves): `create`, `list`, `get`, `save`, `versions`,
  `version-get`, `restore`, `lock`, `unlock`, `delete`, `render`.
  - `render` requires `--output <path>` OR `--metadata-only` (I11 — content
    never hits stdout). HTML artifacts save as `text/html`; other types
    extract `value.content` before writing.
  - `save` supports `--base-version <iso>` (optimistic concurrency → 409
    VERSION_CONFLICT) and `--save-nonce <uuid>` (retry-idempotent via F063).
  - `lock` / `unlock` are explicit complements — `unlock --yes` gates on I10.
- **`agent memory {list,get,set,delete}`** + **`agent context`** +
  **`agent activity`** (6 leaves). Memory set takes `--value <json>` or
  `--value-file <path>`; invalid JSON → E_VALIDATION. All memory routes
  require an agent-typed bearer (gateway returns NOT_AN_AGENT 403 for human
  JWTs — mapped to E_AUTH exit 4).
- **`thread {create,get,messages,reply,patch-reply,delete-reply}`** (6
  leaves). Reply-level PATCH/DELETE goes through the generic
  `/messages/:messageId` endpoints (thread replies are regular messages);
  the `--thread-id` flag is kept for command-level clarity but isn't in the URL.
- **`read-state {get,mark,unread}`** (3 leaves). `mark` accepts
  `--up-to-message-id` or marks the whole channel read; `unread` streams
  per-channel counts as NDJSON.

### Bug caught + fixed: runHandler dropped opts for commands with positional arguments

Commander v14 invokes action callbacks as `(positional1, …, options,
command)`. The existing `runHandler` declared its handler as `(opts: O)` —
for commands with `.argument()` (e.g. `file delete <fileId> --yes`), the
first callback arg was the positional _string_, not the options object. So
`opts.yes` was undefined and the destructive-op guard ALWAYS fired, even
with `--yes` set. Fixed centrally in `commands/_helpers.ts::runHandler`:
options now always come from `cmd.opts()`, positional args remain accessible
via `cmd.args[i]`.

Side effect: `file delete --yes` now actually deletes; `token revoke` and
other `.argument()` commands keep working (they already used `cmd.args[0]`
for the positional and never relied on their `_opts`).

### Envelope-unwrap helper

Agent / artifact / read-state routes return the result envelope
`{ok: true, value: T}`. Each new noun declares a local `unwrapResult<T>()`
helper. If this pattern grows past three nouns, lift the helper into
`lib/client.ts`; for now, in-file duplication is cheaper than a shared
module.

### Tests

- 78 new unit tests across 4 test files (`agent.test.ts`, `artifact.test.ts`,
  `thread.test.ts`, `read-state.test.ts`). Baseline 576 → 655 total.
- Meta-tests updated: `exit-code-coverage.test.ts` registry has 26 new
  entries; leaf-count assertion bumped 50 → 76.
  `next-actions-coverage.test.ts` PER_SITE_COMMANDS gained 5 new retry
  targets (`agent memory delete`, `artifact render/unlock/delete`,
  `thread delete-reply`).

### Grounded verification

Every new noun was run against a live gateway on `localhost:3000`:

- `artifact create → get → save → versions → version-get → render → lock → unlock → delete` — full round-trip green.
- `thread create → get → reply → messages → patch-reply → delete-reply` — full round-trip green.
- `agent context`, `agent activity` — returned channel metadata + message counts.
- `agent memory list/get/set/delete` — reaches the gateway; returns
  403 NOT_AN_AGENT against a bootstrap (human) user, as expected.
- `read-state get → mark → unread` — full round-trip green.

### Out of scope (deferred — see Tier 2 gap analysis in WHATS_NEW)

- Server CRUD beyond `create` (list/get/update/delete/leave).
- Channel CRUD beyond `create`.
- Message edit/delete (generic, not thread-scoped) + reactions.
- Invites (preview + join), search, presence, voice, soundboard, pins,
  feedback, avatars.
- Agent profiles / bindings / global status / activity feeds (F060 surface).
- Admin user mutations, feedback admin surface.

---

## Invariants to maintain across ALL phases

Copied from [DESIGN.md](./DESIGN.md) section 4 because they apply forever:

- [x] I1 — No `console.*` outside `lib/output.ts`
- [x] I2 — No raw `fetch` outside `lib/client.ts`
- [x] I3 — No `@commune/db` import
- [x] I4 — Type-only import of `AppType`
- [x] I5 — Every leaf command has `withMeta()`
- [x] I6 — Every declared exit code is reachable
- [x] I7 — Profile writes are atomic + locked
- [x] I8 — Bootstrap is idempotent
- [x] I9 — Commands throw `CliError`, never `process.exit()`
- [x] I10 — Destructive ops require `--yes`
- [x] I11 — stdout is valid JSON / NDJSON when piped
- [x] I12 — `schema --json` parses cleanly after every change
- [x] I13 — `error.nextActions[i].command` resolves to a real leaf command

Any PR that breaks one of these is rejected regardless of the feature it adds.

---

## How to pick the next task

1. Check the **🚧 BLOCKING** item in Phase 0 — if it's still there, land it first.
2. If Phase 2 polish (`code-simplifier` pass) hasn't run, do that next — it's
   low effort and compounds future work.
3. Between Phase 3 nouns, prefer the one that removes the most curl from the
   most skills. Right now that's **3.1 Cookie jar + CSRF** (unblocks real
   `auth login` workflows) or **3.2 File commands** (removes curl from the
   frontend-test artifact scenario). Either is defensible as the next PR.
4. Before starting: run the full baseline (`pnpm --filter @commune/cli test
&& pnpm --filter @commune/cli exec tsc --noEmit && pnpm --filter @commune/cli lint`)
   and spin up a local gateway with `DEV_BOOTSTRAP_TOKEN=dev-bootstrap-local`
   to verify the existing bootstrap loop still works end-to-end. If it
   doesn't, fix that first.
5. Ship one PR per checkbox group (not per checkbox). Each PR gets a recipe
   in SKILL.md and updates the corresponding phase in this file.
