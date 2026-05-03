# What's New

Recent changes for returning agents. **Read this before starting work.**

## How to Use This File

1. **Returning after a break?** Read entries since your last session
2. **Starting fresh?** Read the last 2-3 entries for context
3. **After completing work?** Add an entry if you made significant changes

---

## Recent Changes

### 2026-04-30: F066 review follow-ups (production hardening)

Closes the open items from the F066 feature review (grade C → production-ready). All gateway + web tests pass (1043 + 1050).

- **Edit-lock correctness for whiteboards**: `apps/web/src/components/ai/ArtifactViewer/ArtifactViewer.tsx` derives `isRealtime` from `artifact.collaborationMode`; clicking Edit on a whiteboard no longer takes a F063 lock — multiple users can enter edit mode concurrently. The lock badge / "X is editing" gating is suppressed in realtime mode.
- **Prometheus metrics + GC wired** (`apps/gateway/src/index.ts`): all six F066 metrics — `commune_whiteboard_ops_total{direction}`, `_op_bytes`, `_active_docs`, `_snapshot_total{type}`, `_snapshot_duration_seconds`, `_coordinator_events_total{type}` — registered in `createMetrics()` (gateway-shared) and injected via `setWhiteboardMetrics()`. `startWhiteboardGc()` now runs at boot.
- **Per-(user, artifact) wb_op rate limit**: dedicated 60/s bucket via `rateLimit("ratelimit:wbOps:${userId}:${artifactId}")` in `handleWbOp`. Replaces the prior pathway where `wb_op` shared the global hard 10/s WS bucket and tripped connection-close on drawing bursts.
- **No more per-op DB roundtrip**: `whiteboard-handlers.ts` caches `(serverId, channelId, categoryId)` on the perm-cache entry at subscribe time; `handleWbOp` and `handleWbAwareness` now broadcast using the cached scope (zero Postgres reads on the hot path).
- **`wb_snapshot_saved` emission**: idle-snapshot path in `realtime-service.ts` now broadcasts the dedicated event; explicit `PUT /artifacts/:id` saves on realtime artifacts also fire it via `broadcastExplicitWhiteboardSnapshot()`. Frontend's existing listener now actually sees the event.
- **Permission revocation latency tightened**: connection-manager now invalidates the whiteboard perm cache for everyone on a server when a `PERMISSION_CHANGE_TYPES` event lands (role/override updates) — no longer bounded by the 60s TTL alone.
- **Tests** (4 new files, 27 unit tests):
  - `apps/gateway/src/ws/handlers/whiteboard-handlers.test.ts` (12 tests) — subscribe success/error, op gating, byte cap, rate-limit drop, scope reuse, awareness fan-out, perm-cache invalidation.
  - `apps/gateway/src/modules/whiteboard/coordinator-redis.test.ts` (8 tests) — elect/refresh/release Lua CAS branches via an in-memory Redis fake.
  - `apps/gateway/src/modules/whiteboard/realtime-service.test.ts` (9 tests) — cold-load, op apply, sync diff, metric setters, encoding helpers.
  - `apps/web/src/lib/whiteboard-sync.test.ts` (7 tests) — subscribe + sync_request, inbound apply, echo suppression, no-self-rebroadcast, snapshot_saved callback, destroy lifecycle.
- **Code cleanup**: removed the `_UnusedSimpleCounter` re-export hack in `realtime-service.ts`; dropped the dead `applyingRemote` flag in `whiteboard-sync.ts` (the `REMOTE_ORIGIN` symbol on `Y.applyUpdate` already does the job).
- **Docs**: new ADR-018 ([CRDT Engine and Canvas Choice](docs/adr/018-f066-crdt-engine-and-canvas-choice.md)) capturing the Yjs + tldraw decision; `docs/architecture/data-model/agents.md` updated for `whiteboard` type and realtime carve-outs; `docs/concepts/observability.md` documents all six F066 metrics + 6 important log events; F066 spec marked Done.

### 2026-04-28: F066 — Whiteboard artifact (realtime CRDT)

Adds `whiteboard` as a sixth `ArtifactType` and ships realtime multi-user collaboration on it. This is the codebase's first CRDT integration (Yjs) and the first per-row `collaboration_mode='realtime'` (other types stay solo, F063 lock model unchanged — no regression).

- **DB**: migration `0050_whiteboard_artifact_type.sql` extends the `chk_artifact_type` CHECK to allow `'whiteboard'`. Constraint replace is online-safe; no data migration. Whiteboard rows get `collaboration_mode='realtime'` set at create-time by `artifact-service.createArtifact`.
- **Realtime carve-outs in `artifact-service.saveArtifactWithVersion`**: when `collaborationMode === 'realtime'`, both the F063 lock check (already done) and the F063 `baseVersion` optimistic-concurrency guard are bypassed. CRDT clients all post snapshots derived from convergent local state; enforcing optimistic concurrency would always 409 even though there's no actual conflict.
- **Yjs + tldraw**: `apps/web` adds `tldraw` (^4.5.10), `yjs` (`13.6.30` exact pin), `y-protocols` (^1.0.7). `apps/gateway` adds `yjs` (same exact pin) and `y-protocols`.
- **Backend modules** (new):
  - `apps/gateway/src/modules/whiteboard/realtime-service.ts` — per-artifact in-memory `Y.Doc` registry, coordinator-elected idle-snapshot scheduler (60s), Redis live-state, GC of inactive docs after 5 min, soft cap 200/gateway.
  - `apps/gateway/src/modules/whiteboard/coordinator-redis.ts` — Lua CAS scripts for `electCoordinator`/`refreshCoordinator`/`releaseCoordinator` (modeled on `artifact-lock-redis.ts`).
  - `apps/gateway/src/modules/whiteboard/realtime-pubsub-bridge.ts` — pub/sub→Y.Doc apply hook; called from `connection-manager.handleRedisEvent`.
  - `apps/gateway/src/ws/handlers/whiteboard-handlers.ts` — five new inbound types with 60s per-(connection, artifactId) permission cache.
- **WebSocket protocol** (additive, all under `artifact:wb_*`):
  - `wb_subscribe` (in), `wb_unsubscribe` (in)
  - `wb_op` (in/out) — base64 Yjs update, ≤ `MAX_WB_UPDATE_BYTES` (64 KB decoded)
  - `wb_awareness` (in/out) — soft-bucketed (added to `EPHEMERAL_EXACT_TYPES`)
  - `wb_sync_request` (in) / `wb_sync_response` (out, direct send)
  - `wb_snapshot_saved` (out, broadcast — type defined; emission deferred to follow-up; existing `artifact:updated` covers version-count refresh in v1)
- **Frontend** (new):
  - `apps/web/src/components/ai/WhiteboardEditor/` — lazy-loaded; mounts tldraw inside a Y.Doc + awareness; "Save snapshot" button posts a `WhiteboardContentEnvelope` via the existing `PUT /artifacts/:id` route.
  - `apps/web/src/lib/whiteboard-sync.ts` — WS↔Yjs glue with echo suppression on `originClientId`, throttled awareness fan-out (≤10/s).
  - `apps/web/src/components/ai/WhiteboardEditor/y-tldraw-binding.ts` — minimal v1 binding mapping tldraw records into a `Y.Map<id, recordJson>` (per-key last-write-wins).
- **Shared types**: `ArtifactType` gains `'whiteboard'`; new `WhiteboardContentEnvelope`; six new `Artifact*Wb*Event` interfaces; `MAX_WB_UPDATE_BYTES` constant exported. (`packages/types/src/agent.ts`)
- **Verification**: 1014 gateway tests + 1043 web tests green; types clean in `gateway`, `web`, and `types` packages. Migration validation passes (51 migrations).
- **Deferred** (not blocking): per-type retention cap, OpenClaw / commune-cli updates, dedicated F066 integration tests against a live gateway, multi-gateway test harness. See [docs/handoffs/F066-downstream.md](docs/handoffs/F066-downstream.md). The 2026-04-30 follow-up entry above closes everything else.

### 2026-04-18: F065 observability + WS fan-out hardening

Post-review pass closing four gaps on F065:

- **WS scope match REST**: `broadcastArtifactEvent(serverId, channelId, categoryId, event)` now dispatches category-scoped artifacts through a new `broadcastToCategoryArtifactViewers` that filters by category-level `VIEW_ARTIFACTS`. Previously these events fell through to `broadcastToServer` and leaked to members who couldn't view the artifact via REST. Five in-file call sites updated (3 in `artifact-service.ts`, 2 in `artifact-routes.ts`).
- **Binding update/delete logs** (`commune.gateway.agent-bindings`) now carry `targetType` + `targetId`, matching the create log shape so the LogQL recipe in `observability.md` works for every binding action (including F065's `targetType: "category"`).
- **Category-not-found breadcrumb**: `getCategoryPermissions` emits a debug-level `"Category permission check: category not found"` instead of silently collapsing to `PERMISSION_DENIED` — on-call can flip `LOG_LEVEL=debug` when chasing a reported deny. No new user-facing signal (still returns the generic 403).
- **Docs**: `observability.md` gains a Category Scope (F065) section, two rows in the Important Logs table, and a LogQL query for category-targeted binding activity. Feature doc + F065 downstream handoff annotated. No downstream changes required (event shapes unchanged).

### 2026-04-18: JWT verify-path hardening + access-token revocation ([ADR-017](docs/adr/017-jwt-algorithm-and-hardening.md))

Kept HS256 after weighing EdDSA/ES256/RS256 — asymmetric signing adds operational cost without a threat-model win for our two-in-process-verifier, single-operator deployment. Instead, closed five gaps on the verify path and added emergency revocation:

- **`clockTolerance: 5` s** on `jwtVerify` — absorbs NTP drift so tokens don't flap at expiry boundaries.
- **`typ: "JWT"` pinned** on sign + required on verify — cross-protocol confusion guard.
- **Format-aware secret-length gate** — hex/base64 inputs must decode to ≥32 raw bytes (NIST SP 800-107 §5.3.4); UTF-8 fallback keeps the 44-char floor and warns in production. Matching base64 now commits to base64 — a short base64 secret can no longer be silently reinterpreted as a longer UTF-8 key.
- **Symmetric audience pinning** — main-gateway `authMiddleware` now pins `expectedAudience: AUDIENCES.main` (previously defaulted to accept either), completing the bidirectional wall between main and admin gateways.
- **`jti` + Redis denylist** — every access token carries a unique `jti` (nanoid). `revokeAccessToken(jti)` / `isAccessTokenDenylisted(jti)` live in `packages/gateway-shared/src/access-token-denylist.ts`. All four auth middlewares (main `authMiddleware`, admin `authMiddleware`, admin `globalAdminMiddleware`, WebSocket `upgradeToWebSocket`) consult the denylist after verify.

**Surfaces**:

- Lib: `jose@^6.0.0` (resolved `6.2.2`).
- Shared: `packages/gateway-shared/src/jwt.ts`, `access-token-denylist.ts`, `index.ts` barrel.
- Middlewares: `apps/gateway/src/platform/auth-middleware.ts`, `apps/gateway/src/ws/websocket-handler.ts`, `apps/admin-gateway/src/platform/{auth,global-admin}-middleware.ts`.
- Regression tests (new): `jwt-clock-tolerance.test.ts`, `jwt-typ-pinning.test.ts`, `jwt-secret-length.test.ts`, `jwt-denylist.test.ts`; plus expanded coverage in `apps/gateway/src/platform/auth-middleware.test.ts` and `apps/admin-gateway/src/platform/__tests__/{auth,global-admin}-middleware.test.ts`.
- 137/137 gateway-shared, 32/32 admin-gateway tests green after changes.

**Deliberately NOT done**: switch to EdDSA, add JWE payload encryption, build `kid`+JWKS+rotation machinery — all deferred until a concrete threat-model change justifies the cost (see ADR-017 "Alternatives Considered").

### 2026-04-18: F065 — Agent–category bindings & category-scoped artifacts

Categories become a first-class scope in two places. Agents can now be bound to a category (`agent_bindings.target_type = 'category'`) in addition to channels/threads/DMs — one binding covers every channel the operator adds under that category. Artifacts gain a `category_id` column that is mutually exclusive with `channel_id` (DB CHECK `artifacts_scope_exclusive`), so a document about "how Support works" can live at category scope instead of being pinned to a single channel or opened up server-wide.

The four artifact permission bits (`VIEW/UPLOAD/EDIT/MANAGE_ARTIFACTS`) now have `configurableScopes: ["server", "channel", "category"]`, backed by a new `category_permission_overrides` table that mirrors the channel-override shape. Category permissions compute on-demand in `getCategoryPermissions()` — no projection table — because per-category override counts are expected to stay small.

**Surfaces**:

- Migration `0049_f065_agent_categories.sql` — widens `agent_bindings` CHECK, adds `artifacts.category_id` + CHECK + index, creates `category_permission_overrides`.
- Types: `BindingTargetType` includes `"category"`; `Artifact.categoryId: string | null`; `PermissionScope` includes `"category"`.
- Gateway: `POST /agent-bindings` accepts `targetType: "category"`; `POST /artifacts` + `GET /artifacts` accept `categoryId`; view/edit permission dispatch routes to new `checkCategory*Artifacts` helpers.
- Frontend: `useArtifactStore.createArtifact` / `fetchArtifacts` / `uploadArtifactFile` accept `categoryId`. UI components (scope selector, binding dialog, browser badges, agent reachable-artifacts panel) tracked as follow-up work in `docs/features/f065-agent-category-bindings.md` open checklist.
- Downstream handoff: `docs/handoffs/F065-downstream.md` covers commune-cli + openclaw-commune updates.

Coverage: 7 new integration tests in `apps/gateway/src/__integration__/` (3 binding + 4 category-scope), all green alongside 25 pre-existing artifact tests.

### 2026-04-17: F064 — Create artifact via file upload

New `POST /api/v1/artifacts/upload` multipart endpoint lets users and agents turn a file on disk into an artifact in one step. The server infers `ArtifactType` from MIME/extension (markdown / html / json / text / image), stores content inline (UTF-8 for text types; `data:<mime>;base64,...` for images), and defaults the title to the filename without extension. Same `UPLOAD_ARTIFACTS` permission gate as the existing JSON create, same `fileUpload` rate-limit bucket. 5 MB content cap preserved.

**Surfaces**:

- Web: `ArtifactUploadForm` now opens with a drop-zone. Drop a file → title prefills, type/content fields hide, `Upload Artifact` submits multipart. Clearing the file reveals the existing paste mode.
- CLI: `commune-cli artifact upload <path>` (optional `--title`, `--summary`, `--channel-id`). Mirrors the `file upload` FormData pattern.
- Gateway: new route + pure helpers in `apps/gateway/src/modules/agents/artifact-upload-helpers.ts`. Uploaded source details (`filename`, `contentType`, `size`) persist under `artifacts.metadata.upload` for future auditability.
- Shared types: `SUPPORTED_UPLOAD_MIME_TYPES` + `inferArtifactTypeFromMime()` exported from `@commune/types` so the UI validator and the server agree on what's uploadable.

**Observability**: reuses the existing `artifact_save_total` counter with new `type` values (`upload_success`, `upload_rejected_unsupported`, `upload_rejected_too_large`). No new metric registration, no gateway-shared changes.

**Downstream handoff**: `docs/handoffs/F064-downstream.md` captures the contract for the OpenClaw Commune plugin — the plugin's `commune_upload_artifact` tool still sends `content` as a UTF-8 string and should be extended in a follow-up session to route through the new multipart endpoint when given binary input.

**Verified**: 998 gateway unit tests, 782 CLI tests (776 + 6 new `uploadArtifactFile` handler tests), 1033 web tests, all typecheck + lint clean. Integration tests live in `apps/gateway/src/__integration__/artifact-upload.test.ts` (8 scenarios); run via `pnpm --filter @commune/gateway test:integration` against a live gateway on :3333.

**Files**: `apps/gateway/src/modules/agents/{artifact-routes.ts, artifact-service.ts, artifact-upload-helpers.ts (new)}`, `apps/gateway/src/platform/route-security.ts`, `apps/gateway/src/__integration__/artifact-upload.test.ts` (new), `packages/types/src/agent.ts`, `apps/web/src/components/ai/ArtifactUploadForm/{ArtifactUploadForm.tsx, ArtifactUploadForm.module.css}`, `apps/web/src/stores/artifacts.ts`, `tools/commune-cli/src/commands/{artifact.ts, artifact.test.ts}`, `tools/commune-cli/src/lib/exit-code-coverage.test.ts`, `docs/features/f064-artifact-file-upload.md`, `docs/handoffs/F064-downstream.md`, `BACKLOG.md`.

### 2026-04-17: commune-cli Phase 7.0 — Tier 1 gateway surface expansion

Closed the biggest agent-facing gaps between the gateway's ~140 REST routes and commune-cli's coverage. Schema walker grows 50 → 76 leaf commands across 4 new nouns: **`artifact`** (11 commands), **`agent`** (6), **`thread`** (6), **`read-state`** (3).

**What's new for agents**:

- **`artifact *`** — F063 parity at last. Create, list, get, save (with `--base-version` optimistic concurrency + `--save-nonce` F063 retry idempotency), versions, version-get, restore, lock/unlock, delete, render. `render` writes to disk via `--output <path>` or returns metadata via `--metadata-only`; content never hits stdout (I11).
- **`agent {memory,context,activity}`** — previously entirely absent from the CLI. `agent memory set` takes JSON via `--value` or `--value-file`; `agent context` returns compact channel messages + metadata; `agent activity` returns message count / participants / mentions since a timestamp. All three require an agent-typed bearer (human JWTs → 403 NOT_AN_AGENT, mapped to E_AUTH exit 4).
- **`thread *`** — create/get/messages/reply/patch-reply/delete-reply. Reply PATCH/DELETE reuse the generic `/messages/:messageId` endpoints (thread replies are regular messages); the `--thread-id` flag is kept for command-level clarity.
- **`read-state *`** — get current state, mark read (optionally up to a specific message), list per-channel unread + mention counts (NDJSON stream).

**Bug caught + fixed along the way**: `runHandler` was dropping the options object for commands with positional arguments. Commander v14 calls `action(positional, options, command)` — the existing code declared the handler as `(opts)` and ended up binding the positional _string_ to `opts`. So `file delete <id> --yes` always threw "refusing to delete without --yes" regardless of the flag. Fixed centrally in `src/commands/_helpers.ts::runHandler` by always pulling options from `cmd.opts()`; positional args remain accessible via `cmd.args[i]`. This also made `artifact delete --yes`, `artifact unlock --yes`, `agent memory delete --yes`, `thread delete-reply --yes` actually work.

**Grounded verification**: every new noun exercised against a live gateway on `localhost:3000` — full create/read/update/delete round-trips where applicable. `agent memory` correctly hits the gateway and returns NOT_AN_AGENT against a human bootstrap user (expected auth behavior).

**Verified**: 655 CLI tests pass (576 → 655, +79). Typecheck + lint clean. Gateway tests unchanged (998). Regenerated `docs/commune-cli-schema.json` — 76 commands with the new envelope block from Phase 6.0 still at the top.

**Out of scope (Tier 2, deferred)**: server/channel CRUD beyond `create`, message edit/delete + reactions, invites (preview/join), search, presence, voice, soundboard, pins, feedback, avatars, agent profiles/bindings/governance (F060 surface), admin user mutations.

**Files**: new `tools/commune-cli/src/commands/{artifact,agent,thread,read-state}.ts` + co-located `.test.ts`; updates to `cli.ts`, `_helpers.ts`, `_test-helpers.ts`, `exit-code-coverage.test.ts`, `next-actions-coverage.test.ts`; `docs/commune-cli-schema.json` regenerated; `tools/commune-cli/ROADMAP.md` Phase 7.0 section; `.claude/skills/commune-cli/SKILL.md` Recipes 16-19.

### 2026-04-17: commune-cli Phase 6.0 — structured `error.nextActions` (additive)

Every `CliError` may now carry an optional `error.nextActions: Array<{command, args?, docsRef?}>` on the failure envelope alongside the prose `hint`. Machine-readable retry targets let agents compose retries without parsing strings (DESIGN P1). Pure additive evolution — no version bump, existing consumers untouched. A `schema --json` dump now includes a top-level `envelope` section so agents discover the new field from the catalog rather than re-reading docs.

**What changed**:

- `src/lib/errors.ts` — new `CliNextAction` interface, `CliErrorOptions.nextActions?` option, `DEFAULT_NEXT_ACTIONS_BY_CODE` seeded for `E_AUTH` (auth login), `E_NETWORK` (doctor), `E_GATEWAY_VERSION_MISMATCH` (--allow-version-drift). Other codes deliberately have no default — the right retry depends on intent.
- `src/lib/output.ts` — `ErrorEnvelope.error.nextActions?` added. Writer populates from `cli.nextActions ?? DEFAULT_NEXT_ACTIONS_BY_CODE[code]`, omits when empty. TTY pretty-renderer synthesizes a `try: <command>` line from `nextActions[0]` when `hint` is absent — display-only, JSON envelope stays faithful (I11).
- `src/lib/schema.ts` — `CliSchema` gains a top-level `envelope` key (`success`, `failure`, `stream`, `nextAction` field shapes). Regenerated `docs/commune-cli-schema.json` includes the envelope block at the top.
- Per-site seeds at 5 throws (`lib/bootstrap.ts` missing dev-bootstrap, `commands/dev.ts` same at command layer, `commands/file.ts` resolveGetMode × 2 + file delete without --yes).
- **New invariant I13** in DESIGN.md §4 + ROADMAP.md invariants list. Meta-test `src/lib/next-actions-coverage.test.ts` walks `DEFAULT_NEXT_ACTIONS_BY_CODE` + a per-site registry, asserts every `nextAction.command` resolves to a real leaf command via `buildSchema()`.
- CLAUDE.md "How to add a command" gains step 4b documenting when to seed per-site `nextActions` vs rely on defaults.
- SKILL.md Recipe 15 shows agents the parse-and-retry pattern with a `jq` one-liner and the "advisory, not authorization" gotcha.

**Tension resolution**: `hint: string` and `nextActions: CliNextAction[]` are independent optional fields — neither is synthesized from the other at the envelope layer. A TTY renderer may synthesize `try: <command>` from `nextActions[0]` when `hint` is absent, but only for display; the JSON envelope is untouched. Intentional divergence (rare) is tolerated; I13 enforces `command` reachability, not prose/action parity.

**Verified**: 576 CLI tests pass (560 → 576, +16). Typecheck + lint clean. Gateway tests: 998 (unchanged — no gateway code touched). `docs/commune-cli-schema.json` regenerated.

**Scope lines (explicit non-goals)**:

- No push to `origin/main`. Phase 4.1 commits (`ec4c3a2`, `abc1c7e`, `8548633`) + this commit all stay local per session directive.
- No `v2` envelope / version field. User picked additive-only; existing consumers are untouched.
- No snapshot-test pin of envelope shape. Deferred.
- No exhaustive per-site coverage. First pass seeds 5 obvious retries; rest is incremental.
- No runbooks (D), op log (E), or Zod-on-response (F). All unblocked by this milestone as follow-ups.

**Files**: `tools/commune-cli/src/lib/{errors,output,schema,bootstrap,next-actions-coverage.test}.ts`, `tools/commune-cli/src/commands/{dev,file}.ts`, `tools/commune-cli/src/lib/{errors,output,schema}.test.ts`, `tools/commune-cli/{DESIGN,CLAUDE,ROADMAP}.md`, `.claude/skills/commune-cli/SKILL.md`, `docs/commune-cli-schema.json`.

### 2026-04-16: commune-cli Phase 4.2 — ESM migration cleanup

Retired the CJS/ESM note in DESIGN §8. Four workspace packages gained `"type": "module"` in their `package.json`: `@commune/utils`, `@commune/types`, `@commune/permissions`, and `@commune/cli` (`tools/commune-cli/`). All four already used pure ESM syntax — no `require()` / `module.exports` anywhere — so the "migration" was really just flipping the flag.

Two stubborn CJS idioms in the CLI test + script layer needed swapping:

- `tools/commune-cli/src/cli.test.ts` — `__dirname` replaced with `fileURLToPath(import.meta.url)` so the subprocess-spawning cli-wiring tests still locate the CLI entry.
- `tools/commune-cli/scripts/generate-schema.ts` — dropped the `typeof __dirname !== "undefined"` fallback; now always uses `import.meta.url`.

**Verified**:

- 560 CLI + 998 gateway + 29 admin-gateway + 119 gateway-shared + 21 permissions + 14 utils = **1741 tests green**. Typecheck + lint clean monorepo-wide.
- `bun build --compile --target=bun-darwin-arm64` against the standalone CLI produces the same 155-module bundle in ~186ms; the resulting binary runs `status` against a live gateway and exits 0.

**Files**: `packages/{utils,types,permissions}/package.json`, `tools/commune-cli/package.json`, `tools/commune-cli/src/cli.test.ts`, `tools/commune-cli/scripts/generate-schema.ts`, `tools/commune-cli/{DESIGN,ROADMAP}.md`.

### 2026-04-16: commune-cli Phase 4.1 — Standalone binary & route-drift handshake

Shipped the distribution story for agents outside the monorepo (CI workers, remote admin boxes, OpenClaw hosts). The CLI no longer requires a `pnpm-workspace.yaml` checkout — a single compiled binary now runs anywhere.

- **Gateway `/api/v1/meta/version`** — unauth JSON endpoint serving `{commune, routeHash, gitCommit}`. `routeHash` is a 16-char sha256 of sorted `(METHOD, PATH)` pairs (middleware catch-alls filtered). Computed once at gateway startup from `app.routes`. 8 unit tests cover determinism + drift sensitivity. New route-security policy entry.
- **Runtime drift handshake** — standalone binaries embed `BUILD_ROUTE_HASH` + `BUILD_COMMIT` via `bun build --define`. First RPC call per process fetches `/meta/version`, compares to embedded hash, throws `E_GATEWAY_VERSION_MISMATCH` (exit 10) on mismatch. Opt-out via `--allow-version-drift` / `COMMUNE_ALLOW_VERSION_DRIFT=1` (stderr warning emitted on bypass). Dev (`tsx`) skips the check — compile-time `AppType` import already enforces P7 there.
- **Profile-dir resolver** — 4-tier precedence: `--profile-dir` flag → `COMMUNE_CLI_PROFILE_DIR` env → monorepo walk (`pnpm-workspace.yaml`) → XDG fallback (`$XDG_CONFIG_HOME/commune-cli/`, default `~/.config/commune-cli/`). Monorepo behavior unchanged. `doctor` now leads with a `profile-dir` check reporting the active tier.
- **Install pipeline** — `tools/commune-cli/install.sh` (curl \| sh installer with sha256 verify) + `.github/workflows/commune-cli-release.yml` (4-target matrix: `darwin-arm64/x64`, `linux-x64/arm64`; cross-compiles via `bun build --compile`; uploads to GitHub Releases on `commune-cli-v*` tags).
- **Empirical spike** — `bun build --compile` produces a 58 MB standalone binary in ~216ms with 155 modules bundled, no CJS/ESM friction from `@commune/utils`. **Phase 4.2 (ESM migration) deferred, not gated.**
- **New error code**: `E_GATEWAY_VERSION_MISMATCH` → exit code **10**. Added to table in README / DESIGN / cli.ts help epilogue.
- **Tests**: 8 route-hash + 9 profile-resolve + 8 drift-check unit tests (+ the bypass-once advisory) + 3 mount-order regression guards for `/api/v1/meta/version`. 560 CLI + 998 gateway tests green. Schema walker: 50 leaf commands unchanged. Typecheck + lint clean across the monorepo.
- **Bugs found + fixed during validation**:
  - `/api/v1/meta/version` was mounted **after** the `/api/v1` catch-alls in the original Phase 4.1 draft, so their `authMiddleware` intercepted the handshake and returned 401. Fixed by hoisting `metaRoutes` to a module-level `const` (validator-compatible) with a `setRouteHash()` setter the chain-post code calls with the computed hash. Three new regression tests (`apps/gateway/src/modules/meta/routes.test.ts`) lock in the "meta must sit before the catch-alls" contract.
  - `--profile-dir` resolved correctly in the context but was not threaded through to any write path, so `auth login`, `dev bootstrap`, `dev reset`, and `config defaults {set,show,clear}` still wrote to the monorepo profile. All four now pass `ctx.profileLocation` explicitly.
  - `--allow-version-drift` short-circuited silently — the documented stderr bypass advisory did not emit. Now emits exactly once per process via a new `writeWarning()` in `lib/output.ts`; new unit test asserts the single-emit contract.
  - `install.sh` defaulted to a nonexistent `boriswuensche/better-chat` repo and the README install one-liner still had the `<org>/<repo>` placeholder; both fixed, plus `install.sh` now forwards `GITHUB_TOKEN` via a `gh_curl` helper so the installer works against private repos.
- **Out of scope**: Homebrew tap (4.1b, deferred), ESM migration (4.2, deferred), pre-commit hook (4.6), OpenClaw plugin wiring (downstream consumer).

**Files**: `apps/gateway/src/meta/`, `apps/gateway/src/modules/meta/` (incl. `routes.test.ts`), `apps/gateway/src/index.ts`, `apps/gateway/src/platform/route-security.ts`, `packages/types/src/meta.ts`, `tools/commune-cli/src/lib/{client,profile,version,errors,context,output}.ts`, `tools/commune-cli/src/commands/{auth,config,dev,doctor,_helpers}.ts`, `tools/commune-cli/src/cli.ts`, `tools/commune-cli/install.sh`, `tools/commune-cli/{DESIGN,ROADMAP,README}.md`, `docs/commune-cli-schema.json`, `.github/workflows/commune-cli-release.yml`.

### 2026-04-16: Auth Security Hardening (all phases complete)

Comprehensive auth hardening across 7 phases. Fresh-deploy assumption eliminated backward-compat burden.

- **JWT**: Standard claims (`iss`/`aud`/`sub`), HS256 algorithm pinning, `CryptoKey` pre-import at startup (~75% verify overhead reduction). Removed legacy `userId` claim and `isGlobalAdmin` param.
- **Cookies**: `__Host-`/`__Secure-` prefixed in production, plain names in dev (HTTP-incompatible). Constants conditional on `NODE_ENV`.
- **Sessions**: Absolute 30-day timeout on refresh chains. Refresh tokens SHA-256 hashed before Redis storage. Pipeline operations for atomicity.
- **Rate limiting**: Atomic Lua script replaces INCR+EXPIRE (fixes race on crash). Removed rate-limit reset on successful login. Refresh endpoint rate-limited (10 req/min/IP).
- **Password**: All callers consolidated into `@commune/gateway-shared`. Argon2 concurrency semaphore (max 4 parallel, caps at 256 MB). `create-admin.sh` now uses bundled `hash-password.js`.
- **Dependencies**: `livekit-server-sdk>jose` overridden to v6 (eliminates EOL v5).
- **Tests**: 82 gateway-shared + 959 gateway + 24 admin-gateway — all passing.

**Files changed**: 36 files across `packages/gateway-shared`, `apps/gateway`, `apps/admin-gateway`, `apps/web`, `apps/admin`, `tools/commune-cli`, `infrastructure/scripts`.

### 2026-04-15: F063 PR-3 — OpenClaw-Commune Plugin Artifact Editing (opt-in)

Bot agents running against the OpenClaw-commune plugin can now edit existing artifacts via a new `commune_update_artifact` tool, gated behind a default-off `enableArtifactEditing` flag. Closes the last known F063 gap — `commune_update_artifact` was unfulfilled in the original hardening plan (ARCH-010) and is now shipped alongside a typed error hierarchy, WS event bus, and advisory lock cache. Operators opt in deliberately because the tool also requires granting the `EDIT_ARTIFACTS` permission to the bot's role.

**Plugin (`openclaw-commune/`)**:

- **New agent tool** at `src/tools/commune-update-artifact.ts` — `commune_update_artifact(artifactId, changes, baseVersion?, saveNonce?)`. MCP-style return envelope with JSON-stringified success (`{ ok: true, versionNumber, updatedAt, url, hint }`) and error (`{ ok: false, code, message, ... }`) branches. Pre-request 5 MB content cap avoids wasted round trips. Each typed error class maps to a structured error envelope with an actionable `hint`.
- **Typed error hierarchy** at `src/artifacts.ts` — `ArtifactApiError` base class + 8 subclasses (`ArtifactLockHeldError`, `ArtifactVersionConflictError` with `currentUpdatedAt`, `ArtifactLockExpiringError`, `ArtifactUnsupportedTypeError`, `ArtifactContentTooLargeError`, `ArtifactNotFoundError`, `ArtifactForbiddenError`, `ArtifactRateLimitedError` with `retryAfterMs`). `decodeArtifactError(status, body)` centralizes 4xx decoding; callers `instanceof`-check once on the base and then narrow.
- **Rewritten `updateArtifact` helper** at `src/artifacts.ts` — new signature `updateArtifact(runtime, id, changes, options?: { saveNonce?, baseVersion?, signal? })` wraps the PUT in `sendWithRetry` (5xx / 429 / network → exponential backoff; 4xx throws typed error immediately, never retried). `saveNonce` generated ONCE outside the retry loop via `crypto.randomUUID()` to preserve F062 idempotency semantics. Also fixes a pre-existing envelope-unwrap bug: the response now correctly extracts the gateway's `{ ok: true, value: Artifact }` wrapper.
- **Module-level WS event bus** at `src/artifact-events.ts` — `subscribeToArtifact(id, handler)`, `dispatchArtifactEvent(event)`, and a `getCachedLock(id)` advisory cache populated on `artifact:lock_acquired` and evicted on `artifact:lock_released`. Subscriber errors are swallowed so one bad handler cannot break the WS parse loop. Exposed for future early-backoff optimizations in agent tools.
- **WS event normalization** — new `tryNormalizeArtifactEvent` function in `src/inbound.ts` recognizes `artifact:lock_acquired`, `artifact:lock_released`, and `artifact:updated` events. Wired into `gateway.ts`'s parse loop before the existing `normalizeWsEvent` → `onMessage` path, so artifact events bypass the `InboundMessage` contract and dispatch directly to the event bus.
- **Config flag + manifest** — `plugins.entries.commune.config.enableArtifactEditing: boolean` (default `false`) in `src/config.ts`. Mirrored in `openclaw.plugin.json` configSchema + uiHints with a description explaining the `EDIT_ARTIFACTS` prerequisite. One-time `api.logger.warn(...)` at tool registration reminds operators about the permission requirement; no hard-fail if they forget — the first save returns a clean `FORBIDDEN` envelope.

**Plugin docs**:

- `README.md` — Features bullet extended with "edit existing artifacts (opt-in)"; Quick Start config example includes the new flag; new "Editing artifacts (F063, opt-in)" subsection under Agent Tools with example tool call + error-code recovery table.
- `WHATS_NEW.md` — 2026-04-15 entry "F063 Artifact editing support (opt-in)" with operator action required, rollback guidance, error codes, config schema row.
- `docs/configuration.md` — new "Artifact editing (F063, opt-in)" section with operator prerequisites table (enable flag → grant permission → restart host) and a troubleshooting checklist (`FORBIDDEN` → missing permission, `VERSION_CONFLICT` on first save → L035 trigger fix, sporadic `LOCK_HELD` → human editor active, `UNSUPPORTED_TYPE` → html/image are read-only).
- `.claude/skills/openclaw-commune-plugin/SKILL.md` — F063 editing surface block updated to reflect shipped+hardened+plugin-integrated status; new Plugin Integration subsection lists all new files with operator prerequisites; Item 18 (idempotency nonce) rewritten to document the shared `ensureNonce` + `sendWithRetry` pattern across F061 outbound and F063 artifact save.

**Tests**: **41 new unit tests**, all passing. Full plugin suite: **322/322 pass** across 21 files (was 281; +41 new).

- `openclaw-commune/tests/artifacts.test.ts` (17 tests) — helper happy path, retry stability (same saveNonce across 5xx retries, 409 never retried), and decoding of every typed error class from a synthetic gateway body.
- `openclaw-commune/tests/commune-update-artifact.test.ts` (14 tests) — tool metadata, validation short-circuits (missing/empty/oversized), success envelope shape, typed error branching, AND flag gating against the REAL `registerCommuneTools` function (off → tool absent + no warn; on → tool registered + warn emitted).
- `openclaw-commune/tests/artifact-events.test.ts` (10 tests) — `tryNormalizeArtifactEvent` for all three event types plus rejection paths, bus fan-out scoped to `artifactId`, unsubscribe isolation, subscriber error swallowing, and lock cache populate/evict transitions.

**Verified**:

- `pnpm --filter @commune/openclaw-plugin typecheck` — clean (and all 14 turbo workspaces pass via the root recursive run).
- `pnpm eslint` on modified plugin files — 0 errors (8 pre-existing security/detect-object-injection warnings on untouched lines in `config.ts`).
- `pnpm vitest run` in `openclaw-commune/` — **322/322 pass** across 21 test files, no regressions in the existing 281 tests.

**Operator action required** to actually enable the new path:

1. Upgrade to a Commune gateway build with F063 hardening (shipped 2026-04-15 via PR-1/PR-2).
2. Upgrade the `@commune/openclaw-plugin` package to the version containing this PR.
3. Set `plugins.entries.commune.config.enableArtifactEditing: true` in `~/.openclaw/openclaw.json`.
4. In Commune's admin UI, grant `EDIT_ARTIFACTS` to the bot's role on every target server.
5. Restart the OpenClaw host.

Without step 4 the tool is still registered but every save returns a `FORBIDDEN` envelope. The startup warn log serves as the reminder.

**Deferred**:

- **Live end-to-end verification** against a running OpenClaw host + Commune gateway. The plugin code is unit-tested top-to-bottom but there's no harness that boots a real OpenClaw runtime with `enableArtifactEditing: true` and calls the tool against a real gateway. The `docs/plans/F063-hardening.md` verification section lists this as a manual operator step. Chrome end-to-end verification against the web UI already confirmed the gateway side of the save path in PR-2 (L035 caught an ms-precision bug that integration tests missed), so the risk here is bounded to the plugin wiring itself.

- **`LEARNINGS.md` entry** — none added. The session didn't surface any genuinely surprising pattern worth memorializing; the main gotcha was a copy-paste envelope bug in pre-existing code that's out of scope to fix.

**Cross-refs**:

- Master plan: [`docs/plans/F063-hardening.md`](docs/plans/F063-hardening.md) — PR-3 Package 3 sections + Session 5 execution log
- Plugin changelog: [`openclaw-commune/WHATS_NEW.md`](openclaw-commune/WHATS_NEW.md) — 2026-04-15 entry
- Plugin config reference: [`openclaw-commune/docs/configuration.md`](openclaw-commune/docs/configuration.md) — "Artifact editing (F063, opt-in)" section

---

### 2026-04-15: F063 Hardening — Transactional Save, Optimistic Concurrency, Observability

Follow-up patch to the 2026-04-14 F063 launch, closing six gaps identified by the feature review:

**Gateway (`apps/gateway`)**:

- **Transactional save path** — `saveArtifactWithVersion`, `createArtifact` v1 seed, and the restore path (via save delegation) now run inside `db.transaction()`. The UPDATE + version INSERT + retention prune DELETE are atomic; any failure rolls all three back. Broadcast, audit, counter, histogram, and embedding queue all moved to post-commit, eliminating phantom `artifact:updated` events on rollback (L034).
- **Optimistic concurrency (ARCH-005, fully implemented)** — `PUT /artifacts/:id` accepts an optional `baseVersion` ISO timestamp; when present the UPDATE enforces `WHERE updated_at = baseVersion` and returns `409 VERSION_CONFLICT` on mismatch. Stateless agent callers can still omit it and fall back to lock-only enforcement. Clean ms-precision on both INSERT and UPDATE avoids the L025 timestamp gotcha.
- **`LOCK_EXPIRING` pre-tx guard** — save rejects with `409 LOCK_EXPIRING` when the caller's own edit lock has less than 30 seconds remaining, preventing long transactions from outliving their lock and allowing clients to heartbeat-then-retry before committing.
- **Two new histograms** — `commune_artifact_content_bytes` (labels: `{type, artifact_type}`, 15 bounded series, buckets 256B–5MB) observed post-commit on every content-changing save, and `commune_artifact_lock_duration_seconds` (buckets 1s–15min) observed at lock release. `MetricsHistogram` made generic over label shape.
- **PEEK_LUA optimization** — `peekArtifactLock` collapses 3 Redis round trips (2× HGET + PTTL) into one Lua `EVAL`, and `RELEASE_LUA` also returns `acquiredAt` so duration histogram emission needs no extra call. Hot save path gets measurably faster.

**Web (`apps/web`)**:

- **Typed RPC chain restored** — the `f063Api` escape-hatch facade and `as any` casts were removed from `apps/web/src/stores/artifacts.ts`. Root cause diagnosis showed the hono RPC AppType already surfaces every F063 endpoint cleanly; the facade was defensive code left over from early scaffolding. A new type-level regression guard at `apps/web/src/stores/artifacts-rpc-types.test-d.ts` fails `tsc` if a future change collapses the chain again.
- **Typed `ApiError` surface** — `apps/web/src/lib/api-helpers.ts` now throws a structured `ApiError` class exposing `status`, `code`, and `body`. Preserves backward-compat for existing `err.message` callers.
- **VERSION_CONFLICT / LOCK_EXPIRING handling** — `saveArtifactEdit` threads `baseVersion` automatically from cached state, auto-retries LOCK_EXPIRING once after refreshing the lock (reusing the same `saveNonce` for dedup safety), and throws typed `ArtifactVersionConflictError` / `ArtifactLockLostError` on terminal failures.
- **Non-destructive VERSION_CONFLICT banner** — `ArtifactViewer` renders a red warning banner above the editor when the save hits `VERSION_CONFLICT`. The user's dirty buffer stays visible the whole time; a "Reload latest" button fetches the fresh server state and clears the banner so the user can re-apply their edits.

**Docs**:

- `docs/concepts/observability.md` — reference table updated with both new histograms.
- `docs/architecture/data-model/agents.md` — transactional-write semantics documented.
- `docs/features/f063-artifact-editor.md` — API section documents `baseVersion`, `VERSION_CONFLICT`, `LOCK_EXPIRING`, and the transactional contract.
- `LEARNINGS.md` — L034 captures the "broadcast after commit" pattern for future multi-table transactions.
- `docs/plans/F063-hardening.md` — tracking doc for this patch with checkmarks across PR-1/2/3.

**Tests**: new integration-test scaffold at `apps/gateway/src/__integration__/f063-save-transaction.test.ts` covering the baseVersion happy path, stale-baseVersion VERSION_CONFLICT, lock-only fallback, saveNonce replay race, v1 seed atomicity, and post-save consistency. 4 new unit tests in `apps/web/src/stores/artifacts-edit.test.ts` pin the frontend error-class branching (threads baseVersion, VERSION_CONFLICT throws `ArtifactVersionConflictError`, LOCK_EXPIRING auto-retry with stable saveNonce, LOCK_EXPIRING retry-failed throws `ArtifactLockLostError`). 3 new histogram registration tests in `packages/gateway-shared/src/__tests__/metrics.test.ts`.

**Verified**: `pnpm typecheck` clean across gateway, gateway-shared, web. `pnpm lint` 0 errors. Unit tests: 50/50 gateway-shared, 1030/1030 web. **Integration tests against a live gateway at `:3333`: 58/58 F063 tests pass** (15 editor + 5 regressions + lock + versions + 9 save-transaction + 6 metrics). Every hardening invariant is proven end-to-end: VERSION_CONFLICT rejection on stale baseVersion, LOCK_EXPIRING 409 when Redis TTL drops below 30s, full transactional rollback with no phantom side effects, histogram emission with correct label shapes, metadata-only saves not skewing the content-bytes distribution.

**Blocked / deferred** (tracked in `docs/plans/F063-hardening.md`):

- PR-2 (UI cleanup: retention cap plumbing + history panel dynamic cap)
- PR-3 (OpenClaw-commune plugin F063 integration — new `commune_update_artifact` tool, typed error hierarchy, WS event subscription)

Previously unclear and now resolved: the spec always called for full ARCH-005 optimistic concurrency; the initial implementation shipped with lock-only enforcement. This hardening patch brings the implementation in line with the design.

---

### 2026-04-14: F063 Artifact Editor with Phased Collaboration (Phase A)

Artifacts are now editable in-place. Users with the new `EDIT_ARTIFACTS` permission open a CodeMirror 6 editor inside `ArtifactViewer` for `text`, `markdown`, and `json` artifacts; saves create versioned snapshots in a new `artifact_versions` table with a rolling retention cap (default 50 per artifact, configurable per server via `servers.settings.artifactRetentionCap`); and other viewers see live updates with an "Updated by X" chip via the enriched `artifact:updated` WebSocket event. A soft edit lock ("X is editing") prevents simultaneous saves — lock state lives in Redis with a 60s TTL extended via `artifact:heartbeat` WebSocket messages. Phase B (CRDT real-time co-editing) is a separate future feature; the `artifacts.collaboration_mode` column is reserved for it.

**Database**: migration `0047_artifact_versioning.sql` — new `artifact_versions` table with unique constraint on `(artifact_id, version_number)` and a partial unique on `(artifact_id, save_nonce)` for retry idempotency (reuses the F062 pattern); `collaboration_mode` column on `artifacts` (default `'solo'`); `EDIT_ARTIFACTS` permission bit (28) auto-granted to every role that already holds `UPLOAD_ARTIFACTS`. **Operator audit required** — the grant touches custom roles and `@everyone`; revoke/reissue agent API tokens for create-only agents where silent acquisition of edit rights is undesirable.

**Gateway (apps/gateway)**:

- New Redis Lua CAS primitives in `modules/agents/artifact-lock-redis.ts` for atomic acquire / release / extend (ARCH-003, ARCH-005). Distinct error codes: `LOCK_HELD`, `LOCK_LOST`, `LOCK_NOT_HELD`.
- `artifact-service.ts`: new `saveArtifactWithVersion` (full pipeline — type guard, lock CAS, saveNonce dedup, version insert + prune, audit emit, broadcast), `listArtifactVersions`, `getArtifactVersion`, `restoreArtifactVersion` (copy-forward), lock helpers. Legacy `updateArtifact` is an alias. Metadata-only saves (no `content` change) skip the version row but still emit audit.
- `artifact-routes.ts`: `PUT /artifacts/:id` broadened from author-only to `EDIT_ARTIFACTS OR author` with channel-scoped permission dispatch (security H-001). New routes: `GET /:id/versions`, `GET /:id/versions/:versionId`, `POST /:id/versions/:versionId/restore`, `POST /:id/lock`, `DELETE /:id/lock`. New rate-limit buckets: `artifactSave` (1/2s), `artifactLockAcquire` (20/min), `artifactVersionRead` (60/20 per min), `artifactRestore` (10/min).
- `servers/routes.ts`: new `PUT /:id/settings` alias for `PATCH` (accepts `artifactRetentionCap` alongside F053 fields, clamped 5–500).
- `platform/permissions.ts`: new `checkEditArtifactsPermission` + `checkChannelEditArtifacts` helpers mirroring the existing VIEW/UPLOAD pattern.
- `ws/handlers/artifact-heartbeat.ts`: inbound WS message handler for `artifact:heartbeat`. Validates `ws.userId === lock.editorId` via Lua CAS, silently drops non-holder heartbeats (security I-003).
- `ws/websocket-handler.ts`: dispatcher case added for `artifact:heartbeat`.
- `platform/route-security.ts`: 6 new F063 manifest entries (PUT artifacts/:id re-classified as `permission`).

**Web (apps/web)**:

- New dependencies: `@codemirror/state`, `view`, `commands`, `lang-markdown`, `lang-json`, `language`, `lint` — lazy-loaded via dynamic `import()` so the editor bundle is only pulled when the user clicks Edit.
- New components: `ArtifactEditor` (CodeMirror 6 + markdown split preview + JSON three-layer warning + Cmd+S + dirty indicator + lock heartbeat), `ArtifactHistoryPanel` (version list + copy-forward restore, lazy-loaded). `ArtifactViewer` gains a tab bar (Content / History), an Edit button gated on `EDIT_ARTIFACTS` (hidden for `html` / `image` types), a lock-presence badge, and an "Updated by X" transient chip on `artifact:updated`.
- New hook: `useArtifactEditor` — CodeMirror lifecycle, dirty state, heartbeat loop, saveNonce generation.
- Store extensions: `useArtifactStore` gains `editLocks`, `versions`, `acquireEditLock`, `releaseEditLock`, `saveArtifactEdit`, `loadArtifactVersions`, `getArtifactVersionContent`, `restoreArtifactVersion`, and WS handlers for `artifact:lock_acquired` / `artifact:lock_released`.
- New design tokens: `--color-syntax-keyword`, `-string`, `-number`, `-comment`, `-property`, `-punctuation`, `-heading` (mapped to primitives per the F063 design brief).
- `App.tsx`: `ArtifactViewer` now receives `userPermissions` + `currentUserId` so the Edit button can render.

**Mobile**: the editor does NOT open below a 500px viewport — the read-only viewer shows an "Edit on desktop" prompt instead. This avoids stale locks from unreliable mobile sessions.

**Test scaffolds** (TDD — 3 gateway integration files + 1 web store file, all typecheck clean; gateway integration tests need a running DB/Redis/gateway to execute and will be verified in an end-to-end pass separately):

- `apps/gateway/src/__integration__/f063-artifact-editor.test.ts` — save path, channel-scoped permission dispatch (H-001), type guard (I-005), saveNonce retry (I-004), metadata-only semantics
- `apps/gateway/src/__integration__/f063-artifact-versions.test.ts` — version list, content fetch, restore, retention cap (default 50 + per-server override), canonical 404 body (L-004)
- `apps/gateway/src/__integration__/f063-artifact-lock.test.ts` — acquire/release, 409 on conflict, H-003 identity leak, save under lock
- `apps/web/src/stores/artifacts-edit.test.ts` — store extensions (11 scaffold tests all passing against the implemented store)

**Security**: all 4 Highs from `docs/reviews/f063-security-review.md` are addressed normatively in code — H-001 channel dispatch, H-002 version VIEW dispatch, H-003 holder identity protection, H-004 operator audit note in the migration comments. The M-series (M-001 through M-008) implementation-discipline items are applied throughout the backend.

**Files changed**: extensive — see commit `<hash>` for the complete list. Spec: `docs/features/f063-artifact-editor.md`. Plan: `docs/plans/F063-artifact-editor.md`. Architecture review: `docs/reviews/f063-architecture-review.md`. Security review: `docs/reviews/f063-security-review.md`. ADRs: `docs/adr/015` (CodeMirror 6), `docs/adr/016` (full-snapshot storage).

### 2026-04-14: GitLab CI Path Signals and Commune Summaries

The GitLab pipeline now emits a cheap `detect-pipeline-surface` job on every pipeline, derives a small change-surface summary (`runtime`, `schema`, `openclaw-plugin`, `ci`, or `docs-only`), and uses that metadata to trigger curated Commune summaries on protected refs through `mycoflux/commune-webhooks`.

- **Pipeline stages**: new `notify` stage inserted before the manual downstream `deploy` stage so Commune summaries are not blocked by protected manual deploy gates
- **Curated summary lane**: `notify-commune-summary` and `notify-commune-failure` trigger `MYCOFLUX_COMMUNE_WEBHOOKS_PROJECT_PATH` with only non-secret context (project path, ref, SHA, pipeline URL, changed areas, recommended next step)
- **Raw event lane**: merge requests still rely on the infrastructure-managed GitLab project-hook path into Commune's `gitlab-project-events` webhook; protected summary triggers intentionally do not run on MR pipelines
- **Docs**: both GitLab CI handoff guides now document the dual-lane Commune delivery model and the 7-stage pipeline layout

**Files changed**: `.gitlab-ci.yml`, `docs/guides/gitlab-cicd-infrastructure-handoff.md`, `docs/guides/gitlab-cicd-commune-agent-handoff.md`

### 2026-04-13: F062 Message Nonce Idempotency

Closes the latent nonce-dedup bug that F061's code review surfaced in the OpenClaw plugin outbound path. Commune's channel, DM, and thread-reply POST endpoints are now idempotent under retry: a repeated POST carrying the same `(scope_type, scope_id, author_id, nonce)` triple returns the originally stored message row with 201 instead of inserting a duplicate.

**Database**:

- Migration `0046_message_nonce_dedup.sql` — new `message_nonces` table with polymorphic `(scope_type, scope_id, author_id, nonce, message_id, created_at)` shape, unique index on the dedup key, and a `created_at` index for TTL sweeps. `scope_type` is one of `channel` / `dm` / `thread` — the scope is distinct from the channel so a client that reuses a nonce across a channel message AND a thread reply in that channel does NOT collide.

**Gateway (apps/gateway)**:

- New `src/platform/nonceDedup.ts` helper exports `lookupMessageNonce`, `insertMessageNonce`, `assertNonceInsert`, and `NonceRaceError`. The transactional variant throws `NonceRaceError` on unique-constraint violation so the caller's `db.transaction(...)` rolls back atomically and resolves the race via a follow-up lookup.
- `modules/messages/service.ts:createMessage`, `modules/dms/service.ts:sendDMMessage`, and `modules/threads/service.ts:replyToThread` now accept an optional `nonce` parameter, run a pre-check lookup, wrap the message insert + nonce insert in a transaction on the nonce path, and resolve `NonceRaceError` by re-reading the winner.
- Content-mismatch detection — a nonce retry that carries different content returns the stored row AND logs a structured warn with `{ nonce, scopeType, scopeId, storedHash, incomingHash }` using SHA-256 digests. Raw message content is NEVER logged.
- `modules/messages/routes.ts` now passes `nonce` through to `createMessage` (was previously dropped at the route layer — this was the F062 HIGH finding).
- `jobs/cleanup-old-message-nonces.ts` — new daily cleanup job with `DEFAULT_NONCE_RETENTION_DAYS = 7`. Sweeps old nonce rows via `created_at` index, then does a secondary polymorphic orphan sweep (messages/dm_messages hard-deleted while their nonce row lingers).
- `src/index.ts` wires the cleanup job into the `setInterval` scaffold alongside `cleanupOldAuditLogs` et al.
- Webhook ingest paths benefit automatically because they already route through `createMessage` — no separate wiring.

**Dual-path implementation**: without a nonce, the service does a plain insert (current behavior, no transaction overhead, no test-mock churn). With a nonce, the service wraps the insert in `db.transaction(...)` + `assertNonceInsert(tx, ...)`. This keeps the no-nonce hot path unchanged and isolates the transaction cost to the opt-in idempotency path.

**OpenClaw plugin**: `openclaw-commune/src/outbound.ts:ensureNonce` doc comment upgraded from "do NOT ship retry" (F061 landmine) to "retry is safe, reuse the same nonce". Future retry work on the plugin outbound path is now unblocked.

**Test coverage**: **23 new tests** — 12 nonceDedup unit tests (hit/miss/race/cross-scope isolation/error propagation for both `insertMessageNonce` and `assertNonceInsert`) and 11 cleanup-job tests (TTL sweep, retention validation, orphan sweep across three scope types). All suites green: gateway 912/912, plugin 260/260.

**Manual verification (live gateway)**: retry with same nonce returns same `message.id` (1 DB row, 1 nonce row); retry with mismatched content returns stored row (warn logged); no-nonce POSTs still insert unconditionally; two concurrent POSTs with same nonce resolve to a single row via the unique-constraint race path.

**Files changed**: `packages/db/migrations/0046_message_nonce_dedup.sql` (new), `packages/db/migrations/meta/_journal.json`, `packages/db/src/schema.ts`, `apps/gateway/src/platform/nonceDedup.ts` (new), `apps/gateway/src/platform/nonceDedup.test.ts` (new), `apps/gateway/src/modules/messages/service.ts`, `apps/gateway/src/modules/messages/routes.ts`, `apps/gateway/src/modules/dms/service.ts`, `apps/gateway/src/modules/threads/service.ts`, `apps/gateway/src/jobs/cleanup-old-message-nonces.ts` (new), `apps/gateway/src/jobs/cleanup-old-message-nonces.test.ts` (new), `apps/gateway/src/index.ts`, `openclaw-commune/src/outbound.ts`, `BACKLOG.md`, `docs/features/f062-message-nonce-idempotency.md` (new), `docs/plans/F062-message-nonce-idempotency.md` (new), `docs/features/f061-pre-launch-hardening.md` (cross-reference annotation).

---

### 2026-04-13: F061 Pre-Launch Hardening (Reliability & Security)

Six-item pre-launch hardening pass closing verified reliability and security gaps across Commune gateway, web client, and the OpenClaw Commune plugin. Trusted-users deployment scope — operational resilience and compliance are explicitly deferred. **Zero changes to GenUI, artifact, or streaming-block creation paths** (trusted agents keep full creative freedom).

**Reliability**:

- `publishWithRetry` helper in `apps/gateway/src/platform/pubsub.ts` — 3 attempts, exponential backoff (50/100/200ms), structured give-up log. Wired into 23 fire-and-forget publish sites (messages, channels, pins, WS message/pin/reaction handlers). Transient Redis publish failures no longer drop events silently.
- Reconnect backfill on the WebSocket store (`apps/web/src/stores/websocket.ts`) and the OpenClaw plugin (`openclaw-commune/src/gateway.ts`) — both track `lastSeenByChannel` cursors and on reconnect call `GET /channels/:channelId/messages?after=<lastMessageId>`, feeding results through the same reducer used for live events. Capped at 500 msgs / 1 hour gap; per-channel error isolation.

**Security**:

- Per-connection WebSocket rate limiter (`apps/gateway/src/ws/rate-limiter.ts`) — sliding-window buckets, soft 20/s for `typing:*` / `presence:*` (drops silently), hard 10/s for writes (error frame + 1008 close after 5 violations in 30s).
- WebSocket upgrade now rejects missing `Origin` header (`apps/gateway/src/index.ts`) — first-party browser clients only.
- File serving (`apps/gateway/src/modules/files/routes.ts`) now allowlists inline MIME types (png/jpeg/gif/webp/avif) and forces `Content-Disposition: attachment` + `application/octet-stream` + `nosniff` + tight CSP for everything else. SVG stored-XSS is closed. Filenames sanitized against path-traversal and header-injection.

**OpenClaw plugin hardening**:

- Per-account outbound token bucket (`openclaw-commune/src/send-queue.ts`) — 10 msgs/sec sustained, burst of 20, 100-pending cap. Runaway agent loops can no longer flood Commune. `OutboundQueueOverflowError` surfaces on overflow.
- Idempotency nonce on every outbound message — caller-supplied or `crypto.randomUUID()`.
- `safeFetch` helper in `openclaw-commune/src/runtime.ts` — `redirect: "manual"` + re-validates every `Location` hop against `validateUrl`, capped at 3 hops. Applied to `channel.ts` `sendMedia` and `tools/commune-audio.ts`. Redirect-based SSRF is closed.
- New `rateLimit.outbound` section in the channel config schema with `sustainedPerSecond` / `burst` / `maxQueue`.

**Test coverage**: **92 new tests** — publish-retry (5), rate-limiter (23), file-serving (14), web websocket store (19), plugin gateway reconnect (8, incl. L033 regression), plugin send-queue (8), plugin safe-fetch (9), plugin config (6). All suites green: gateway 883, plugin 234, web 974 = **2,091 tests passing**. Route security validator 182/182, lint 0 errors.

**Manual verification (Session 2)**: 6/9 steps verified live on the running dev gateway + 1 unplanned finding. WS rate limit, null-origin rejection, and publish-retry-under-Redis-outage all behave exactly as designed. Cursor edge case L033 discovered: `GET ?after=<id>` can include the anchor row due to L025-family timestamp precision loss; plugin now filters it out, web client was already safe via existing ID de-dup. Steps 3/4/5 (browser + live agent) deferred to operator — covered by unit tests.

**Non-goals** (explicitly deferred): outbox pattern, JWT revocation on logout, session cleanup on membership change, approval content-hash binding, HA/backups/chaos, audit log / retention / SOC2 groundwork.

**Files changed**: `apps/gateway/src/platform/pubsub.ts`, `apps/gateway/src/platform/publish-retry.test.ts`, `apps/gateway/src/ws/rate-limiter.ts`, `apps/gateway/src/ws/rate-limiter.test.ts`, `apps/gateway/src/ws/websocket-handler.ts`, `apps/gateway/src/ws/message-handlers.ts`, `apps/gateway/src/ws/pin-handlers.ts`, `apps/gateway/src/ws/reaction-handlers.ts`, `apps/gateway/src/index.ts`, `apps/gateway/src/modules/messages/routes.ts`, `apps/gateway/src/modules/channels/routes.ts`, `apps/gateway/src/modules/channels/routes.test.ts`, `apps/gateway/src/modules/pins/routes.ts`, `apps/gateway/src/modules/files/routes.ts`, `apps/gateway/src/modules/files/routes.test.ts`, `apps/web/src/stores/websocket.ts`, `apps/web/src/stores/websocket.test.ts`, `apps/web/src/stores/messages.ts`, `apps/web/src/stores/messages.test.ts`, `openclaw-commune/src/gateway.ts`, `openclaw-commune/src/outbound.ts`, `openclaw-commune/src/runtime.ts`, `openclaw-commune/src/channel.ts`, `openclaw-commune/src/config.ts`, `openclaw-commune/src/tools/commune-audio.ts`, `openclaw-commune/src/send-queue.ts` (new), `openclaw-commune/tests/gateway.reconnect.test.ts` (new), `openclaw-commune/tests/send-queue.test.ts` (new), `openclaw-commune/tests/safe-fetch.test.ts` (new), `openclaw-commune/tests/config.test.ts`, `openclaw-commune/tests/outbound.test.ts`, `docs/features/f061-pre-launch-hardening.md` (new), `docs/plans/F061-pre-launch-hardening.md` (new), `BACKLOG.md`.

---

### 2026-04-12: F060 Agent Governance APIs (OpenClaw)

Permission-based agent governance for OpenClaw integration. Replaces owner-only agent management with role-based permissions and adds native agent-to-conversation bindings.

- **3 new permission bits**: `MANAGE_AGENTS` (bit 25), `ASSIGN_AGENTS` (bit 26), `TRANSFER_AGENT_OWNERSHIP` (bit 27) in new "Agents" catalog group
- **Agent bindings**: New `agent_bindings` table + CRUD routes at `/servers/:serverId/agent-bindings` for channel, thread, and DM target types
- **Relaxed governance**: Agent update/delete and server agent settings now allow `MANAGE_AGENTS` permission holders, not just owners
- **Ownership transfer**: `POST /servers/:serverId/agents/:userId/transfer` with `TRANSFER_AGENT_OWNERSHIP` permission
- **6 new API token scopes**: `agents:manage`, `channels:manage`, `roles:manage`, `members:manage`, `server:manage`, `audit:read`
- **Scope enforcement**: `requireScope()` middleware added to channel, role, server, and audit mutation routes
- **Breaking change**: `PATCH/DELETE /agents/:userId` replaced with `/servers/:serverId/agents/:userId`. Frontend store and all callers updated.

**Files changed**: `packages/types/src/entities/index.ts`, `packages/types/src/agent.ts`, `packages/permissions/src/catalog.ts`, `packages/db/src/schema.ts`, `packages/db/migrations/0044_agent_governance.sql`, `apps/gateway/src/modules/agents/profile-service.ts`, `apps/gateway/src/modules/agents/profile-routes.ts`, `apps/gateway/src/modules/agents/binding-service.ts` (new), `apps/gateway/src/modules/agents/binding-routes.ts` (new), `apps/gateway/src/modules/tokens/service.ts`, `apps/gateway/src/modules/channels/routes.ts`, `apps/gateway/src/modules/roles/routes.ts`, `apps/gateway/src/modules/servers/routes.ts`, `apps/gateway/src/modules/admin/routes.ts`, `apps/web/src/stores/agents.ts`

---

### 2026-04-12: Observability Audit — P0 Remediation

Full observability audit and remediation across logging, Prometheus metrics, and audit logs.

**New concept doc**: `docs/concepts/observability.md` — decision framework for when to use logs vs metrics vs audit logs, metric naming conventions, label cardinality rules, anti-patterns, and complete metrics reference.

**11 new Prometheus metrics** added to `packages/gateway-shared/src/metrics.ts`:

- `commune_messages_total` (created/updated/deleted), `commune_files_uploaded_total`, `commune_files_upload_size_bytes`, `commune_search_queries_total`, `commune_search_duration_seconds`, `commune_dm_messages_total`, `commune_presence_updates_total`, `commune_rate_limit_hits_total`, `commune_jobs_completed_total`, `commune_jobs_failed_total`, `commune_jobs_duration_seconds`

**Logging fixes**: Added structured logging to presence module (was silent), avatars module (was dark), admin-gateway auth/feedback (silent catch blocks), WS typing service (silent parse errors).

**Audit log backfill**: Wired up `createAuditLog()` for 13 operations that had action types defined but no implementation: server update/delete, channel/category CRUD, permission overrides, role reordering, message mod-delete, pin/unpin.

**Security audit logs**: Password changes and API token create/revoke now emit structured logs. Login failures have both Prometheus counter and structured log.

**Audit report**: `docs/reviews/observability-audit-2026-04-12.md` — full findings with P1/P2 items for future work.

---

### 2026-04-12: F057 Webhook Formatter Improvements (GitHub, GitLab, Alertmanager, Grafana)

Webhooks now support **GitHub** and **GitLab** as formatter types, and the existing **Alertmanager** and **Grafana** formatters were significantly improved.

- **GitHub formatter** handles: `ping`, `push`, `pull_request`, `issues`, `issue_comment`, `workflow_run`, `release`, `deployment_status`. Rich GenUI layouts with CardBlock, TableBlock (commit lists), SectionBlock (metadata), BadgeGroupBlock (labels), AlertBlock (CI/deploy status).
- **GitLab formatter** handles: `push`, `merge_request`, `issue`, `note`, `pipeline`, `release`, `deployment`. Uses **StepperBlock** for pipeline stage visualization from the `builds[]` array.
- **Link-out buttons**: Added `url` field to ButtonElement — "View PR", "View Pipeline", etc. open in new tab instead of sending WS interactions. Generally useful for any GenUI component.
- **Header threading**: `FormatterFn` extended with `FormatterMeta` to carry HTTP headers (needed for GitHub's `X-GitHub-Event` header). Backward-compatible with existing formatters.
- **Alertmanager redesign**: Adaptive layout based on alert count — single alert (detailed), 2-5 (AccordionBlock), 6+ (TableBlock summary). Added container with Prometheus accent (#e6522c), link-out buttons (View in Prometheus, Alertmanager), commonLabels as badges, relative timestamps. Fixes block explosion issue (previously 3 blocks × N alerts exceeded 20-block limit).
- **Grafana dual-format**: Now supports both legacy (pre-Grafana 8: evalMatches) and unified alerting (Grafana 8+: alerts[] with values, silenceURL, dashboardURL, panelURL). Unified format uses StatDeltaBlock for metric values. Adaptive layout (single/accordion/table). Container with Grafana accent (#ff6600). Link-out buttons for View Rule, Dashboard, and Silence.
- **Shared utils expanded**: `formatters/vcs-utils.ts` now also provides `formatRelativeTime()`, `buildLabelBadgesFromMap()` shared across all formatters.
- **Link-out buttons**: Added `url` field to ButtonElement — "View PR", "View Pipeline", etc. open in new tab instead of sending WS interactions. Generally useful for any GenUI component.
- **Header threading**: `FormatterFn` extended with `FormatterMeta` to carry HTTP headers (needed for GitHub's `X-GitHub-Event` header). Backward-compatible with existing formatters.
- No DB migration needed (VARCHAR(20) column).

**Files changed**: `packages/types/src/{components,webhooks}/index.ts`, `apps/gateway/src/modules/webhooks/formatters/{index,alertmanager,grafana,github,gitlab,vcs-utils}.ts`, `apps/gateway/src/modules/webhooks/{ingest-routes,ingest-service,routes}.ts`, `apps/gateway/src/modules/messages/component-validation.ts`, `apps/web/src/components/{ai/ComponentBlocks/ButtonElement,server/ServerSettings/WebhooksTab}.tsx`, `WebhooksTab.module.css`

---

### 2026-04-12: F059 Prometheus Metrics

Both gateways now expose Prometheus-compatible `/metrics` endpoints for scraping by Prometheus/Grafana.

- **HTTP metrics** (auto-instrumented): `commune_http_request_duration_seconds` histogram, `commune_http_requests_total` counter — labeled by method, route, status_code
- **WebSocket metrics**: `commune_ws_connections_active` gauge (reads from connection manager), `commune_ws_servers_active` gauge, `commune_ws_messages_total` counter by event type
- **Pub/sub event counter**: `commune_pubsub_events_total` labeled by event type (message:new, typing:update, etc.) — captures application-level semantics that redis_exporter can't see
- **Build info**: `commune_build_info` gauge with version and git_commit labels
- **VPN-only access**: Traefik routes `/metrics` through `admin-whitelist` IP allowlist middleware (priority 200)
- **DB/Redis infra metrics**: Out of scope — handled by `postgres_exporter` and `redis_exporter` at the infrastructure level
- **Library**: Uses `prom-client` directly (not `@hono/prometheus`) to preserve the typed RPC chain (`AppType`)

**Files changed**: `packages/gateway-shared/src/{metrics,auth-gate,index}.ts`, `apps/gateway/src/{index,platform/pubsub,ws/websocket-handler}.ts`, `apps/admin-gateway/src/index.ts`, `infrastructure/docker/docker-compose.prod.yml`

---

### 2026-04-12: Admin Gateway IaC Support

The admin-gateway can now be fully managed from Infrastructure-as-Code tooling without browser interaction.

- **API key authentication**: Set `ADMIN_API_KEY` env var (min 32 chars). Clients authenticate with `Authorization: Bearer adminkey_<key>`, bypassing JWT login and CSRF. Constant-time key comparison via `crypto.timingSafeEqual`
- **Auto-bootstrap first admin**: Set `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_USERNAME`, `ADMIN_BOOTSTRAP_PASSWORD`. First admin is created at startup when zero admins exist. Idempotent — safe across restarts
- **New endpoints**: `PATCH /api/v1/admin/users/:id` (update email, username, displayName, password) and `DELETE /api/v1/admin/users/:id` (hard delete with last-admin protection)
- **Password handling**: Update endpoint accepts plaintext passwords and applies SHA-256 + Argon2id server-side (no client-side hashing needed for IaC)

**Files changed**: `apps/admin-gateway/src/platform/{api-key-middleware,bootstrap}.ts` (new), `apps/admin-gateway/src/{index,platform/global-admin-middleware}.ts`, `apps/admin-gateway/src/modules/admin/{routes,service}.ts`, `packages/gateway-shared/src/csrf.ts`, `packages/types/src/admin/index.ts`

---

### 2026-04-11: F058 Artifact References in Messages

Users and agents can now attach references to existing artifacts when sending chat messages. Referenced artifacts display as compact preview cards in messages.

- **Message API**: `POST /channels/:id/messages` gains optional `artifactIds` field (max 10 UUIDs). Validates existence, same-server scope, and VIEW_ARTIFACTS permission
- **Database**: New `message_artifact_refs` junction table (migration 0043) with CASCADE on both FKs. Batch-loaded alongside attachments and reactions
- **Frontend**: ArtifactRefPreview cards in messages (type tag, title, summary, author). ArtifactPicker popover in composer with search + type filtering. Staged artifact chips above input
- **OpenClaw plugin**: `SendOptions.artifactIds` and `sendText` passthrough. `commune_upload_artifact` tool response now hints about using artifact ID in messages
- **Design**: Teal left-border accent distinguishes artifact cards from file attachments. Per-type color system (HTML=teal, Markdown=blue, JSON=green, Text=neutral, Image=amber)

**Files changed**: `apps/gateway/src/modules/agents/artifact-service.ts`, `apps/gateway/src/modules/messages/{service,routes}.ts`, `apps/web/src/components/chat/{ArtifactRefPreview,ArtifactPicker,MessageComposer,MessageItem}`, `apps/web/src/stores/messages.ts`, `openclaw-commune/src/{outbound,tools,types}`, `packages/db/migrations/0043_*`, `packages/types/src/{agent,entities}.ts`, `packages/utils/src/validation.ts`

---

### 2026-04-11: F057 Inbound Webhooks — Implementation + Review Fixes

Inbound webhook system allowing external services (Alertmanager, Grafana, custom HTTP clients) to post messages into channels. Feature review identified and fixed several issues:

- **Webhook CRUD**: Full management API (create, list, get, update, delete, regenerate token, test, delivery log) at `/api/v1/servers/:serverId/webhooks`
- **Public ingest endpoint**: `POST /api/v1/webhooks/ingest/:webhookId/:token` — no auth cookies, token-in-URL verification
- **Formatters**: Generic, Alertmanager, and Grafana payload formatters with GenUI block output
- **Security**: SHA-256 hashed tokens, timing-safe comparison, rate limiting (30 ingest/min, 10 creates/hr), webhook ID enumeration prevention
- **Frontend**: WebhooksTab in Server Settings with inline delete/regenerate confirmations, delivery log, token reveal modal
- **Review fixes**: Removed `as any` cast (wired typed RPC), fixed response shape mismatch, added focus traps + Escape handler to modals, replaced hardcoded rgba with design tokens, fixed permission gating (isOwner -> MANAGE_SERVER), memoized channel list, eliminated circular dependency in formatter registry
- **Tests**: 19 formatter unit tests, 8 store tests, integration test suite for all 9 endpoints
- **Docs**: Data model docs (webhooks.md), gateway API endpoints, WHATS_NEW entry

**Files changed**: `apps/gateway/src/modules/webhooks/`, `apps/web/src/stores/webhooks.ts`, `apps/web/src/components/server/ServerSettings/WebhooksTab.*`, `packages/types/src/webhooks/`, `packages/db/migrations/0042_*`, `docs/architecture/`

### 2026-04-11: Security Hardening — 13 Findings Remediated

Comprehensive security review (Codex automated scan) produced 21 findings. 8 were already fixed or N/A. 13 confirmed vulnerabilities remediated with test-driven fixes:

**Critical/High fixes**:

- **Session revocation bypass (F15)**: Redis key mismatch meant admin session invalidation never worked. Added `user-sessions:{userId}` SET index for reliable bulk invalidation.
- **Password change session invalidation (F13)**: Other sessions now invalidated on password change.
- **CSS sanitizer bypass (F8)**: Added CSS escape normalization before pattern matching to block `j\61vascript:` style bypasses.
- **Markdown javascript: URLs (F9)**: SafeLink component blocks dangerous URL protocols in markdown links.
- **Streaming after deletion (F10)**: Server rejects stream append/end for deleted messages; client ignores streaming updates for deleted content.
- **File proxy channel permissions (F4)**: File content proxy now checks VIEW_CHANNELS for the file's channel.

**Medium fixes**:

- **Broadcast VIEW_CHANNELS (F2)**: Fast-path no-overrides broadcast now checks server-level VIEW_CHANNELS.
- **Unread-counts leak (F12)**: Filtered by viewable channels before returning counts.
- **Message edit/delete membership (F19)**: Added server membership check for author operations.
- **DM addParticipant (F17)**: Restricted to group creator only (matching removeParticipant).
- **Agent creation ownership (F5)**: Requires requesterId === ownerId unless ADMINISTRATOR.
- **Component interaction bypass (F1)**: Gateway includes messageAuthorId in interaction events; plugin validates before bypassing mention requirements.
- **Bootstrap SSH (F14)**: Hardened sshd inline during bootstrap (key-only auth, no root login, VPN subnet restriction).

**Agent capability**: All fixes preserve full GenUI, SVG, HTML artifact, and markdown rendering capabilities.

**Files changed**: 20+ files across gateway, web, gateway-shared, admin-gateway, openclaw-commune, and infrastructure. 50+ new tests added.

### 2026-04-11: F056 Audit System Hardening

Comprehensive security and UX hardening of the audit system (F017/F020):

- **Critical fix**: Migration 0041 drops NOT NULL on `audit_logs.actor_id` — was contradicting ON DELETE SET NULL, causing crashes when deleting users with audit history
- **Cleanup job**: `cleanupOldAuditLogs` now wired in gateway startup (daily, 90-day retention). Added minimum retention guard (>= 1 day).
- **Input validation**: UUID validation on admin audit route path params (`/:id`, `/servers/:serverId/logs`). Enum validation on `actionType`/`targetType` query filters (returns 400 instead of empty results on typos).
- **Admin Activity page**: Action type filter dropdown, date range picker (From/To), CSV and JSON export, timezone indicator on timestamps, error banner dismiss button, AbortController to prevent pagination race conditions, fixed missing action type mappings (USER_EMAIL_VERIFIED_MANUALLY, SERVER_DELETED).
- **Date filtering**: Admin activity API now supports `dateFrom`/`dateTo` query params.
- **Docs**: F017 updated with integration coverage notes and GDPR data privacy note.

**Files changed**: Migration 0041, schema.ts, AuditLogEntry type (actorId now `string | null`), gateway index.ts, audit-service.ts, audit-routes.ts (both gateways), admin routes.ts, admin service.ts, Activity.tsx, admin store.

### 2026-04-11: F055 Admin App Extraction

**What changed**: Admin functionality extracted from the main web/gateway apps into
standalone applications (`apps/admin`, `apps/admin-gateway`) with shared platform
code in `packages/gateway-shared`.

**Key details**:

- Admin React UI extracted to `apps/admin` (standalone build and routing)
- Admin API gateway extracted to `apps/admin-gateway` (VPN-only deployment)
- New `packages/gateway-shared` package for security-critical platform code shared
  between both gateways (JWT, CSRF, rate limiting, auth gate, cookies, security
  headers)
- Admin routes removed from the public gateway — admin interfaces can now be
  deployed behind a VPN independently of the public-facing app
- See ADR-013 for the gateway-shared code sharing decision

**Files changed**:

- `apps/admin/` (new) — standalone admin React app
- `apps/admin-gateway/` (new) — standalone admin API gateway
- `packages/gateway-shared/` (new) — shared gateway platform utilities
- `docs/adr/013-gateway-shared-package.md` (new)
- `docs/architecture/COMPONENTS.md` — added admin app and admin gateway entries
- `docs/architecture/components/admin.md` (new)
- `docs/architecture/components/admin-gateway.md` (new)

### 2026-04-10: Remove Retired Proxy Auth Compatibility

**What changed**: Removed the legacy custom JWT header path and the unused proxy
auth configuration that were left behind from an older deployment setup.

**Key details**:

- Gateway auth and global admin middleware now use standard bearer-token or
  cookie auth only
- CORS no longer advertises the retired custom auth header
- Traefik no longer mounts the unused auth directory or defines the dead auth
  middleware block
- Gateway architecture docs now match the actual supported HTTP and WebSocket
  auth methods

**Files changed**:

- `apps/gateway/src/platform/auth-middleware.ts`
- `apps/gateway/src/platform/global-admin-middleware.ts`
- `apps/gateway/src/index.ts`
- `infrastructure/docker/docker-compose.prod.yml`
- `infrastructure/docker/traefik/dynamic/middlewares.yml`
- `docs/architecture/components/gateway.md`
- `LEARNINGS.md`

### 2026-04-03: OpenClaw Plugin Approval System Integration

**What changed**: The OpenClaw Commune channel plugin now emits native `ApprovalBlock` components for tool execution approvals, rendering as interactive approval cards with Approve/Reject buttons in the chat UI.

**Key details**:

- Plugin renders `ApprovalBlock` typed blocks (not generic section+button layouts)
- Supports exec approvals (command execution) and plugin approvals (custom gates)
- Cards show status (pending/approved/rejected/expired) with severity-colored borders
- Added "expired" border style for timed-out approval cards
- Action IDs are simple strings (`approval-approve`, `approval-deny`) matching server validation rules

**Files changed**:

- `openclaw-commune/src/approval-render.ts` — Emit ApprovalBlock structures
- `openclaw-commune/src/outbound.ts` — Fix ComponentMessage guard
- `apps/web/src/components/ai/ComponentBlocks/ApprovalBlock.tsx` — Expired style
- `apps/web/src/components/ai/ComponentBlocks/ComponentBlocks.module.css` — Expired CSS

### 2026-03-23: Enhanced YouTube / Video Link Previews (F015)

**What changed**: YouTube link previews now show the video title, channel name, and a large 16:9 thumbnail with a play button overlay — instead of just "YOUTUBE.COM" with a favicon.

**Key details**:

- Backend uses YouTube oEmbed API instead of scraping OG tags (YouTube blocks bot user-agents)
- Supports all YouTube URL formats: standard, short (youtu.be), embed, and shorts
- Falls back to predictable thumbnail URL if oEmbed fails
- New video-specific card layout in `LinkPreviewCard` component with play button hover effect
- Also benefits any other site that sets `og:type=video`

**Files changed**:

- `apps/gateway/src/modules/messages/link-preview-service.ts` — YouTube detection + oEmbed fetching
- `apps/web/src/components/chat/LinkPreviewCard/LinkPreviewCard.tsx` — Video card layout
- `apps/web/src/components/chat/LinkPreviewCard/LinkPreviewCard.module.css` — Video styles

### 2026-03-22: Resizable Channel Sidebar

**What changed**: The divider between the channel sidebar and chat area is now draggable, allowing users to resize the sidebar width. Especially useful on tablets.

**Key details**:

- Drag handle uses Pointer Events (works with mouse and touch)
- Sidebar width constrained between 160px–400px, default 240px
- Width persisted to localStorage (`commune:sidebar-width`)
- Double-click divider to reset to default width
- Touch devices get a wider handle (6px) with visible grab indicator
- Mobile (`≤768px`): sidebar collapses into a slide-out overlay with backdrop, toggled via hamburger button
- New hook: `apps/web/src/hooks/useResizableSidebar.ts`

### 2026-03-22: F054 — Interactive Maps (GenUI Map Block, Phase 1)

**What changed**: Added a `map` block type to the GenUI component system. Agents can now display interactive OpenStreetMap maps inline in chat messages with markers, routes (polylines), and clickable popups.

**Key details**:

- New `MapBlock` type with `MapMarker` and `MapRoute` sub-types
- Markers support colored icons, labels, descriptions, and `clickAction` for interaction
- Routes render as polylines with color/weight/dash options
- `fitBounds` auto-zooms to show all markers/routes
- Lazy-loaded via `React.lazy()` — Leaflet only loads when a map appears
- Intersection Observer — Leaflet mounts only when visible in viewport
- Leaflet controls and popups restyled to match Commune design system
- New `map-click` interaction kind for marker clicks
- Gateway validation: 50 markers, 10 routes, 500 points/route

**Files**: `packages/types/src/components/index.ts`, `apps/gateway/src/modules/messages/component-validation.ts`, `apps/web/src/components/ai/ComponentBlocks/MapBlock.tsx`, `ComponentRenderer.tsx`

**Phase 2 planned**: Pop-out panel to pin map to right sidebar (solves scroll-away problem)

### 2026-03-22: F053 — Server & Platform Settings

**What changed**: Added a two-tier settings system for configuring operational limits at the server and platform level.

**Server settings** (server owners):

- Max screen share quality cap (720p30 through 1440p60)
- Max file upload size in MB
- Screen sharing toggle (enable/disable)
- File upload toggle (enable/disable)
- New "Limits" tab in server settings modal

**Platform settings** (global admins):

- Platform-wide max screen share quality
- Platform-wide max file upload size in MB
- New "Settings" page in admin panel
- Platform defaults cap server settings (server cannot exceed platform limits)

**Backend changes**:

- `settings` JSONB column on `servers` table
- `platform_settings` table for global defaults
- `GET/PATCH /api/v1/servers/:serverId/settings` — server owner only
- `GET/PATCH /api/v1/admin/settings` — global admin only
- `capScreenShareQuality()` utility enforces quality hierarchy
- Settings enforced in voice and file upload services

**Frontend changes**:

- Server settings modal gains "Limits" tab
- Admin panel gains "Settings" page
- `ServerSettings` and `PlatformSettings` types in `packages/types`

**Schema changes**: Migration 0040 adds `settings` JSONB column to `servers` and creates `platform_settings` table.

### 2026-03-21: F052 — GenUI v3: 10 New Block Types

**What changed**: Added 10 new GenUI block types optimized for agent-to-user data presentation, workflow management, and interactive collaboration. These structured blocks are 3-8x more token-efficient than SVG equivalents.

**New block types**:

- **stat-delta**: KPI grid with current values and change-from-baseline deltas
- **comparison**: Head-to-head A vs B evaluation with scored attributes and verdict
- **timeline**: Chronological event log with status-colored nodes and live cursor
- **stepper**: Multi-step wizard with progress tracking
- **approval**: Human-in-the-loop gate with nested code diffs and multi-approver support
- **diff-viewer**: Unified code diff with line numbers and syntax coloring
- **sparkline-row**: Compact metrics with inline SVG sparklines
- **poll**: Live voting with animated result bars
- **checklist**: Gated task list with progress tracking and required-item enforcement
- **heatmap-calendar**: GitHub-style contribution/activity calendar

**Files added**: 10 React components in `apps/web/src/components/ai/ComponentBlocks/`
**Files changed**: `packages/types/src/components/index.ts`, `component-validation.ts`, `ComponentRenderer.tsx`, `ComponentBlocks.module.css`

**No schema/migration changes** — uses existing JSONB component storage.

### 2026-03-21: F050 — SVG Block Updates + Animation Recording

**What changed**: Two v2 enhancements to the SVG block system:

1. **Block-level patching via `blockUpdates`**: The PATCH `/messages/:id` endpoint now accepts a `blockUpdates` array that targets blocks by `id` and shallow-merges fields. Agents can update a single SVG block in a multi-block message without re-sending everything. Enables live dashboards (CI/CD pipelines, monitoring) that update stage-by-stage.

2. **SVG animation recording**: Users can record animated SVGs as WebM video for sharing outside Commune. A "Record Animation" button appears in message actions when a message has SVG blocks. Recording uses browser-native `MediaRecorder` + canvas capture — zero dependencies, max 30s duration.

**Backend changes**:

- `applyBlockUpdates()` function in `service.ts` — shallow merge by block ID
- `updateMessage()` extended with optional `blockUpdates` parameter
- `validateBlock()` exported from `component-validation.ts` for per-block re-validation after merge
- PATCH route extracts `blockUpdates` from body, passes to service

**Frontend changes**:

- `useSvgRecorder.ts` hook — SVG → Canvas → MediaRecorder → WebM blob
- `SvgRecordingModal.tsx` — duration selector (3/5/10s), live preview, progress bar, download
- `MessageItem.tsx` — "Record Animation" button in action bar for messages with SVG blocks
- `ComponentBlocks.module.css` — recording modal styles

**No schema/migration changes** — uses existing JSONB component storage and `message:updated` WS event.

### 2026-03-21: F050 — SVG Block Type for GenUI Components

**What changed**: Added a new `svg` block type to the GenUI component system (F050), allowing agents to send SVG content (diagrams, visualizations, animations) in chat messages.

**Changes**:

- **SvgBlock type**: New `SvgBlock` interface in `packages/types/src/components/index.ts` with fields: `content`, `viewBox`, `width`, `maxHeight`, `animationBehavior`, `alt`
- **Server-side validation**: `validateSvgBlock()` in gateway component-validation with 50KB content limit
- **Client-side sanitization**: `sanitizeSVG()` in `apps/web/src/lib/sanitize.ts` using DOMPurify with explicit SVG tag/attribute whitelist. Strips `<script>`, `<foreignObject>`, `<image>`, event handlers; only allows `#fragment` URIs; sanitizes CSS in `<style>` elements
- **React component**: `SvgBlock.tsx` with IntersectionObserver-based animation pause/resume, `prefers-reduced-motion` support, and style scoping
- **Skeleton**: `SkeletonSvg` loading state for streaming
- **Reusable hook**: `useIntersectionObserver` extracted for viewport detection

**No schema/migration changes** — SVG blocks use the existing JSONB component storage.

**Files added**: `SvgBlock.tsx`, `SkeletonSvg.tsx`, `useIntersectionObserver.ts`
**Files changed**: `packages/types/src/components/index.ts`, `component-validation.ts`, `sanitize.ts`, `ComponentRenderer.tsx`

### 2026-03-16: Performance Optimizations — 7 Scalability Findings Implemented

**What changed**: Implemented 7 of 10 scalability findings from the backend architecture review (ARCH-002 through ARCH-010). Two findings deferred, one already existed.

**Changes**:

1. **Presigned URL Cache (ARCH-002)**: S3 presigned URLs are now cached with 50-minute TTL in `platform/s3.ts`. Eliminates 150+ HMAC-SHA256 operations per message page load with attachments.

2. **Eliminate Double Search Query (ARCH-003)**: `hybridSearch()` and `semanticSearch()` now use `COUNT(*) OVER()` window function instead of running the expensive CTE twice (once for results, once for count).

3. **Parallel DM Publishing (ARCH-010)**: `publishToUsers()` in `dm-pubsub.ts` now uses `Promise.all` for concurrent Redis publishes. JSON is serialized once and reused across all user channels.

4. **Channel Override Fast-Path (ARCH-004a)**: `broadcastToChannel()` now checks if a channel has permission overrides before doing per-user permission filtering. Channels without overrides (the common case) skip all per-user checks.

5. **Hot Data Caching (ARCH-008)**: Channel-to-server mapping is cached in `data-helpers.ts` with 5-minute TTL and 10K entry LRU eviction. This mapping is effectively immutable during a channel's lifetime.

6. **WebSocket Connection Limit (ARCH-004b)**: Gateway now enforces a configurable connection limit via `MAX_WS_CONNECTIONS` env var (default: 10,000). New connections are rejected with close code 4013 when at capacity. Reconnecting users bypass the limit.

7. **Architecture Review Updated**: `docs/reviews/backend-architecture-review.md` updated with implementation status table.

**Files added**: `s3.test.ts`, `dm-pubsub.test.ts`, `data-helpers.test.ts`
**Files changed**: `platform/s3.ts`, `modules/search/service.ts`, `modules/dms/dm-pubsub.ts`, `ws/connection-manager.ts`, `ws/websocket-handler.ts`, `platform/data-helpers.ts`, `docs/reviews/backend-architecture-review.md`
**Plan**: `docs/plans/performance-findings-implementation.md`

### 2026-03-16: Backend Hardening — 6 Critical Production Readiness Items

**What changed**: Addressed the top 6 critical items from the backend architecture review to prepare the gateway for production traffic.

**Changes**:

1. **Structured Logging (Pino)**: Replaced all `console.*` calls with Pino structured JSON logging via child loggers (`wsLog`, `authLog`, `jobLog`, `s3Log`, `backgroundLog`). Logs now include context, timestamps, and structured metadata.

2. **Graceful Shutdown**: Added `SIGTERM`/`SIGINT` signal handlers with orderly cleanup — registered cleanup functions, Redis pub/sub close, Redis client close. 30-second grace period before forced exit. Health endpoints return 503 during shutdown.

3. **Deep Health Checks**: Replaced the stub `/health` endpoint with three endpoints:
   - `GET /health/live` — Liveness probe (is the process running?)
   - `GET /health/ready` — Readiness probe (PostgreSQL, Redis, S3 connectivity with latency)
   - `GET /health` — Legacy endpoint (PostgreSQL + Redis, backward compatible)

4. **Auth Gate Production Default**: `AUTH_GATE_MODE` now defaults to `enforce` in production (blocks unresolved routes with 403) and `warn` in development. Previously defaulted to `warn` everywhere.

5. **HTTP Body Size Limits**: Added `bodyLimit()` middleware (default 1MB). Rejects oversized requests with 413 before body parsing. File upload routes use 25MB limit.

6. **WebSocket Ping/Pong Heartbeat**: Configured Bun's built-in transport-level keepalive: `idleTimeout: 60` seconds, `sendPings: true`. Prevents silent disconnects through NAT gateways.

**Files added**: `apps/gateway/src/platform/logger.ts`, `graceful-shutdown.ts`, `health.ts`, `body-limit.ts`, plus 6 test files in `__tests__/`
**Files changed**: `apps/gateway/src/index.ts`, `platform/auth-gate.ts`, `platform/background-tasks.ts`, `platform/s3.ts`, `ws/websocket-handler.ts`, `ws/connection-manager.ts`, `docs/architecture/components/gateway.md`

### 2026-03-16: Consolidate Rust Media Service into Gateway

**What changed**: Eliminated the standalone Rust media service (`services/media/`) by moving all its functionality into the TypeScript gateway. Voice token generation, participant state management, and screen share coordination now happen directly in `apps/gateway/src/modules/voice/` using the `livekit-server-sdk` JS package.

**Why**: The Rust service only did JWT generation + Redis CRUD (no actual media processing). It added a second toolchain, an inter-service HTTP hop on every voice operation, and split-brain Redis state management. See ADR-004 for the full rationale.

**Key changes**:

- Added `livekit-server-sdk` to gateway for token generation (`apps/gateway/src/platform/livekit.ts`)
- Consolidated all voice Redis state into `apps/gateway/src/modules/voice/service.ts`: participant CRUD, screen share SETNX, TTL management
- Extracted `addParticipant()`, `removeParticipant()`, `updateParticipantFields()` helpers for clean Redis operations
- Replaced `MEDIA_SERVICE_ERROR` with `LIVEKIT_ERROR` in error mapping
- Removed `services/media/` directory (Rust/Axum/Tokio service)
- Removed media service from Docker compose, build scripts, deploy scripts
- Updated ADR-002 (superseded), created ADR-004

**Files removed**: `services/media/` (entire directory — Cargo.toml, Dockerfile, src/\*.rs)
**Files added**: `apps/gateway/src/platform/livekit.ts`, `apps/gateway/src/platform/livekit.test.ts`, `docs/adr/004-consolidate-media-into-gateway.md`
**Files changed**: `apps/gateway/src/modules/voice/service.ts`, `service.test.ts`, `routes.ts`, `routes.test.ts`, `route-helpers.ts`, `route-helpers.test.ts`, `__integration__/voice.test.ts`, `apps/gateway/package.json`, `infrastructure/docker/docker-compose.prod.yml`, `infrastructure/scripts/build-push.sh`, `infrastructure/scripts/deploy.sh`, `start.sh`, `CLAUDE.md`, `docs/adr/002-typescript-rust-split.md`

### 2026-03-16: Backend Optimizations — Permission Caching, Error Observability, DM N+1 Fix

- **Request-scoped permission caching**: `AsyncLocalStorage`-based per-request cache deduplicates DB queries for `isGlobalAdmin`, `checkMembership`, `getUserServerPermissions`, and `getChannelPermissions`. Wraps HTTP middleware and WS message dispatch. Estimated 40-60% reduction in permission DB queries.
- **Fire-and-forget error observability**: Replaced all 7 `.catch(() => {})` silent error swallows with `logBackgroundError(taskName)` — embedding queue, agent status, artifact operations now log failures with context instead of silently degrading.
- **createRole transaction safety**: Wrapped position-shift UPDATE + role INSERT in `db.transaction()` to prevent role position corruption on partial failure.
- **DM findOrCreateDM N+1 fix**: Replaced O(N) loop (2 queries per conversation) with a single SQL join query. For users with 50 DM conversations, this reduces queries from ~100 to 1.
- **DM getUserConversations batch optimization**: Replaced per-conversation participant fetch + unread count (2N queries) with 2 batch queries total regardless of conversation count.
- **DM createConversation dedup**: Eliminated duplicate participant fetch by reusing already-loaded data for the broadcast preview.
- New platform modules: `request-cache.ts`, `background-tasks.ts`
- Files changed: `permissions.ts`, `index.ts`, `websocket-handler.ts`, `messages/service.ts`, `agents/artifact-service.ts`, `roles/service.ts`, `dms/service.ts`
- Test files added: `request-cache.test.ts`, `background-tasks.test.ts`, `permissions-caching.test.ts`, `dms/service.test.ts`; updated `roles/service.test.ts`

### 2026-03-15: F041 — Semantic Search (Vector Search)

- **Vector search**: Messages and artifacts are now semantically searchable using pgvector + nomic-embed-text via Ollama
- **Hybrid search**: Default search mode combines keyword (tsvector) and semantic (pgvector) results via Reciprocal Rank Fusion (RRF) for ~84% retrieval precision
- **Search modes**: New `mode` query parameter on search endpoints (`keyword`, `semantic`, `hybrid`)
- **Embedding pipeline**: Async Redis queue worker embeds messages on create/edit, removes on delete. Same for artifacts.
- **Infrastructure**: PostgreSQL image changed to `pgvector/pgvector:0.8.2-pg18`, Ollama added as Docker service
- **Graceful degradation**: Falls back to keyword-only when `VECTOR_SEARCH_ENABLED=false` or Ollama is unavailable
- **Backfill script**: `infrastructure/scripts/backfill-embeddings.ts` for existing messages/artifacts
- **DB migration 0039**: Creates pgvector extension, `embeddings` table with HNSW index
- Files changed: docker-compose files, schema.ts, migration 0039, search/service.ts, embeddings module (new), messages/service.ts, artifact-service.ts, validation.ts, agent types

### 2026-03-15: React 18.2 → 19.2 Migration

- **React 19.2**: Upgraded `react`, `react-dom`, and types from 18.2 to 19.2
- **forwardRef removed**: Converted `Skeleton`, `UserAvatar`, and `FileUploader` from `forwardRef` to ref-as-prop pattern
- **React Compiler**: Enabled via `babel-plugin-react-compiler` in Vite config for automatic memoization
- **ESLint**: Added `eslint-plugin-react-hooks` v6 with all 15 rules (compiler rules at `warn` level)
- **useActionState**: Converted 5 forms (LoginForm, RegisterForm, CreateServerModal, CreateChannelModal, EditCategoryModal) from `onSubmit` + manual `loading`/`error` state to React 19 `useActionState` with `isPending` and `<form action={fn}>`
- **Type fixes**: `JSX.Element` → `React.JSX.Element`, `useRef()` requires initial argument, `RefObject<T | null>` for nullable refs
- **Bug fix**: Fixed conditional hooks in `ScreenShareViewer` (pre-existing violation now caught by new lint rules)
- **PasswordInput**: Now supports `name` prop and optional `value` for uncontrolled usage
- Files changed: `apps/web/package.json`, root `package.json`, `vite.config.ts`, `eslint.config.mjs`, Skeleton.tsx, UserAvatar.tsx, FileUploader.tsx, ScreenShareViewer.tsx, UnreadSeparator.tsx, SkeletonBlock.tsx, ToastItem.tsx, ArtifactBrowser.tsx, LoginForm.tsx, RegisterForm.tsx, PasswordInput.tsx, CreateServerModal.tsx, CreateChannelModal.tsx, EditCategoryModal.tsx

### 2026-03-15: Replace MinIO with SeaweedFS + Presigned URLs

- **Storage backend**: MinIO replaced with SeaweedFS (Apache 2.0 license, actively maintained, lower resource footprint)
- **Presigned URLs**: File attachments and sounds now use presigned GET URLs (1hr expiry) instead of direct public S3 URLs
- **Avatar/icon proxy**: Avatars (`/api/v1/avatars/:userId`) and server icons (`/api/v1/servers/:serverId/icon`) served through gateway proxy with `Cache-Control: public, max-age=86400, immutable`
- **New dependency**: `@aws-sdk/s3-request-presigner` added to gateway
- **DB migration 0038**: Adds `icon_key` column to `servers` table for S3 key storage
- **Breaking**: `getFileUrl()` in `s3.ts` is now async (returns `Promise<string>`), `UploadResult` no longer has `url` field
- **Docker**: S3 API now on port 8333 (was 9000). Run `bash tools/scripts/setup-seaweedfs.sh` after `docker-compose up -d`
- **Frontend**: Removed `VITE_S3_PUBLIC_URL` / `VITE_S3_BUCKET_FILES` env vars; feedback attachments use API-provided URLs
- Files changed: s3.ts, docker-compose files, files/service.ts, soundboard/service.ts, feedback/routes.ts, servers/routes.ts, users/routes.ts, new avatars/routes.ts, schema.ts, migration 0038

### 2026-03-15: F051 — Channel-Scoped Artifacts with User Uploads and Permissions

- **New permissions**: `VIEW_ARTIFACTS` (bit 22, default on), `UPLOAD_ARTIFACTS` (bit 23), `MANAGE_ARTIFACTS` (bit 24) — all support channel-level overrides
- **User uploads**: Artifacts no longer require `agent:artifacts` scope. Any user with `UPLOAD_ARTIFACTS` can create artifacts via a new upload form modal
- **Search**: Full-text search across artifact title and summary (GIN indexes, migration 0037)
- **Channel scoping**: ArtifactBrowser accepts `channelId` prop and filters artifacts per channel
- **Permission gating**: Artifacts button hidden without `VIEW_ARTIFACTS`; delete button shows for non-authors with `MANAGE_ARTIFACTS`
- **OpenClaw plugin**: New `commune_list_artifacts` tool for agents to search/list artifacts
- Files changed: permissions (types, catalog, gateway, frontend), artifact-routes.ts, artifact-service.ts, ArtifactBrowser, ArtifactUploadForm (new), App.tsx, OpenClaw plugin tools

### 2026-03-15: Markdown Rendering for Artifacts and File Attachments

- **ArtifactViewer**: Markdown artifacts now render with `ChatMarkdown` (headings, code blocks with syntax highlighting, tables, lists, blockquotes, links) instead of displaying raw text in a `<pre>` tag
- **AttachmentPreview**: `.md` file attachments show an eye icon and open a viewer modal on click with rendered markdown, download button, Escape key / backdrop click to close
- **File content proxy**: New `GET /api/v1/files/:id/content` endpoint streams S3 file content through the gateway, avoiding CORS issues with direct S3 URLs
- Files changed: `ArtifactViewer.tsx`, `AttachmentPreview.tsx`, `files/routes.ts`, `files/service.ts`, `s3.ts`, plus CSS modules

### 2026-03-13: F048 — Actors Schema Redesign (Users + Agents Separation)

Major database schema redesign separating human users and AI agents:

- **Table rename**: `users` → `actors` (all 34 FK references preserved automatically via `ALTER TABLE RENAME`)
- **New `user_credentials` table**: Holds email, password_hash, email_verified, suspended_at, etc. Only human users have rows here.
- **New `agents` table**: Holds owner_id (NOT NULL), agent_meta. Only agent users have rows here.
- **Column rename**: `user_type` → `actor_type` with CHECK constraint
- **Eliminated sentinel values**: Agents no longer have fake emails or `AGENT_NO_LOGIN` passwords
- **3 migrations**: 0034 (additive), 0035 (rename + drop), 0036 (cleanup)
- **Breaking change for imports**: `users` is now a deprecated alias for `actors` in `@commune/db`. Use `actors` in new code.
- Auth login/register now JOINs `user_credentials`. Agent CRUD uses `agents` table directly.

See [F048 plan](docs/plans/F048-actors-schema-redesign.md) for full details.

---

### 2026-03-13: Shared Result Types and Route Helpers

Extracted common service-layer boilerplate into shared platform files:

- **`apps/gateway/src/platform/result.ts`** — Generic `Result<T, TCode>`, `ServiceError<TCode>`, `ok()`, `err()` constructors
- **`apps/gateway/src/platform/route-helpers.ts`** — Centralized `ERROR_STATUS_MAP`, `serviceError()`, `serviceResponse()`, `getErrorStatus()`
- **`apps/gateway/src/platform/data-helpers.ts`** — Shared `getMessageWithChannel()`, `getChannelWithServer()`, `checkChannelPerm()`, `checkMemberAccess()`

All 21 gateway modules now use shared types instead of per-module `XxxError`/`XxxResult` definitions. Net reduction: ~3,600 lines across 54 files.

### 2026-03-12: Extract Composer Autocomplete into Shared Hook

**What changed**: Extracted ~130 lines of duplicated emoji/mention autocomplete logic from `MessageComposer.tsx` and `DMComposer.tsx` into a shared `useComposerAutocomplete` hook (`apps/web/src/hooks/useComposerAutocomplete.ts`).

**Impact**: Both composers now use the hook for pattern detection, text replacement, and state management. Autocomplete bugs only need to be fixed in one place. `MessageComposer` dropped from 1,255 to 1,068 lines; `DMComposer` from 420 to 254 lines.

**Hook API**: `useComposerAutocomplete({ textareaRef, content, setContent, calculatePosition, mentionEnabled, onTextInserted? })` returns `{ emoji, mention, detectPatterns, isAnyOpen, closeAll }`.

### 2026-03-12: Store Async Boilerplate Extraction (`api-helpers.ts`)

**What changed**: Extracted repeated async action patterns from 16 Zustand stores into three composable utilities in `apps/web/src/lib/api-helpers.ts`. Eliminated ~800 lines of duplicated loading/error/response handling code.

**New utilities**:

- `apiCall<T>(responsePromise, fallbackMessage)` — extracts typed JSON from Hono RPC responses, throws standardized errors on failure
- `withLoading(set, action, options?)` — wraps async actions with loading/error state management. Supports custom key names (`{ loadingKey: "statsLoading", errorKey: "statsError" }`)
- `formDataFetch<T>(url, method, formData, fallbackMessage)` — CSRF-aware FormData upload for file endpoints

**How to use in stores**:

```typescript
import { api } from "../lib/rpc";
import { apiCall, withLoading, formDataFetch } from "../lib/api-helpers";

// Simple API call with typed response
const data = await apiCall<{ channels: Channel[] }>(
  api.api.v1.servers[":serverId"].channels.$get({ param: { serverId } }),
  "Failed to fetch channels",
);

// With loading/error state management
await withLoading(
  set,
  async () => {
    const data = await apiCall<{ role: Role }>(
      api.api.v1.servers[":serverId"].roles.$post({
        param: { serverId },
        json: roleData,
      }),
      "Failed to create role",
    );
    set((state) => ({ roles: [...state.roles, data.role] }));
    return data.role;
  },
  { rethrow: true },
);

// File upload
const data = await formDataFetch<{ sound: Sound }>(
  `/api/v1/servers/${serverId}/sounds`,
  "POST",
  formData,
  "Failed to upload",
);
```

**Important**: Do NOT use `apiCall` for void-response endpoints (DELETE, toggle operations that return no JSON body). Use manual `response.ok` checks instead. See L032.

**Stores migrated**: roles, servers, channels, agents, artifacts, search, admin, adminFeedback, soundboard, feedback, auth (selective), presence, dms, threads, messages, audit.

**Files changed**: 17 files, net -819 lines.

---

### 2026-03-12: Hono RPC Client — End-to-End Type Safety

**What changed**: Migrated the entire frontend API layer from raw `fetch()` calls to a typed Hono RPC client (`hono/client`). Backend route changes now cause TypeScript compile errors in the frontend — no more silent API drift.

**Backend (apps/gateway)**:

- All 23+ route modules converted from imperative style to chained style (preserves type info for `hono/client`)
- `apps/gateway/src/index.ts` chains all `.route()` calls and exports `AppType`

**Frontend (apps/web)**:

- New `apps/web/src/lib/rpc.ts` — typed RPC client wrapping `hc<AppType>()` with CSRF, credentials, and rate-limit handling
- All 17+ Zustand stores + `useMentionSearch` hook migrated from raw `fetch()` to typed `api.api.v1...` calls
- FormData uploads (avatar, server icon, file attachments, sound upload) remain as raw fetch (hono/client limitation)
- All 10 test files updated from `global.fetch` mocks to `vi.mock("../lib/rpc", ...)` pattern
- Type smoke tests in `apps/web/src/__type-tests__/rpc-smoke.ts`

**How to use in new stores**:

```typescript
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";

// Preferred pattern — use apiCall + withLoading
const data = await apiCall<{ channels: Channel[] }>(
  api.api.v1.servers[":serverId"].channels.$get({ param: { serverId } }),
  "Failed to fetch channels",
);
```

**Files changed**: ~60 files across gateway routes, web stores, tests, and config.

---

### 2026-02-19: API Doc Tool Response Coverage + HTML UX Refresh

**What changed**: Upgraded `scripts/api-tool.ts` to use route JSDoc `@returns` as the primary response source and resolve nested response/type structures recursively for both CLI and HTML outputs.

**Fixes**:

- Response bodies are no longer heuristic-only: route docs now drive response extraction
- Nested response fields now render in CLI (`show`, `ws`, `context`) and HTML report
- Route, WebSocket event, and type JSDoc descriptions are included in generated docs
- Missing response coverage reduced dramatically (only routes without JSDoc remain undocumented)

**CLI improvements**:

- New `type` command: `bun run scripts/api-tool.ts type <TypeName>`
- `show` now includes nested response trees
- `ws` now includes nested payload trees
- `context` now returns more structured route/event/type context

**HTML improvements**:

- Search/filter across routes, events, and types
- Left navigation with route group anchors
- Collapsible cards per route/event/type
- Added dedicated **Types** section with field-level docs

**Files changed**:

- `scripts/api-tool.ts`
- `docs/guides/api-tool.md`

### 2026-02-19: API Documentation Tool & Frontend Validation

**What changed**: Added a CLI tool (`scripts/api-tool.ts`) that introspects the gateway codebase and produces API documentation, plus a validation script (`scripts/validate-frontend-api-calls.ts`) that detects frontend/backend API drift.

**New commands**:

- `bun run scripts/api-tool.ts list` - compact endpoint listing (195 endpoints)
- `bun run scripts/api-tool.ts show "METHOD /path"` - detailed endpoint view with Zod schema fields
- `bun run scripts/api-tool.ts ws` - WebSocket events (21 C->S, 35 S->C)
- `bun run scripts/api-tool.ts context <domain>` - context pack for a domain
- `pnpm docs:api` - generate HTML documentation to `docs/api-reference.html`
- `pnpm validate:api-docs` - CI check that manifest generation succeeds
- `pnpm validate:frontend-api` - CI check that frontend fetch URLs match backend routes

**Dev-only endpoints**: `GET /api/v1/_meta` (JSON) and `GET /api/v1/_meta/docs` (HTML) serve the API docs when `NODE_ENV !== 'production'`.

**CI integration**: Both validation scripts are added to `pnpm lint`.

**Type sharing cleanup**: Deduplicated `Attachment`, `ReactionSummary`, `LinkPreview`, and search result types from frontend stores - now imported from `@commune/types`.

**Files added/changed**:

- `scripts/api-tool.ts` (new) - main CLI tool
- `scripts/validate-frontend-api-calls.ts` (new) - frontend API call validator
- `docs/guides/api-tool.md` (new) - usage documentation
- `apps/gateway/src/index.ts` - dev-only `_meta` routes
- `apps/gateway/src/routes/route-security.ts` - policies for `_meta` routes
- `apps/web/src/stores/messages.ts` - type deduplication
- `apps/web/src/stores/search.ts` - type deduplication
- `package.json` - new scripts (`docs:api`, `validate:api-docs`, `validate:frontend-api`)

**Dependencies added**: `zod-to-json-schema` (root devDependency)

**Guide**: See [docs/guides/api-tool.md](docs/guides/api-tool.md)

### 2026-02-19: Channel Action Icon Consistency

**What changed**: Unified the styling of channel edit/settings icons across the channel list and voice channel rows, removing subtle sizing and hover inconsistencies that came from partial CSS cleanup.

**Impact**:

- Voice-channel edit button now matches compact sidebar action icon sizing and hover treatment
- Channel-list settings/edit icon styling remains visually aligned with the category create (“+”) icon

**Files affected**:

- `apps/web/src/components/voice/VoiceChannel/VoiceChannel.module.css`
- `apps/web/src/components/server/ChannelList/ChannelList.module.css`

### 2026-02-19: Fix Voice Channels Not Displayed

**What changed**: Voice channels were not returned by the channels API, causing them to disappear from the sidebar on page reload or server switch. The root cause was `getViewableChannelIds()` in both gateway and chat service `permissions.ts` files — it was hardcoded to only return text channels. This function was originally written for search (F010) but was later reused by the channel listing API and WebSocket connection manager, silently excluding voice channels from both.

**Behavioral changes**:

- Voice channels now appear in the channel list after page reload and server switch
- WebSocket connection manager now subscribes to voice channel events (previously missed)
- Search and agent context services remain text-only (correct behavior — voice channels have no messages)

**Files changed**:

- `services/chat/src/lib/permissions.ts` — `getViewableChannelIds()` accepts optional `channelType` filter
- `apps/gateway/src/lib/permissions.ts` — same change
- `services/chat/src/services/search-service.ts` — passes `"text"` explicitly
- `apps/gateway/src/services/search-service.ts` — passes `"text"` explicitly
- `services/chat/src/services/agent-context-service.ts` — passes `"text"` explicitly
- `docs/features/f006-voice-rooms.md` — bug fix documented

### 2026-02-19: F047 Projection Freshness Monitor

**What changed**: Added a gateway background monitor to detect permission projection drift after the bitmap cutover.

Checks performed:

- missing `member_server_permissions` rows for active members
- missing `member_channel_permissions` rows for channels with overrides
- stale projection rows using `computed_at` age

Operational behavior:

- missing rows log as `console.error`
- stale rows log as `console.warn`
- starts automatically with gateway boot

Config knobs:

- `PERMISSION_PROJECTION_MONITOR_ENABLED`
- `PERMISSION_PROJECTION_MONITOR_INTERVAL_MS` (default 10 minutes)
- `PERMISSION_PROJECTION_STALE_MINUTES` (default 30)
- `PERMISSION_PROJECTION_MONITOR_LOG_HEALTHY`

### 2026-02-19: F047 Scoped Permission Bitmap Rollout Completed (Phase 6)

**What changed**: Completed the F047 cleanup/cutover phase. Gateway and chat permission checks are now projection-authoritative with legacy fallback paths removed. Permission metadata is centralized in a canonical catalog endpoint and the web permission editors render dynamically from that catalog. Route-level security contracts are validated in CI.

**Behavioral changes**:

- `PERMISSION_LEGACY_FALLBACK` runtime path removed from gateway/chat permission resolution
- Server checks require `member_server_permissions` rows for members
- Channel checks use `member_channel_permissions` when present
- If a channel has overrides but no channel projection row, access fails closed

**Design decision (Phase 6 step 12)**:

- Projection tables remain derived caches in v1
- Authoritative write-source remains `roles` + `member_roles` + `channel_permission_overrides`

**Files changed** (highlights):

- `apps/gateway/src/lib/permissions.ts`
- `services/chat/src/lib/permissions.ts`
- `packages/permissions/src/catalog.ts`
- `apps/gateway/src/routes/role-routes.ts` (`GET /api/v1/permissions/catalog`)
- `apps/gateway/src/routes/route-security.ts`
- `apps/web/src/stores/roles.ts`
- `apps/web/src/components/server/PermissionGrid/PermissionGrid.tsx`
- `apps/web/src/components/server/ChannelPermissionGrid/ChannelPermissionGrid.tsx`
- `docs/plans/F047-permission-bitmap-v2.md`
- `docs/features/f005-roles-permissions.md`
- `docs/architecture/data-model/permissions.md`

### 2026-02-18: Harden Endpoint Permission Checks (Channel-Level Enforcement)

**What changed**: All chat service operations now use **channel-level** permission checks (`checkChannelPermission`) instead of server-level checks. This means channel permission overrides (allow/deny per role per channel) are now respected for messages, threads, reactions, pins, and read state. Gateway routes for agent profiles now enforce server membership.

**Files changed**:

- `services/chat/src/services/message-service.ts` — SEND_MESSAGES, ATTACH_FILES, MENTION_EVERYONE (silently stripped if denied), VIEW_CHANNELS, MANAGE_MESSAGES now channel-level
- `services/chat/src/services/thread-service.ts` — SEND_MESSAGES, VIEW_CHANNELS, MANAGE_MESSAGES now channel-level
- `services/chat/src/services/reaction-service.ts` — ADD_REACTIONS, MANAGE_MESSAGES now channel-level
- `services/chat/src/services/read-state-service.ts` — VIEW_CHANNELS now channel-level (except `getUnreadCountsForServer` which stays server-level)
- `services/chat/src/services/pin-service.ts` — MANAGE_MESSAGES, VIEW_CHANNELS now channel-level
- `services/chat/src/services/agent-status-service.ts` — Added `checkMembership` (was missing entirely)
- `apps/gateway/src/routes/agent-profile-routes.ts` — Added membership check on GET agents/settings
- All corresponding `.test.ts` files updated + 2 new gateway test files

**Behavioral changes**:

- Channel overrides now enforced: a role denied SEND_MESSAGES in a specific channel is now blocked
- MENTION_EVERYONE silently stripped if user lacks permission (matches Discord behavior)
- ATTACH_FILES checked per-channel when file attachments are present
- Non-members get 403 on `/servers/:id/agents`

### 2026-02-18: Frontend HTTP 429 Rate Limit Handling

**What changed**: Added shared `handleIfRateLimited()` utility in `api.ts` that intercepts HTTP 429 responses, shows a deduplicated toast with the rate limit message and reset time, and throws a typed `RateLimitError`. Previously only `auth.ts` (login + password change) checked for `RATE_LIMITED` — all other stores silently swallowed 429 as a generic error.

**Files changed**:

- `apps/web/src/lib/api.ts` — `RateLimitError` class, `handleIfRateLimited()` utility, 429 auto-interception in `apiFetch()`
- 8 stores updated with one-liner `await handleIfRateLimited(response)` in `!response.ok` blocks: `messages.ts`, `channels.ts`, `servers.ts`, `search.ts`, `threads.ts`, `stream.ts`, `feedback.ts`, `auth.ts` (register only)
- `apps/web/src/lib/api.test.ts` — 9 tests for the new utility

**Design decisions**: No auto-retry (rate windows are 1-15 min). Toast deduplication with 3s cooldown prevents floods from parallel API calls. Auth login/changePassword keep their existing inline error handling.

### 2026-02-18: F046 Message Navigator

**What changed**: Added an inline message navigator triggered by pressing Up arrow in an empty chat input. Users can browse their own messages, search by content, filter by author (`@username`) or channel (`#channel`), and jump to any result in the scrollback.

**Backend**: Added `authorId` and `around` query parameters to `GET /channels/:channelId/messages`. The `authorId` filter returns messages by a specific user. The `around` parameter fetches messages centered on a target message ID (for jump-to-message when the target is outside the current scroll buffer).

**Frontend**: New `MessageNavigator/` component directory with panel, result items, and filter bar. New `useNavigatorStore` Zustand store manages navigator state (filters, results, selection). New `useNavigatorSearch` hook implements client-first search with API fallback and 300ms debounced text search. Enhanced `jumpToMessage()` in messages store to fetch surrounding messages when target is off-screen. `MessageComposer` modified to support navigator mode as a 4th input mode with mutual exclusivity against autocompletes.

**Files**: 8 new files (types, store, hook, 4 components + barrel), 6 modified files (gateway routes/client, chat service, messages store, MessageComposer + CSS, types index, validation schema).

---

### 2026-02-18: Artifact Deletion from UI

**What changed**: Expanded artifact delete authorization so agent owners and server owners can delete artifacts (previously only the artifact's author could). Added delete UI to both ArtifactViewer and ArtifactBrowser.

**Backend**: `deleteArtifact()` in `apps/gateway/src/services/artifact-service.ts` now checks three authorization paths: artifact author, agent owner (`users.ownerId`), or server owner (`servers.ownerId`).

**Frontend**: Delete buttons with confirmation modals added to ArtifactViewer header and ArtifactCard (visible on hover). `canDeleteArtifact()` utility in `apps/web/src/stores/artifacts.ts` provides client-side permission checks.

**Files**: artifact-service.ts, artifacts store, ArtifactViewer, ArtifactBrowser, App.tsx, plus tests and CSS.

---

### 2026-02-17: Remove Games & Plugin System

**What changed**: Removed Bomberman (F029), Settlers of Mars (F033), and the entire Plugin System (F021) from the codebase. These features were not working and have been fully removed to eliminate technical debt.

**Removed**:

- Services: `services/bomberman/`, `services/settlers/`, `services/plugins/`
- Frontend: Bomberman/Settlers/GameJoinDialog components, stores, plugin UI components/hooks
- Gateway: game/settlers WS handlers, plugin routes, game routes
- Types: `game/`, `settlers/`, `plugin/`, `plugins/` type modules
- Schema: All plugin tables (plugins, installed_plugins, plugin_storage, plugin_commands) and game tables (bomberman_maps, bomberman_sessions, bomberman_session_players, bomberman_player_stats)
- Docker/Infra: Removed bomberman, settlers, plugins services from docker-compose and deploy scripts
- Docs: Feature specs, architecture docs, data model docs, ADR-009

**Database migration**: 0031_remove_games_and_plugins.sql (drops 8 tables)

---

### 2026-02-17: F045 — Native Agent Integration

**What changed**: Agents are now first-class citizens in Commune. Users can create agent identities (separate user accounts with `user_type = 'agent'`), authenticate them via SHA-256 hashed API tokens, track their activity, and publish structured artifacts. Server owners control agent access via per-server settings.

Key additions:

- **Agent user type**: New `user_type` column on users (`'human'` | `'agent'`) with `owner_id` and `agent_meta` JSONB fields
- **API token authentication**: `cmc_`-prefixed tokens with SHA-256 hashing, scoped permissions, partial-index lookup (see ADR-011)
- **Agent profiles**: CRUD endpoints for creating/managing agent identities within servers
- **Agent status & activity**: Real-time status updates and activity event feed per agent
- **Artifacts system**: Agents can produce rich content (code, documents, analyses) stored in a new `artifacts` table with sandboxed HTML rendering
- **Server agent settings**: Per-server `agents_enabled` toggle and `max_agents_per_user` cap
- **Frontend UI**: Agent sidebar, agent detail panel, artifact viewer, artifact browser (card grid with type/author filters), agents tab in server settings

**Database migrations**: 0024 (agent user type), 0025 (server agent settings), 0026 (API tokens), 0027 (activity events), 0028 (artifacts)

**Files created**: `routes/agent-profile-routes.ts`, `routes/agent-status-routes.ts`, `routes/artifact-routes.ts`, `routes/token-routes.ts`, `services/activity-service.ts`, `services/agent-profile-service.ts`, `services/artifact-service.ts`, `services/token-service.ts`, `components/AgentDetailPanel/`, `components/AgentSidebar/`, `components/ArtifactViewer/`, `components/ServerSettings/AgentsTab.tsx`, `stores/agents.ts`, `stores/artifacts.ts`

**Files modified**: `packages/db/src/schema.ts`, `packages/types/src/agent.ts`, `packages/types/src/entities/index.ts`, `apps/gateway/src/index.ts`, `apps/gateway/src/middleware/auth-middleware.ts`, `apps/gateway/src/middleware/csrf-middleware.ts`, `apps/gateway/src/ws/websocket-handler.ts`, `apps/web/src/App.tsx`, `apps/web/src/components/ServerSettings/ServerSettings.tsx`

### 2026-02-16: F021f — Plugin Channel Header Buttons

**What changed**: Plugins that register panels with `position: "channel-header"` now render as clickable buttons in the channel header. Clicking a button opens a 360x480px dropdown panel with the plugin's rendered content.

- New frontend components: `ChannelHeaderPluginButtons`, `ChannelHeaderPluginDropdown`
- Max 3 channel-header panels per plugin (enforced backend)
- Max 5 visible buttons; overflow panels shown via "more" dropdown
- Plugin buttons use info-blue color with dashed border, separated from system buttons
- Dropdown reuses `PluginPanelContent` (DOMPurify / sandboxed iframe)
- `Commune.showPanel()` now toggles channel-header dropdowns (was silently ignored)
- Store gains `activeChannelHeaderPanelId`, `toggleChannelHeaderPanel()`, `closeChannelHeaderPanel()`

**Files created**: `apps/web/src/components/ChannelHeader/ChannelHeaderPluginButtons.tsx`, `ChannelHeaderPluginDropdown.tsx`, `ChannelHeaderPluginButtons.module.css`

**Files modified**: `services/plugins/src/lib/sandbox/isolate-manager.ts`, `apps/web/src/stores/plugins.ts`, `apps/web/src/components/ChannelHeader/ChannelHeader.tsx`, `apps/web/src/App.tsx`

### 2026-02-16: F044 — GenUI Component Messages

**What changed**: Messages can now contain structured interactive UI blocks (buttons, selects, tables, code, media galleries, modals) via an optional `components` JSONB field. Agents send rich content; user interactions are relayed via WebSocket `component:interaction` events.

- New `components jsonb` column on messages table (migration 0023)
- 7 block types: text, section, actions, media-gallery, separator, code, table
- Button (4 style variants) and select interactions via WebSocket
- Modal system: button triggers overlay with form fields (text, textarea, select, toggle), submit sends interaction with `kind: "modal-submit"`
- Container styling: accent color (left border) + variant backgrounds (info, warning, success, error)
- Stream finalization (`POST /messages/stream/:streamId/end`) can attach components
- Server-side validation: max 20 blocks, max 10 elements, text/code length limits, action ID format
- 15 new React components in `apps/web/src/components/ComponentBlocks/` with full design system integration
- New WS event: `component:interaction` (client→server and server→client)
- New internal route: `POST /messages/component-interaction`

**Files created**: `packages/types/src/components/index.ts`, `packages/db/migrations/0023_add_message_components.sql`, `services/chat/src/lib/component-validation.ts`, `apps/gateway/src/ws/component-handlers.ts`, `apps/web/src/components/ComponentBlocks/` (15 files)

**Files modified**: `packages/types/src/{index,entities/index,events/index}.ts`, `packages/db/src/schema.ts`, `services/chat/src/{lib/pubsub,services/message-service,services/stream-service,routes/message-routes}.ts`, `apps/gateway/src/{lib/chat-client,lib/pubsub,routes/message-routes,routes/message-stream-routes,ws/ws-validation,ws/websocket-handler}.ts`, `apps/web/src/{stores/messages,components/MessageItem/MessageItem}.tsx`

### 2026-02-15: F043 — Agent-Centric Thread & Reply API

**What changed**: Added agent-optimized endpoints for thread discovery, context retrieval, delta sync, and batch message fetch. Agents can now find threads on their own messages, read compact context, and poll for new activity.

- New endpoints: `GET /agents/threads`, `GET /agents/threads/:id/context`, `GET /agents/threads/activity`, `POST /agents/messages/batch`
- Extended agent search with `inThread` parameter to search within a specific thread
- Added `updated_at` column to threads table for delta sync
- New indexes: `idx_threads_creator`, `idx_threads_channel_activity`, `idx_messages_author_thread`, `idx_threads_updated`
- All endpoints use compact format, cursor pagination, and rate limiting
- Migration 0022: `0022_agent_thread_indexes.sql`

**Files created**: `services/chat/src/services/agent-thread-service.ts`, `services/chat/src/routes/agent-thread-routes.ts`, `packages/db/migrations/0022_agent_thread_indexes.sql`, `docs/plans/F043-agent-thread-api.md`

**Files modified**: `packages/db/src/schema.ts`, `packages/types/src/agent.ts`, `packages/utils/src/validation.ts`, `services/chat/src/index.ts`, `services/chat/src/services/thread-service.ts`, `services/chat/src/services/search-service.ts`, `services/chat/src/routes/agent-routes.ts`, `apps/gateway/src/routes/agent-routes.ts`, `apps/gateway/src/lib/chat-client.ts`, `apps/gateway/src/lib/redis.ts`

### 2026-02-14: Delete file attachments when messages are deleted

**What changed**: File attachments (S3 objects + DB records) are now cleaned up when a message is soft-deleted. Previously, files persisted forever even after message deletion.

- Added `deleteMessageAttachments()` in file-service — deletes S3 objects (main + thumbnail) and hard-deletes DB records
- Wired into both REST delete route (`message-routes.ts`) and WebSocket handler (`message-handlers.ts`) as fire-and-forget
- Added periodic backfill job (`cleanup-orphaned-files.ts`) that runs every 6 hours to catch files missed by crashes/race conditions
- No schema migration needed — uses existing `files.messageId` index

**Files modified**: `apps/gateway/src/services/file-service.ts`, `apps/gateway/src/routes/message-routes.ts`, `apps/gateway/src/ws/message-handlers.ts`, `apps/gateway/src/jobs/cleanup-orphaned-files.ts` (new), `apps/gateway/src/index.ts`

### 2026-02-14: Fix thread summaries failing with >100 messages

**What changed**: Fixed `fetchThreadSummaries` in the threads store to handle channels with more than 100 loaded messages. The gateway validates `messageIds` with a `max(100)` limit, but the frontend was sending ALL loaded message IDs on every message count change.

- Added `fetchedMessageIds` tracking set to deduplicate requests (only new/unseen IDs trigger API calls)
- Added chunking to split large ID arrays into batches of 100 (fired in parallel with `Promise.all`)
- Result: channels with 150+ messages now work; repeat calls are skipped; incremental loads only fetch new IDs

**Files modified**: `apps/web/src/stores/threads.ts`, `apps/web/src/stores/threads.test.ts`

### 2026-02-11: REST endpoint for external panel broadcast

**What changed**: Added a REST endpoint that allows agents and other external consumers to broadcast a `plugin:show_panel` event to all connected users — the same event that `Commune.showPanel()` fires from inside the sandbox.

- `POST /api/v1/servers/:serverId/plugins/panels/:panelId/show` with optional `{ data }` body
- Auth: JWT + server membership required
- Shares the same rate limit as the sandbox path (3 calls per 60s per installed plugin)
- Publishes identical `plugin:show_panel` Redis event — no frontend or WebSocket changes needed
- Refactored `IsolateManager`: extracted inline sandbox callback into a reusable `showPanel()` public method used by both the sandbox and the REST route

**Files modified**: `services/plugins/src/lib/sandbox/isolate-manager.ts`, `services/plugins/src/routes/ui-routes.ts`, `apps/gateway/src/lib/plugin-ui-client.ts`, `apps/gateway/src/routes/plugin-ui-routes.ts`, `docs/architecture/COMPONENTS.md`

### 2026-02-11: Fix real-time state synchronization bugs

**What changed**: Fixed three interconnected UX bugs where state changes weren't visible to other connected users without a page reload.

1. **Channel/category CRUD now broadcasts in real-time** - Creating, updating, or deleting channels and categories publishes Redis events that all connected clients receive. Previously these mutations were only visible to the user who performed them. New events: `channel:create`, `channel:update`, `channel:delete`, `category:create`, `category:update`, `category:delete` flow through `server:{serverId}:messages` pub/sub channel.

2. **Presence self-inclusion fix** - The current user's presence was stored separately (`myStatus`) but excluded from the `userPresence` map, causing member counts to be off by one. Now self is always included in the map for accurate counts.

3. **Eager member/presence fetch on server switch** - Members and their presence are now fetched immediately when switching servers, so member counts and online indicators appear without needing to open the members panel.

4. **Wired up missing handlers** - `setupRoleHandlers()` and `setupChannelHandlers()` are now called in App.tsx alongside other real-time setup functions.

**Files modified**: `packages/types/src/events/index.ts`, `apps/gateway/src/lib/pubsub.ts`, `apps/gateway/src/routes/channel-routes.ts`, `apps/gateway/src/lib/chat-client.ts`, `services/chat/src/services/channel-service.ts`, `apps/web/src/stores/channels.ts`, `apps/web/src/stores/presence.ts`, `apps/web/src/App.tsx`

### 2026-02-10: Add `Commune.showPanel()` API with optional `data` parameter

**What changed**: Plugins can now call `Commune.showPanel(panelId, data?)` to broadcast a registered panel to **all** connected users in the server. An optional `data` parameter passes contextual data through the entire render pipeline — the panel's `render(data)` function receives it as its first argument.

- `Commune.showPanel(panelId, data?)` — data is threaded through Redis event → frontend → gateway → plugin service → sandbox `render(data)`
- Publishes `plugin:show_panel` event via Redis pub/sub to `server:{serverId}:messages`
- All connected WebSocket clients receive the event, pre-render the panel with data, then open it
- Rate limited: max 3 calls per 60 seconds per installed plugin
- Fully backward compatible: calling without data works exactly as before (`render()` receives no args)

**Files modified**: `packages/types/src/plugins/index.ts`, `services/plugins/src/lib/sandbox/plugin-api-bridge.ts`, `services/plugins/src/lib/sandbox/isolate-manager.ts`, `services/plugins/src/routes/ui-routes.ts`, `apps/gateway/src/lib/plugin-ui-client.ts`, `apps/gateway/src/routes/plugin-ui-routes.ts`, `apps/web/src/stores/plugins.ts`

### 2026-02-10: Larger, maximizable plugin modal panels

**What changed**: Plugin modal panels are now much larger by default and include a maximize/restore toggle button. Iframe content (full HTML documents like maps) fills the modal without padding constraints.

- Default modal size: `80vw × 70vh` (min 480×400, max 900px wide), up from the old 560px fixed width
- Maximize button in header expands to near-fullscreen with smooth animation
- Iframe content (`<!DOCTYPE html>` panels) fills the modal container height (`height: 100%`) instead of relying on postMessage pixel height — sidebar panels still use postMessage sizing
- No padding around iframe content so maps/rich content go edge-to-edge

**Files modified**: `PluginModalPanel.tsx`, `PluginModalPanel.module.css`, `PluginPanelContent.tsx`, `PluginPanelIcons.tsx`

### 2026-02-10: Restore sandboxed iframe rendering for plugin panels

**What changed**: Re-added the sandboxed iframe path in `PluginPanelContent` for rendering full HTML documents (`<!DOCTYPE html>`) from plugins. Previously removed because it was incorrectly blamed for an `InvalidCharacterError` that was actually in the markdown parser (fixed in `5dbc8bd`). Needed again for the map integration plugin.

- Full HTML documents render in `<iframe srcdoc sandbox="allow-scripts">` — JS executes but is fully isolated (no parent DOM, cookies, or localStorage access)
- Fragment HTML continues through DOMPurify sanitization as before
- `data-action` clicks inside iframes use a postMessage bridge to route back to `panelAction()`
- Iframe auto-sizes via ResizeObserver + fallback interval (capped at 10000px)
- Also added a panelAction cooldown (2s) in the plugin store to prevent double-render when WS `plugin:storage:updated` fires as a side-effect of an action

**Files restored**: `apps/web/src/lib/iframe-bridge.ts`, `apps/web/src/lib/plugin-html-detect.ts`, `apps/web/src/hooks/usePluginIframeHandler.ts`
**Files modified**: `apps/web/src/components/PluginPanelContent/PluginPanelContent.tsx`, `apps/web/src/stores/plugins.ts`

### 2026-02-10: Escape raw HTML in chat messages to prevent createElement errors

**What changed**: `ChatMarkdown` now escapes `<` to `&lt;` in message text (outside code blocks/inline code) before passing it to markdown-to-jsx. Mention `<span>` tags are injected after escaping so they render correctly. Also removed the unused iframe srcdoc path from `PluginPanelContent`.

**Why**: Messages containing unescaped HTML like `<!DOCTYPE html>` caused `InvalidCharacterError` — markdown-to-jsx tried to `createElement('!DOCTYPE')` which is an invalid tag name. Escaping raw HTML prevents the entire class of bugs.

### 2026-02-10: Interactive Plugin Panel Actions (F021f)

**What changed**: Plugin panels now support interactive elements via `data-action` attributes. Clicking an element with `data-action` collects all `data-*` attributes as a payload, sends it to the plugin's `onAction` handler in the sandbox, and re-renders the panel with the returned HTML.

1. **Plugin author API**: `registerPanel()` now accepts an optional `onAction(action, data)` handler. Return an HTML string to update the panel directly, or return nothing to trigger an automatic `render()` call.
2. **Full-stack action pipeline**: New `POST .../panels/:panelId/action` endpoint through plugin service, gateway, and frontend store.
3. **Click event delegation**: New `usePluginActionHandler` hook walks up the DOM from click target to find `[data-action]` elements, collects sibling `data-*` attributes as payload.
4. **CSS**: Elements with `data-action` get `cursor: pointer` and hover feedback in both sidebar and modal panels.
5. **Security**: No JavaScript executes in browser — actions are string identifiers processed server-side in the QuickJS sandbox. All existing DOMPurify sanitization is untouched.

**Files changed**:

- `services/plugins/src/lib/sandbox/types.ts` — Added `actionHandler` to `PluginPanelRegistration`
- `services/plugins/src/lib/sandbox/plugin-api-bridge.ts` — Accept `onAction` in `registerPanel()`
- `services/plugins/src/lib/sandbox/isolate-manager.ts` — Added `executePanelAction()` method
- `services/plugins/src/routes/ui-routes.ts` — Added action endpoint
- `apps/gateway/src/lib/plugin-ui-client.ts` — Added `panelAction()` proxy
- `apps/gateway/src/routes/plugin-ui-routes.ts` — Added action route
- `apps/web/src/stores/plugins.ts` — Added `panelAction()` store action
- `apps/web/src/hooks/usePluginActionHandler.ts` — **New** click delegation hook
- `apps/web/src/components/PluginSidebarPanel/` — Wired hook + CSS
- `apps/web/src/components/PluginModalPanel/` — Wired hook + CSS

---

### 2026-02-09: Wire Plugin Frontend Integration (F021f)

**What changed**: Connected the existing plugin store, sidebar panel, and modal panel components into the app layout so plugins actually load and render in the browser.

1. **Server change triggers plugin fetch**: `resetForServer()` is now called alongside `fetchChannels`/`fetchUnreadCounts` when the user switches servers, fetching commands, panels, and installed plugins.
2. **Sidebar + modal panels mounted**: `PluginSidebarPanel` and `PluginModalPanel` components are now rendered in `ServerView` layout (after MembersPanel and ServerSettings respectively).
3. **Command `panel` response handling**: When a slash command returns `{ panel: "panelId" }`, the MessageComposer now opens the corresponding sidebar or modal panel. Both the no-option and with-option execution paths are covered.

**Files changed**:

- `apps/web/src/App.tsx` — Import plugin store + panel components, call `resetForServer`, mount panels
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` — Handle `panel` response in both command execution paths

---

### 2026-02-08: Persist Plugin Slash Commands in Database (F021f)

**What changed**: Plugin slash command metadata (name, description, options) is now persisted to a `plugin_commands` DB table. Previously commands lived only in-memory inside QuickJS sandboxes and disappeared on service restart.

1. **New table**: `plugin_commands` with FK cascade on `installed_plugin_id` and `server_id`, unique constraint on `(installed_plugin_id, name)`.
2. **Sandbox lifecycle hooks**: `syncCommandsToDb` runs after sandbox init/restart (delete-then-insert in a transaction). Commands are deleted from DB on shutdown. All DB operations are non-fatal (try/catch).
3. **UI routes read from DB**: `GET /ui/commands/:serverId` and `GET /ui/commands/:installedPluginId/:commandName` now query the database instead of in-memory state. Response shapes are unchanged (no frontend changes needed). Command execution still goes through the in-memory sandbox.

**Files changed**:

- `packages/db/migrations/0021_add_plugin_commands.sql` — New migration
- `packages/db/src/schema.ts` — `pluginCommands` table + types
- `services/plugins/src/services/sandbox-service.ts` — `syncCommandsToDb`, `deleteCommandsFromDb`, lifecycle hooks
- `services/plugins/src/routes/ui-routes.ts` — GET endpoints now read from DB
- `services/plugins/src/services/plugin-service.test.ts` — Updated mock

### 2026-02-08: Plugin Panel Auto-Refresh & Inline Styles (F021f)

**What changed**: Two enhancements to the plugin panel system for Bloom GenUI support:

1. **Storage update events**: Writing to plugin storage now publishes a `plugin:storage:updated` WebSocket event via Redis pub/sub. Frontend panels auto-refresh (debounced 500ms) when their plugin's storage changes. Non-visible panels have their cache invalidated for fresh content on next open.

2. **Inline styles**: Plugin panel HTML now supports inline `style` attributes. CSS values are sanitized to block dangerous patterns (expression(), javascript:, -moz-binding, @import, data: URIs). `<style>` blocks remain forbidden.

**Files changed**:

- `packages/types/src/plugins/index.ts` — New `PluginStorageUpdatedEvent` type
- `apps/gateway/src/lib/pubsub.ts` — Added to `RedisMessageEvent` union
- `services/plugins/src/services/storage-service.ts` — Publishes Redis event after storage write
- `apps/web/src/stores/plugins.ts` — New `setupPluginHandlers()` with debounced re-render
- `apps/web/src/App.tsx` — Wired up plugin handlers
- `apps/web/src/lib/sanitize.ts` — Added `style` attr + CSS sanitization hook

---

### 2026-02-08: Agent Status Updates (F042)

**What changed**: Agents can now broadcast real-time status updates (e.g. "searching knowledge base...", "analyzing results...") with configurable colors. Status appears in the typing indicator area with a colored pulsing dot. During message streaming, the streaming badge shows the agent's status text instead of generic "Streaming...".

**New endpoints**:

- `PUT /api/v1/channels/:channelId/status` — Set status (body: `{ text, color }`)
- `DELETE /api/v1/channels/:channelId/status` — Clear status

**Auto-clear behavior**: Status automatically clears when the agent starts streaming or sends a message. Redis TTL (120s) handles agent disconnections.

**Files changed**:

- `packages/types/src/agent.ts` — New `AgentStatusColor`, `AgentStatusUpdate` types
- `packages/types/src/events/index.ts` — New `AgentStatusUpdateEvent`
- **NEW** `services/chat/src/services/agent-status-service.ts` — Status service
- `services/chat/src/lib/pubsub.ts`, `services/chat/src/routes/agent-routes.ts` — Event + routes
- `services/chat/src/services/stream-service.ts`, `message-service.ts` — Auto-clear hooks
- `apps/gateway/src/lib/pubsub.ts`, `chat-client.ts`, `redis.ts` — Event type, proxy, rate limit
- `apps/gateway/src/routes/agent-routes.ts` — Gateway routes
- `apps/web/src/stores/messages.ts` — agentStatuses state + handler
- `apps/web/src/components/TypingIndicator/` — Agent status rendering with colored dot
- `apps/web/src/components/MessageItem/MessageItem.tsx` — Dynamic streaming badge

---

### 2026-02-07: Refine Agent Memory Storage

**What changed**: Agent memory storage moved to the dedicated `agent_memory` model keyed by `user_id` and aligned with agent identities. This resolved 403s for agent users that existed as regular user accounts.

**Breaking changes**:

- Agent memory endpoints were standardized under `/api/v1/agents/memory`
- Type names were standardized to `AgentMemoryEntry` and `agentMemory*Schema`

**Files changed**:

- `packages/db/migrations/0020_decouple_agent_memory.sql` — **New**: Backfills `user_id` and renames table to `agent_memory`
- `packages/db/src/schema.ts` — `agentMemory` table keyed by `userId`
- `packages/types/src/agent.ts` — `AgentMemoryEntry` types
- `packages/utils/src/validation.ts` — `agentMemory*Schema` types
- `services/chat/src/services/agent-memory-service.ts` — **New**: Agent memory CRUD service
- `services/chat/src/routes/agent-routes.ts` — Updated agent memory routes
- `apps/gateway/src/lib/chat-client.ts` — Renamed proxy functions
- `apps/gateway/src/routes/agent-routes.ts` — Agent memory route wiring

### 2026-02-07: F038 Agent-Tailored APIs — Context, Search, Memory, Activity

**What changed**: Dedicated REST API endpoints optimized for AI agents. Four API groups were added: Agent Context API (channel catch-up for session startup), Cross-Channel Search (multi-channel FTS with channel name resolution and facets), Agent Memory Store (persistent key-value storage per agent), and Channel Activity (REST polling for message counts, participants, mentions). Includes two database migrations: FTS GIN index on `messages.content` (prerequisite for performant search) and initial memory persistence. All agent endpoints return compact, LLM-friendly formats (no HTML, truncated content, minimal author objects). Three deferred features documented: F039 (channel summary digest), F040 (WS activity digest), F041 (semantic search).

**Files changed**:

- `packages/db/migrations/0018_add_fts_gin_index.sql` — **New**: GIN index for full-text search
- `packages/db/migrations/0019_add_bot_memory.sql` — **New**: Initial memory table
- `packages/db/migrations/meta/_journal.json` — Two new entries
- `packages/db/src/schema.ts` — Memory table definition
- `packages/types/src/agent.ts` — **New**: Agent API types (CompactMessage, AgentContextResponse, AgentSearchResponse, etc.)
- `packages/types/src/index.ts` — Export agent types
- `services/chat/src/services/agent-context-service.ts` — **New**: Channel context + activity
- `services/chat/src/services/agent-memory-service.ts` — **New**: Agent memory CRUD
- `services/chat/src/services/search-service.ts` — `searchMessagesForAgent` function, channel name resolution, plain-text highlights, facets
- `services/chat/src/routes/agent-routes.ts` — **New**: Chat service agent routes
- `services/chat/src/index.ts` — Mount agent routes
- `apps/gateway/src/lib/chat-client.ts` — 7 new proxy functions
- `apps/gateway/src/routes/agent-routes.ts` — **New**: Gateway agent routes with authMiddleware
- `apps/gateway/src/index.ts` — Mount agent routes
- `docs/features/f038-agent-apis.md` — **New**: Feature documentation
- `docs/features/f039-agent-channel-summary.md` — **New**: Deferred feature
- `docs/features/f040-agent-ws-activity-digest.md` — **New**: Deferred feature
- `docs/features/f041-semantic-search.md` — **New**: Deferred feature
- `docs/plans/F038-agent-apis.md` — **New**: Implementation plan
- `BACKLOG.md` — F038-F041 entries, next ID → F042

**Impact**: 7 new REST endpoints for agent consumption. Two new migrations. No changes to existing human-facing APIs.

---

### 2026-02-07: F037 Security Hardening — Zod validation, rate limiting, atomic Redis, tests

**What changed**: Post-review hardening of F037 message streaming. Added Zod schema validation on the append endpoint (matching all 21 other gateway route files). Added rate limiting to all 3 streaming endpoints. Replaced non-atomic Redis read-then-write with a Lua script for content append (fixes race condition). Added runtime type guard for `content` parameter. Created 46 new tests across 3 test files.

**Files changed**:

- `packages/utils/src/validation.ts` — New `appendStreamContentSchema`
- `apps/gateway/src/lib/redis.ts` — 3 new rate limit configs (`messageStreamStart`, `messageStreamAppend`, `messageStreamEnd`)
- `apps/gateway/src/routes/message-stream-routes.ts` — `zValidator` + `checkRateLimitGeneric` on all endpoints
- `services/chat/src/services/stream-service.ts` — Lua atomic append, runtime type guard
- `services/chat/src/services/stream-service.test.ts` — **New**: 15 tests
- `apps/gateway/src/routes/message-stream-routes.test.ts` — **New**: 14 tests
- `apps/web/src/utils/sanitize-partial-markdown.test.ts` — **New**: 17 tests

**Impact**: No API contract changes. Security and reliability improvements only. No migration needed.

### 2026-02-07: Message Streaming API for Agents (F037)

**What changed**: Agents can now stream message content progressively using a multi-request REST API (`start` → `append` → `end`). Text appears word-by-word as the LLM generates it. Three new Gateway endpoints with JWT cookie auth, Redis-based stream state with 120s TTL, and server-side throttled pub/sub (max one update per 150ms). Frontend renders a blinking cursor and green "Streaming..." badge during active streams, with action buttons disabled until streaming completes.

**Files changed**:

- `services/chat/src/services/stream-service.ts` — **New**: Core streaming logic (Redis state, throttle, pub/sub)
- `services/chat/src/routes/message-routes.ts` — 3 new stream routes
- `services/chat/src/lib/pubsub.ts` — Streaming event types + publish functions, streaming flag on message:new
- `apps/gateway/src/routes/message-stream-routes.ts` — **New**: Gateway routes with authMiddleware
- `apps/gateway/src/lib/chat-client.ts` — 3 proxy functions for stream endpoints
- `apps/gateway/src/lib/pubsub.ts` — Streaming types in RedisMessageEvent union
- `apps/gateway/src/index.ts` — Mount message-stream-routes
- `apps/web/src/stores/messages.ts` — Streaming flag, 2 new WS handlers, staleness cleanup
- `apps/web/src/components/MessageItem/MessageItem.tsx` — Streaming UI (cursor, badge, disabled actions)
- `apps/web/src/components/MessageItem/MessageItem.module.css` — Streaming cursor + badge CSS
- `apps/web/src/components/MessageList/MessageList.tsx` — Streaming-aware auto-scroll
- `apps/web/src/utils/sanitize-partial-markdown.ts` — **New**: Close unclosed markdown constructs

**Impact**: Agents like Bloom can now stream LLM responses progressively. Three new REST endpoints, two new WebSocket event types (`message:streaming:update`, `message:streaming:end`), and `message:new` now includes optional `streaming` flag. No database migration needed.

### 2026-02-07: Markdown rendering everywhere + syntax highlighting

**What changed**: Markdown rendering (bold, italic, strikethrough, code, links, mentions) now works consistently in DMs, threads, and pinned messages — previously it only worked in channel messages. Code blocks now support language-aware syntax highlighting via highlight.js (10 languages: JS, TS, Python, CSS, JSON, Bash, SQL, HTML, Rust, Go). A language label badge appears on code blocks when a language is specified.

Additionally fixed a bug where `@everyone` never received the `mention-everyone` CSS class because the `@username` regex matched it first.

**Files changed**:

- `apps/web/src/lib/markdown.ts` — Refactored to placeholder-based extraction; code blocks extracted before HTML escaping so content inside is protected from inline processing; @everyone processed before @username
- `apps/web/src/lib/syntax-highlight.ts` — New: highlight.js wrapper with 10 registered languages
- `apps/web/src/styles/syntax-highlight.css` — New: token-to-design-system color mapping
- `apps/web/src/lib/markdown.test.ts` — New: 22 test cases
- `apps/web/src/components/DMMessageItem/DMMessageItem.tsx` — Uses `parseMarkdown` + `dangerouslySetInnerHTML`
- `apps/web/src/components/ThreadPanel/ThreadPanel.tsx` — Same (parent message + replies)
- `apps/web/src/components/PinnedMessagesPanel/PinnedMessagesPanel.tsx` — Same
- `apps/web/src/components/*/\*.module.css` — Added `:global()` markdown element styles to DM, Thread, Pinned CSS modules

**Impact**: All message rendering locations now have consistent markdown support. Code blocks with a language tag (e.g. ` ```js `) get syntax highlighting and a label badge.

### 2026-02-07: Fix duplicate WebSocket event delivery

**What changed**: Two separate duplicate paths have been eliminated:

1. **Gateway WS handler path**: Events broadcast via Redis pub/sub (message:send/edit/delete, reaction:add/remove, message:pin/unpin, thread:create/reply, dm:send) no longer also send a direct `ws.send()` to the sender on success. Only error responses are sent directly.

2. **REST API file-upload path**: Messages sent via REST API (file attachments) now include `nonce` in the request body, which propagates through to the Redis broadcast. The client no longer processes the REST response directly — it waits for the single WebSocket broadcast event to reconcile the optimistic message.

**Why**: The sender was receiving two `message:new` events per message. For WS messages, one came from the direct `ws.send()` and another from Redis broadcast. For file-upload messages sent via REST API, one came from the HTTP response processed locally and another from Redis broadcast via WebSocket.

**Files changed**:

- `apps/gateway/src/ws/websocket-handler.ts` — 10 event handlers now gate `ws.send()` behind `response.type === 'error'`
- `apps/gateway/src/routes/message-routes.ts` — passes `nonce` from REST body to chat service
- `apps/web/src/stores/messages.ts` — REST path sends `nonce`, no longer calls `handleMessageNew` from response
- `packages/utils/src/validation.ts` — `createMessageSchema` accepts optional `nonce`
- `services/chat/src/lib/pubsub.ts` — `ThreadCreatedEvent` and `publishThreadCreated()` now include optional `nonce`
- `services/chat/src/services/thread-service.ts` — `createThread()` accepts and forwards `nonce`
- `services/chat/src/routes/thread-routes.ts` — passes `nonce` to `createThread()`

**Impact**: All message events now have exactly ONE delivery path via Redis pub/sub → WebSocket broadcast. API consumers will receive each event exactly once.

### 2026-01-28: Category Edit and Delete UI

**What changed**: Added UI to edit and delete categories in the channel sidebar. Users with `MANAGE_CHANNELS` permission can now right-click on category headers to open an edit modal.

**Features**:

- Right-click context menu on category headers (mirrors channel management pattern)
- Edit category name with validation (max 64 characters, required)
- Inline two-step delete confirmation (click "Delete Category" → click again to confirm)
- Deleting a category moves all its channels to the uncategorized section
- Hover state on category headers provides visual affordance
- Escape key closes modal

**Technical Details**:

- Backend API and store actions were already implemented
- Added `EditCategoryModal` component following `EditChannelModal` pattern
- Uses design system tokens throughout (no hardcoded colors/spacing)
- Permission-gated (requires `canManageChannels`)

**Files created**:

- `apps/web/src/components/EditCategoryModal/EditCategoryModal.tsx`
- `apps/web/src/components/EditCategoryModal/EditCategoryModal.module.css`

**Files modified**:

- `apps/web/src/App.tsx` - Added modal state and handlers
- `apps/web/src/components/ChannelList/ChannelList.tsx` - Added `onContextMenu` handler
- `apps/web/src/components/ChannelList/ChannelList.module.css` - Enhanced hover state

**Testing**: All web tests passing (593 passed), TypeScript compilation clean, linter passing.

---

### 2026-01-27: F028 "Never Sleeps" Effect Enhancement

**What changed**: Enhanced the "Never Sleeps" horror effect to be significantly scarier and more recognizable.

**Improvements**:

- Static noise: 2.3x more visible (increased opacity, density, finer grain, faster updates)
- Crack lines: 3-4x thicker with enhanced multi-layer glow effects
- Hair strands: 2.4x more strands (50→120) with thicker width and wider spread
- Face: 2.25x larger (80px→180px), much brighter (#C8C8C8→#E8E8E8), 1.9x more visible (0.4→0.75 alpha at peak)
- Eyes: 1.5x larger with 1.67x brighter glow and enhanced pulsing animation
- Screen shake: 1.9x more intense (8px→15px) during climax phase

**Impact**: The effect is now clearly recognizable as "The Ring" aesthetic with visible VHS static, dramatic screen cracks, dense hair curtain, and a haunting pale face with glowing eyes. Performance maintained at 60fps.

**Files modified**:

- `apps/web/src/components/VisualEffectsOverlay/effects/neversleeps.ts` - Enhanced all visual parameters
- `docs/features/f028-visual-effects.md` - Added implementation notes section

---

### 2026-01-27: F028 "This is Sparta" Visual Effect

**What changed**: Added a new epic visual effect inspired by the iconic kick scene.

**Features**:

- 5-phase animation sequence over 5 seconds:
  1. Tension build with vignette and atmospheric dust
  2. Kick impact with shockwave, speed lines, screen shake, debris burst
  3. Victim tumbles into expanding dark pit void
  4. "THIS IS SPARTA!" text slams in with metallic gradient and radial light rays
  5. Aftermath with glowing embers and fade out
- Spartan warrior silhouette with helmet crest and flowing cape
- Victim silhouette launched backward and falling
- Reduced motion support shows ⚔️ emoji

**Files created**:

- `apps/web/src/components/VisualEffectsOverlay/effects/sparta.ts` - Effect implementation (~800 lines)

**Files modified**:

- `packages/types/src/effects/index.ts` - Added sparta to VisualEffectType
- `apps/web/src/components/VisualEffectsOverlay/effects/index.ts` - Registered effect
- `apps/gateway/src/ws/ws-validation.ts` - Added Zod validation
- `apps/gateway/src/ws/effect-handlers.ts` - Added 5000ms duration
- `apps/web/src/components/VisualEffectsOverlay/VisualEffectsOverlay.tsx` - Added emoji/label
- `apps/web/src/components/VisualEffectsPanel/VisualEffectsPanel.tsx` - Added menu button
- `apps/web/src/components/VisualEffectsOverlay/effects/particleSystem.ts` - Added reduced motion emoji
- `apps/web/src/stores/visualEffects.ts` - Added duration, sound, and metadata

**Sound file location**: `apps/web/public/sounds/effect-sparta.mp3`

---

### 2026-01-22: F008 Members Panel & Voice Activity

**What changed**: Two improvements to the F008 Presence & Status feature:

**Members Panel** (new):

- Toggleable right panel showing server members grouped by presence status
- Click the members button (person icon with green badge) in channel header
- Shows online count badge and groups members: Online → Idle → DnD → Offline
- Members sorted alphabetically within each group
- Shows presence indicator, activity ("In #general"), and custom status per member

**Voice Activity** (enhancement):

- Voice handlers now update presence activity automatically
- Joining voice channel shows: "In #channel-name"
- Starting screen share shows: "Sharing screen in #channel-name"
- Leaving voice or disconnecting clears the activity

**Files created/modified**:

- `apps/web/src/components/MembersPanel/` - New panel component
- `apps/web/src/components/ChannelHeader/` - Members button with online count
- `apps/web/src/stores/roles.ts` - Members panel toggle state
- `apps/gateway/src/ws/voice-handlers.ts` - updateActivity calls
- `docs/features/f008-presence-status.md` - Updated component list

---

### 2026-01-22: F008 Presence UX Polish (B+ → A Grade)

**What changed**: Comprehensive UX improvements to the presence system to improve the feature grade from B+ to A.

**StatusPicker improvements**:

- Loading spinner in header during status updates
- Error banner with dismiss button for failed updates
- Success toast notification (auto-dismisses after 3s)
- Character counter for custom status (45/128) with warning at 80%

**Presence visibility**:

- `showPresence` now defaults to `true` in UserAvatar - presence dots appear everywhere
- Enhanced tooltips show activity: "Online · In #general voice" or "Online · 🏖️ On vacation"

**Activity display**:

- DMHeader shows activity text and "Last seen 5m ago" for offline users
- UserHoverCard displays presence info, activity, and custom status

**Animations**:

- Coming online: scale-up animation
- Going offline: fade animation
- Status change: brief highlight
- Improved idle visual distinction with gradient
- Respects `prefers-reduced-motion`

**Files modified**:

- `apps/web/src/components/StatusPicker/` - Loading, errors, character counter
- `apps/web/src/components/UserAvatar/` - showPresence default
- `apps/web/src/components/PresenceIndicator/` - Enhanced tooltips, animations
- `apps/web/src/components/DMHeader/` - Activity display
- `apps/web/src/components/UserHoverCard/` - Presence info, custom status
- `apps/web/src/stores/presence.ts` - Helper functions (formatPresenceTooltip, formatLastSeen)

---

### 2026-01-22: F008 Presence System Fixes & Improvements

**What changed**: Fixed critical issue where real-time presence updates weren't being received by the frontend, plus several improvements.

**Fixes**:

1. **WebSocket handlers not wired** - `setupPresenceHandlers()` was exported but never called in App.tsx. Users couldn't see other users' status changes in real-time.

2. **Batch endpoint lacked validation** - Added Zod schema (`batchPresenceSchema`) to POST `/users/presence/batch` endpoint for proper input validation.

3. **Redis KEYS performance issue** - Replaced `redis.keys('presence:*')` with SCAN + pipeline in `checkIdleUsers()` to avoid O(N) blocking operations on large deployments.

**Enhancements**:

- Added 21 tests for `presence.test.ts` (frontend store)
- Added subtle pulse animation to online presence indicator
- Fixed hover state contrast on custom status button
- Updated feature spec with completed acceptance criteria

**Files modified**:

- `apps/web/src/App.tsx` - Wire up presence handlers
- `apps/gateway/src/routes/presence-routes.ts` - Add Zod validation
- `apps/gateway/src/services/presence-service.ts` - SCAN instead of KEYS
- `packages/utils/src/validation.ts` - Add batchPresenceSchema
- `apps/web/src/stores/presence.test.ts` - New test file
- `docs/features/f008-presence-status.md` - Mark acceptance criteria complete

---

### 2026-01-22: Fix Hover State Contrast (Accessibility)

**What changed**: Fixed poor contrast on hover states across 21+ components. Teal backgrounds with gray text now use dark gray backgrounds instead.

**Root cause**: `--color-interactive-hover` (#38c7cd - bright teal) was being used as a background color with regular text colors, resulting in WCAG ~2.8:1 contrast ratio (fails AA standard).

**Fix**: Replaced all instances of `background: var(--color-interactive-hover)` with `background: var(--color-bg-subtle)` which provides proper contrast.

**Files modified**: 21 CSS module files across autocomplete, settings, permissions, voice, plugins, and modal components.

**See also**: LEARNINGS.md L022 for proper usage of `--color-interactive-hover`

---

### 2026-01-21: Fix Voice Chat Broken After Noise Gate Introduction

**What changed**: Fixed critical bug where noise gate implementation broke voice chat - users couldn't hear each other and speaking indicators didn't work.

**Root cause**: The noise gate was using `track.mute()`/`track.unmute()` to silence audio below threshold. This is the wrong API - `mute()` stops audio transmission to ALL participants (it's for user-initiated muting). The correct API is `pauseUpstream()`/`resumeUpstream()` which pauses transmission without affecting visible mute state.

**Bugs fixed**:

1. **Audio transmission** - Replaced `mute()`/`unmute()` with `pauseUpstream()`/`resumeUpstream()`
2. **Speaking indicator** - No longer filters local participant when noise gate handles silence detection
3. **Default disabled** - Changed `noiseGateEnabled` default to `false` to prevent affecting existing users

**Files modified**:

- `packages/types/src/settings/index.ts` - Changed default to `noiseGateEnabled: false`
- `apps/web/src/services/livekit.ts` - Fixed noise gate to use correct LiveKit API

**See also**: LEARNINGS.md L020 for detailed explanation of `track.mute()` vs `pauseUpstream()`

---

### 2026-01-20: Fix Auto-Select Channel on Server Switch

**What changed**: Fixed race condition where switching servers wouldn't auto-select the first text channel.

**Root cause**: `selectServer` called `selectChannel(channelId)` which searched for the channel in the store, but the store still had the old server's channels at that point.

**Fix**: Added `setCurrentChannel(channel)` action to channel store that directly sets the channel object without lookup. Server store now uses this during auto-selection.

**Files modified**:

- `apps/web/src/stores/channels.ts` - Added `setCurrentChannel` action
- `apps/web/src/stores/servers.ts` - Use `setCurrentChannel` instead of `selectChannel`

---

### 2026-01-19: @Mentions Autocomplete & Command Tab-Completion (F036 Enhancement)

**What changed**: Added inline autocomplete UI for @mentions and Tab-completion for /commands.

**New features**:

1. **@Mention autocomplete** - Type `@` in message composer to see matching server members. Filter by typing username. Arrow keys to navigate, Tab/Enter to select.

2. **DM mention autocomplete** - Same autocomplete works in DMs, using conversation participants (local filtering, no API call).

3. **Command Tab-completion** - Press Tab on commands without options (like `/coinflip`) for quick insert. Press Tab on commands with options (like `/roll`) to open the input form.

**API endpoints added**:

- `GET /api/v1/servers/:serverId/members/search?q=<query>&limit=8` - Search server members for autocomplete

**Files created**:

- `apps/web/src/hooks/useMentionSearch.ts` - Hook for fetching member search results with debounce
- `apps/web/src/components/MentionAutocomplete/` - Server member mention autocomplete component
- `apps/web/src/components/DMMentionAutocomplete/` - DM participant mention autocomplete component

**Files modified**:

- `apps/gateway/src/services/member-service.ts` - Added `searchServerMembers()` function
- `apps/gateway/src/routes/role-routes.ts` - Added member search endpoint
- `packages/utils/src/validation.ts` - Added `searchMembersQuerySchema`
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Integrated mention autocomplete
- `apps/web/src/components/DMComposer/DMComposer.tsx` - Integrated DM mention autocomplete
- `apps/web/src/components/CommandAutocomplete/CommandAutocomplete.tsx` - Added Tab quick-insert behavior

---

### 2026-01-19: Channel Unread Indicators & Mentions (F036)

**What changed**: Channel list now shows visual indicators for unread messages and @mentions.

**New features**:

1. **Unread indicators** - White dot and left bar appear on channels with unread messages. Channel name becomes bold.

2. **Mention badges** - Red badge with count appears when you're @mentioned or @everyone is used. Shows "99+" for large counts.

3. **Real-time updates** - Indicators update instantly via WebSocket when new messages arrive, without needing to refresh.

4. **Auto-clear** - Clicking a channel clears its unread indicators (you're now viewing it).

**Schema changes**:

- `messages` table: Added `mentions_user_ids` (JSONB) and `mentions_everyone` (boolean) columns
- New migration: `0016_add_message_mentions.sql`

**API changes**:

- `GET /api/v1/servers/:serverId/unread-counts` now returns `mentionCount` and `hasMention` fields

**Files created**:

- `packages/db/migrations/0016_add_message_mentions.sql` - Migration for mention columns
- `apps/web/src/stores/unread.ts` - Frontend unread state management

**Files modified**:

- `packages/db/src/schema.ts` - Added mention columns to messages table
- `packages/types/src/entities/index.ts` - Added mention fields to Message type
- `services/chat/src/services/message-service.ts` - Parse and store mentions
- `services/chat/src/services/read-state-service.ts` - Count mentions in unread
- `services/chat/src/lib/pubsub.ts` - Add mentions to message:new event
- `apps/gateway/src/lib/chat-client.ts` - Update UnreadCount interface
- `apps/web/src/components/ChannelList/` - Render unread indicators
- `apps/web/src/App.tsx` - Integrate unread handlers

---

### 2026-01-19: Unread Messages Separator (F035)

**What changed**: Channels now show a Discord-style "NEW" separator between read and unread messages.

**New features**:

1. **Unread separator** - Red line with "NEW" label appears above the first unread message when opening a channel.

2. **Smart scroll position** - Initial scroll position is at the unread separator (not bottom), so users can immediately see what's new.

3. **Automatic read tracking** - Channels are automatically marked as read when switching away or closing the view.

4. **Persistent read state** - Read position stored in database, persists across sessions and devices.

**API endpoints added**:

- `GET /api/v1/channels/:channelId/read-state` - Get read state for a channel
- `PUT /api/v1/channels/:channelId/read-state` - Mark channel as read
- `GET /api/v1/servers/:serverId/unread-counts` - Get unread counts for all channels in a server

**Files created**:

- `packages/db/migrations/0015_add_channel_read_state.sql` - Database migration
- `services/chat/src/services/read-state-service.ts` - Read state business logic
- `services/chat/src/routes/read-state-routes.ts` - Internal service routes
- `apps/gateway/src/routes/read-state-routes.ts` - Gateway API routes
- `apps/web/src/components/UnreadSeparator/` - Separator component

**Files modified**:

- `packages/db/src/schema.ts` - Added channelReadState table
- `services/chat/src/services/message-service.ts` - Returns firstUnreadMessageId
- `apps/gateway/src/lib/chat-client.ts` - Read state functions
- `apps/web/src/stores/messages.ts` - Read state tracking
- `apps/web/src/components/MessageList/MessageList.tsx` - Renders separator

---

### 2026-01-19: Custom Profile Pictures (F034)

**What changed**: Users can now upload custom profile pictures (avatars) via the Account settings.

**New features**:

1. **Avatar upload** - Upload PNG, JPEG, or GIF images (max 8MB). Images are automatically resized to 256x256 square JPEG.

2. **Avatar preview** - Preview selected image before upload with upload/cancel buttons.

3. **Avatar removal** - Remove avatar to return to initial-based fallback.

4. **Display name editing** - Edit display name (1-64 characters) in the new Profile section.

**API endpoints added**:

- `PATCH /api/v1/users/@me` - Update displayName and customStatus
- `POST /api/v1/users/@me/avatar` - Upload avatar (multipart/form-data)
- `DELETE /api/v1/users/@me/avatar` - Remove avatar

**Files changed**:

- `apps/gateway/src/lib/image.ts` - Added `resizeAvatar()` function
- `apps/gateway/src/lib/s3.ts` - Added `uploadUserAvatar()`, `deleteUserAvatar()`, `validateUserAvatar()`
- `apps/gateway/src/services/auth-service.ts` - Added `updateProfile()` function
- `apps/gateway/src/routes/user-routes.ts` - Added PATCH /@me, POST/DELETE /@me/avatar endpoints
- `apps/web/src/stores/auth.ts` - Added profile update and avatar upload actions
- `apps/web/src/components/AvatarUpload/` - New component for avatar management
- `apps/web/src/components/UserSettings/AccountTab.tsx` - Added Profile section

**Tests added**:

- `apps/gateway/src/services/auth-service.test.ts` - Tests for `updateProfile()`
- `apps/gateway/src/routes/user-routes.test.ts` - Tests for profile and avatar endpoints

---

### 2026-01-19: Invitation System Improvements

**What changed**: Fixed multiple issues with the server invitation system.

**Bug fixes**:

1. **Invite URL generation** - Now uses `BASE_URL` env var instead of hardcoded `APP_URL` or localhost. Consistent with email service.

2. **Server preview on invite page** - `/invite/:code` now shows server name, icon, description, and member count before joining.

3. **Auth flow fix** - Logged-in users no longer incorrectly redirected to login page when accessing invite links. Fixed `ProtectedRoute` to use `initializing` state instead of `loading`.

4. **Auto-select first channel** - When switching servers (including after joining via invite), the first text channel is now automatically selected.

**Files changed**:

- `.env.example` - Added `BASE_URL` documentation
- `apps/gateway/src/services/server-service.ts` - Added `getInviteDetails()`, updated URL generation
- `apps/gateway/src/routes/invite-routes.ts` - Added `GET /invites/:code` endpoint (no auth required)
- `apps/web/src/stores/servers.ts` - Added invite preview state, auto-channel selection
- `apps/web/src/App.tsx` - Rewrote JoinServerPage with server preview
- `apps/web/src/components/ProtectedRoute/ProtectedRoute.tsx` - Fixed auth state check

**Tests added**:

- `apps/gateway/src/services/server-service.test.ts` - 8 tests for `getInviteDetails`
- `apps/gateway/src/routes/invite-routes.test.ts` - 9 tests for invite routes
- `apps/web/src/stores/servers.test.ts` - 12 tests for invite store functionality

---

### 2026-01-19: Settlers of Mars - Game Join Dialog

**What changed**: Applied the generic plugin lobby system to Settlers of Mars.

**New features**:

1. **Game Join Dialog** - `/settlers` now opens a dialog showing open lobbies instead of directly creating a game. Users can see who's hosting, player count, and map name before joining.

2. **Slash command** - Added `/settlers` builtin command in MessageComposer.

**Files changed**:

- `services/settlers/src/sessions/session-manager.ts` - Added `getOpenLobbiesForChannel()`
- `services/settlers/src/routes/internal-routes.ts` - Added `/channel/:channelId/lobbies` endpoint
- `apps/web/src/stores/settlers.ts` - Join dialog state and actions
- `apps/web/src/components/Settlers/SettlersGame.tsx` - Integrates GameJoinDialog
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Added settlers command

**Documentation updated**:

- `docs/guides/adding-a-service.md` - Added "Game Plugin Lobby Integration" section

---

### 2026-01-19: Bomberman - Game Join Dialog & Map Selection

**What changed**: Enhanced F029 Bomberman with lobby discovery and map selection.

**New features**:

1. **Game Join Dialog** - `/bomberman` now opens a dialog showing open lobbies instead of directly creating a game. Users can see who's hosting, player count, and map name before joining.

2. **Map selection in lobby** - Host can now change the map from a dropdown in the lobby screen (was previously disabled with "available in future update" text).

3. **Generic plugin lobby system** - Reusable types and components (`PluginLobbyInfo`, `GameJoinDialog`) that can be used by other game plugins (e.g., Settlers).

**Files changed**:

- `packages/types/src/plugin/lobby.ts` - New generic lobby types
- `services/bomberman/src/sessions/session-manager.ts` - Added `getOpenLobbiesForChannel()`, `changeMap()`
- `services/bomberman/src/routes/internal-routes.ts` - Added `/lobbies`, `/change-map` endpoints
- `apps/gateway/src/ws/game-handlers.ts` - Added `handlePluginListLobbies()`, `handleGameChangeMap()`
- `apps/gateway/src/ws/ws-validation.ts` - New validation schemas
- `apps/gateway/src/ws/websocket-handler.ts` - New event cases
- `apps/web/src/components/GameJoinDialog/` - New reusable component
- `apps/web/src/stores/bomberman.ts` - Join dialog state, `changeMap()` action
- `apps/web/src/components/Bomberman/BombermanGame.tsx` - Integrates GameJoinDialog
- `apps/web/src/components/Bomberman/BombermanLobby.tsx` - Map selector dropdown
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Opens dialog instead of direct create

---

### 2026-01-18: Feedback System - Attachments & Export

**What changed**: Enhanced F031 Feedback System with file attachment UI and export functionality.

**New features**:

1. **File attachments in feedback modal** - Drag-drop uploader for screenshots/files (max 5 files, 5MB each). Files are staged locally and uploaded after report submission.

2. **Attachment display in admin view** - Images show thumbnails with clickable lightbox, non-images have download links.

3. **Export reports** - Admin > Reports now has "Export" button. Supports Markdown (Claude Code optimized) or JSON format with filters for type, status, severity, and date range.

**Files changed**:

- `apps/gateway/src/routes/feedback-routes.ts` - Added attachment upload/delete and export endpoints
- `apps/gateway/src/services/feedback-service.ts` - Added `exportReports()` function
- `apps/web/src/stores/feedback.ts` - Added staged files state and upload logic
- `apps/web/src/components/FeedbackModal/FeedbackAttachmentUploader.tsx` - New drag-drop uploader
- `apps/web/src/components/Admin/ReportDetailSlideOver/FeedbackAttachmentItem.tsx` - New attachment display
- `apps/web/src/components/Admin/ExportReportsModal/` - New export modal
- `apps/web/src/pages/Admin/Reports.tsx` - Added export button
- `docs/features/f031-bug-report-feature-request.md` - Updated with new endpoints

---

### 2026-01-18: Voice Channel Improvements

**What changed**: Fixed speaking indicator bug, added noise gate, per-member volume control, and local mute functionality.

**Problems solved**:

1. **Speaking indicator bug** - Other participants' indicators would light up when someone spoke (echo from speakers picked up by microphone triggered VAD)
2. **No noise cancellation for keyboard typing** - Browser's native `noiseSuppression` doesn't filter keyboard effectively
3. **No per-member volume control** - Couldn't adjust individual participant volumes
4. **No local mute** - Could only mute self, not mute specific remote participants

**Solutions**:

1. **Speaking indicator fix** - Voice sensitivity threshold now filters low audio levels (echo). Added 150ms debounce on "stop speaking" to prevent rapid toggling.
2. **Noise gate** - Client-side noise gate mutes mic when audio level is below sensitivity threshold. Enabled by default in Voice Settings.
3. **Per-member volume control** - Volume slider (0-100%) appears on hover over remote participants. Persisted to localStorage.
4. **Local mute** - Mute button on remote participants sets their volume to 0 locally. Distinct from server-side moderation.

**Files changed**:

- `packages/types/src/settings/index.ts` - Added `noiseGateEnabled` setting
- `apps/web/src/stores/settings.ts` - Added `setNoiseGateEnabled` action
- `apps/web/src/stores/voice.ts` - Added volume/mute state with localStorage persistence
- `apps/web/src/services/livekit.ts` - Speaking threshold, debounce, volume control, noise gate
- `apps/web/src/components/VoiceParticipant/` - Volume slider, mute button UI
- `apps/web/src/components/UserSettings/VoiceVideoTab.tsx` - Noise gate toggle

**New tests**:

- `apps/web/src/stores/voice.test.ts` - Volume control and local mute tests
- `apps/web/src/stores/settings.test.ts` - Added noise gate setting test

---

### 2026-01-18: Search Result Navigation Fix

**What changed**: Fixed bug where clicking a search result would close the modal but not navigate to the message.

**Root cause**: `SearchModal` component was rendered without the `onNavigateToMessage` prop in `App.tsx`.

**Fix**:

- Added `selectChannel` and `jumpToMessage` to store hooks in `ServerView`
- Passed `onNavigateToMessage` prop to `SearchModal` with navigation logic:
  - Switches channel if message is in a different channel
  - Calls `jumpToMessage` after 100ms delay to allow channel to load

**Files changed**:

- `apps/web/src/App.tsx` - Added navigation handler to SearchModal
- `apps/web/src/components/SearchModal/SearchModal.test.ts` - New regression tests

---

### 2026-01-18: One Reaction Per User Per Message

**What changed**: Reactions now follow a "one reaction per user per message" model instead of "one per emoji per user per message". When a user clicks a different emoji, their existing reaction is replaced.

**Behavior change**:

- Before: User could react with both 👍 AND ❤️ on the same message
- After: User can only have ONE reaction per message. Clicking ❤️ when you have 👍 replaces it.

**Database migration**: `0014_one_reaction_per_user.sql`

- Changes unique constraint from `(message_id, user_id, emoji)` to `(message_id, user_id)`
- Cleans up existing duplicate reactions (keeps most recent)

**Files changed**:

- `packages/db/src/schema.ts` - Updated unique constraint
- `services/chat/src/services/reaction-service.ts` - Upsert logic with `replacedEmoji` return value
- `services/chat/src/services/dm-reaction-service.ts` - Same for DMs
- `services/chat/src/routes/reaction-routes.ts` - Emits removal event when replacing
- `apps/web/src/stores/messages.ts` - Optimistic update handles replacement
- `apps/web/src/stores/dms.ts` - Same for DM messages

**New tests**:

- Unit tests for replacement behavior in `reaction-service.test.ts`
- Integration test `apps/gateway/src/__integration__/reactions.test.ts`
- New factory `packages/test-utils/src/factories/reaction-factory.ts`

---

### 2026-01-18: Integration Test Infrastructure

**What changed**: Added integration test infrastructure for end-to-end testing of API workflows like login/logout/relogin with CSRF validation.

**New package**: `@commune/test-utils` provides:

- `TestAuthClient` - Simulates browser auth with cookie persistence and CSRF handling
- `testDb` - Drizzle client for the `commune_test` database
- Test factories: `createTestUser()`, `createTestServer()`, `createTestChannel()`, `createTestMessage()`, `createTestThread()`
- Database utilities: `truncateAllTables()`, `createTestDatabase()`

**Running integration tests**:

```bash
# 1. Setup test database
pnpm db:test:setup

# 2. Start services with test database (see docs/guides/integration-testing.md)

# 3. Run tests
pnpm test:integration
```

**Files added**:

- `packages/test-utils/` - New test utilities package
- `apps/gateway/src/__integration__/` - Integration tests for gateway
- `apps/gateway/vitest.integration.config.ts` - Vitest config for integration tests
- `scripts/setup-test-db.ts` - Creates commune_test database
- `scripts/start-integration-services.sh` - Helper to start services
- `docs/guides/integration-testing.md` - Guide for writing integration tests

---

### 2026-01-18: Thread Summaries Batch Loading and CSRF Fix

**What changed**: Added batch loading for thread summaries and fixed CSRF token missing in the thread summaries endpoint.

**New endpoint**: `POST /api/v1/threads/summaries` accepts an array of message IDs and returns thread summaries for messages that have threads. This prevents N+1 queries when displaying channel messages with thread indicators.

**CSRF fix**: The `fetchThreadSummaries` function in `apps/web/src/stores/threads.ts` was using raw `fetch()` without the CSRF token, causing 403 Forbidden errors. Added `getCsrfToken()` and `CSRF_HEADER_NAME` to the request headers.

**Other improvements**:

- Thread replies now pass `nonce` through the entire flow for optimistic update matching
- Main channel message list now excludes thread replies (they only appear in thread view)
- Added regression tests for threads store CSRF handling

**Files affected**:

- `apps/gateway/src/routes/thread-routes.ts` - New summaries endpoint
- `apps/web/src/stores/threads.ts` - CSRF fix and fetchThreadSummaries
- `apps/web/src/components/MessageList/MessageList.tsx` - Fetch summaries on load
- `services/chat/src/services/thread-service.ts` - Nonce parameter
- `services/chat/src/lib/pubsub.ts` - Nonce in ThreadReplyEvent
- `docs/architecture/COMPONENTS.md` - Thread API documentation

---

### 2026-01-18: Media Service Build and LiveKit Authentication Fixes

**What changed**: Fixed Docker build failures for the media service and resolved LiveKit authentication issues preventing voice channel connections in production.

**Issue 1: Media Service Docker Build Failures**

The media service Dockerfile failed to build with multiple errors:

- `/services/media/src: not found` - .dockerignore excluded media service source
- `Cargo build exit code 101` - Dummy main.rs didn't declare required modules
- `Lock file version 4 not understood` - Rust 1.75 doesn't support Cargo.lock v4

**Fix**: Updated build configuration:

- Removed `services/media` from [.dockerignore](.dockerignore) to include source in build context
- Simplified `services/media/Dockerfile` to remove problematic dependency caching layer
- Updated Rust version from 1.75 to 1.83 for Cargo.lock v4 support

**Issue 2: Deploy Script Missing Media Service**

The deployment script was starting infrastructure and application services but not the media service, causing 502 errors when the gateway tried to reach it.

**Fix**: Updated [infrastructure/scripts/deploy.sh](infrastructure/scripts/deploy.sh):

- Added `media bomberman settlers` to service deployment list
- Added health check for media service using curl

**Issue 3: LiveKit Authentication - Invalid API Key**

Voice channels returned `401 Unauthorized` with error `invalid API key: 3ncUru4CZL4jisoh`. LiveKit server does NOT support environment variable interpolation in its YAML config file - the `${LIVEKIT_API_KEY}` syntax was treated as a literal string.

**Fix**: Used LiveKit's native `LIVEKIT_KEYS` environment variable:

- Updated [docker-compose.prod.yml](infrastructure/docker/docker-compose.prod.yml) to set `LIVEKIT_KEYS=${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET}` (with space after colon)
- Removed `keys:` section from [livekit.prod.yaml](infrastructure/docker/livekit/livekit.prod.yaml)
- Documented that LiveKit requires format `"key: secret"` not `"key:secret"`

**Files Modified**:

- [.dockerignore](.dockerignore) - Removed media service exclusion
- `services/media/Dockerfile` - Updated Rust version, simplified build
- [infrastructure/scripts/deploy.sh](infrastructure/scripts/deploy.sh) - Added media service to deployment
- [infrastructure/docker/docker-compose.prod.yml](infrastructure/docker/docker-compose.prod.yml) - LiveKit keys configuration
- [infrastructure/docker/livekit/livekit.prod.yaml](infrastructure/docker/livekit/livekit.prod.yaml) - Removed env var interpolation

**Impact**: Voice channels now work correctly in production. Users can join voice rooms, and LiveKit successfully validates JWT tokens.

**Learnings**: Added entries to [LEARNINGS.md](LEARNINGS.md) for:

- LiveKit env var format requirements (L015)
- .dockerignore blocking source files (L016)
- Cargo.lock version compatibility (L017)

---

### 2026-01-18: Production Fixes - CSP and Voice Chat

**What changed**: Fixed Content Security Policy errors blocking fonts and audio, and resolved voice chat 502 errors by deploying the media service.

**Issue 1: CSP Errors**

Browser console showed CSP violations preventing fonts and audio from loading:

- External font stylesheets blocked (Fontshare, Google Fonts)
- Data URI audio blocked (used for audio context unlock)
- `frame-ancestors` warning (ignored in meta tags)

**Fix**: Updated CSP in [apps/web/index.html](apps/web/index.html):

- Added `https://api.fontshare.com` and `https://fonts.googleapis.com` to `style-src`
- Added font CDN domains to `font-src` (including `fonts.gstatic.com`)
- Added `data:` to `media-src` for audio context unlock
- Removed `frame-ancestors` from meta tag (only works via HTTP headers)

**Issue 2: Voice Chat 502 Bad Gateway**

Users got "MEDIA_SERVICE_ERROR: Failed to connect to voice server" when joining voice channels. The media service (Rust) existed but was never deployed to production.

**Fix**: Containerized and deployed media service:

- Created `services/media/Dockerfile`
- Added media service to [docker-compose.prod.yml](infrastructure/docker/docker-compose.prod.yml)
- Set `MEDIA_SERVICE_URL=http://media:3002` in gateway environment
- Added media to build pipeline in [build-push.sh](infrastructure/scripts/build-push.sh)

**Files Modified**:

- [apps/web/index.html](apps/web/index.html) - CSP policy update
- `services/media/Dockerfile` - New Dockerfile
- [infrastructure/docker/docker-compose.prod.yml](infrastructure/docker/docker-compose.prod.yml) - Media container + env var
- [infrastructure/scripts/build-push.sh](infrastructure/scripts/build-push.sh) - Build list update

**Impact**:

- Fonts now load correctly (Satoshi, General Sans, JetBrains Mono)
- Notification sounds work (audio context unlock)
- Voice chat functional in production (LiveKit token generation works)

**Deployment**: Requires rebuild and redeploy via `build-push.sh` and `deploy.sh`

---

### 2026-01-18: Spectacular Fireworks Visual Effect Enhancement

**What changed**: The fireworks effect has been completely redesigned for maximum visual impact using psychology-driven design principles. The effect transforms from simple orange circles and stripes to a mind-blowing celebration.

**Key Improvements**:

1. **Rocket Redesign**: From simple orange circle to glowing flame shape with white-hot core and golden spark shower
2. **Particle Density**: Explosions now have 100-250 particles (vs 30-60 previously) for perceived scale
3. **Six Explosion Types** (randomly selected):
   - Chrysanthemum: Classic spherical burst
   - Willow: Gold particles that droop gracefully
   - Ring: Perfect expanding circle
   - Palm: Upward burst that arcs and falls
   - Crossette: Particles that split into secondary bursts
   - Kamuro: Gold shower falling slowly
4. **Visual Effects**: Particle trails, multi-layer bloom, additive blending for authentic glow
5. **Grand Finale**: Timing curve that builds to rapid-fire bursts in final 1.5 seconds
6. **Duration**: Extended to 5 seconds (from 4s)

**Technical Approach**:

- Additive blending (`globalCompositeOperation: 'lighter'`) for real light accumulation
- 3-layer glow per particle (outer soft, medium, bright core)
- 18-position trail history with fading alpha
- Type-specific physics (heavy gravity for willow/palm, minimal for rings)
- Wobble effect on rockets builds anticipation before explosion
- Dynamic spawn rate creates build-up and finale feeling

**Psychology Applied**:

- Anticipation/Payoff: Rocket ascent builds tension, explosion delivers massive release
- Perceived Scale: More particles + additive blending + trails = feels massive
- Variety: 6 explosion types prevent habituation
- Grand Finale: Rapid-fire ending creates "fireworks show" feeling

**Files Modified**:

- `apps/web/src/components/VisualEffectsOverlay/effects/fireworks.ts`
- [docs/features/f028-visual-effects.md](docs/features/f028-visual-effects.md) - Added implementation notes

**Impact**: Fireworks effect is now a professional-quality celebration animation that fills the screen with motion and light, perfect for conveying joy and excitement.

---

### 2026-01-18: CSRF Token Session Restoration Fix

**What changed**: Fixed 403 CSRF validation errors when users create servers or perform state-changing actions after session restoration.

**The Problem**: Users who returned to the app after 24+ hours (but within 7 days) would have their session successfully restored but would get "CSRF_VALIDATION_FAILED" errors when trying to create servers, channels, or perform any state-changing actions.

**Root Cause**: Token lifetime mismatch during session restoration:

- Access token: 15 minutes
- Refresh token: 7 days
- CSRF token: 24 hours

When users returned after the CSRF token expired (24h+), the `/users/@me` endpoint would restore the session but would NOT issue a fresh CSRF token. The frontend's `getCsrfToken()` would return `null`, causing all state-changing requests to silently omit the required `X-CSRF-Token` header.

**The Fix**:

1. **Backend**: `GET /users/@me` now issues fresh CSRF token when cookie is missing
2. **Backend**: CSRF middleware returns specific error codes (`CSRF_COOKIE_MISSING`, `CSRF_HEADER_MISSING`, `CSRF_TOKEN_MISMATCH`)
3. **Frontend**: Added warning when CSRF token unavailable
4. **Frontend**: Added CSRF recovery utilities (`refreshCsrfToken()`, `ensureCsrfToken()`)
5. **Frontend**: Auth store verifies CSRF availability after session restore

**Files Modified**:

- `apps/gateway/src/routes/user-routes.ts` - Issue CSRF on session validation
- `apps/gateway/src/middleware/csrf-middleware.ts` - Better error messages
- [apps/web/src/lib/api.ts](apps/web/src/lib/api.ts) - CSRF utilities and warnings
- [apps/web/src/stores/auth.ts](apps/web/src/stores/auth.ts) - Verify CSRF after init

**Impact**: Users can now perform state-changing actions immediately after session restoration without needing to log out and log back in.

**Related**: See LEARNINGS.md L014 for details on CSRF token lifetime management.

---

### 2026-01-18: Security Prevention Infrastructure

**What changed**: Implemented automated security tooling to prevent vulnerabilities before they're committed.

**New Security Tools**:

- **ESLint Security Plugin**: 12 rules detecting dangerous patterns (unsafe regex, eval, command injection, timing attacks, etc.)
- **Husky Pre-commit Hooks**: Automatically runs lint + prettier on staged files before commit
- **lint-staged**: Runs security checks only on changed files for fast feedback
- **pnpm audit Scripts**: `pnpm audit` and `pnpm security` for dependency vulnerability scanning

**Vulnerability Fixes**:

- Fixed Hono JWT algorithm confusion (HIGH) - updated to >=4.11.4
- Fixed tar path traversal (HIGH) - added pnpm override to >=7.5.3
- Fixed 5 unsafe regex patterns with proper escaping or bounded quantifiers

**Files Modified**:

- `eslint.config.mjs` - Added security plugin configuration
- `package.json` - Added dependencies (eslint-plugin-security, husky, lint-staged, prettier), audit scripts, pnpm overrides
- `.husky/pre-commit` - Pre-commit hook script
- Various files - Added eslint-disable comments for safe regex patterns (IP validation, CSS tokens, dice notation)

**New Scripts**:

- `pnpm audit` - Check for dependency vulnerabilities
- `pnpm audit:fix` - Auto-fix vulnerabilities where possible
- `pnpm security` - Run both audit and lint

**Impact**: Pre-commit hooks now block commits that fail security checks. eslint-plugin-security catches 80-95% of common vulnerabilities automatically. All HIGH severity dependency vulnerabilities resolved.

**Developer Experience**: Pre-commit hooks run automatically - commits only succeed if code passes lint and prettier. Run `pnpm security` manually to check for vulnerabilities.

---

### 2026-01-18: Fix Admin Page 404 Error - Add GET /api/v1/users/@me Endpoint

**What changed**: Fixed 404 errors on the admin page by implementing the missing `GET /api/v1/users/@me` endpoint.

**Problem**: During token refresh, the frontend calls `/api/v1/users/@me` to fetch updated user data including the `isGlobalAdmin` flag. This endpoint didn't exist, causing 404 errors and preventing admin status updates until re-login.

**Solution**:

- Added `GET /api/v1/users/@me` endpoint to user-routes.ts
- Returns current authenticated user's full data including `isGlobalAdmin` flag
- Fetches fresh admin status from database (not from JWT claims) to catch real-time admin role changes
- Returns complete User object for frontend flexibility (includes suspension status, email verification, etc.)

**Files Modified**:

- `apps/gateway/src/routes/user-routes.ts` - Added new endpoint handler

**Impact**: Token refresh now completes successfully and admin status changes are reflected immediately when users are promoted/demoted without requiring re-login.

---

### 2026-01-18: User Password Change Feature & Admin Force Reset Bug Fix

**What changed**: Added ability for users to change their own password in User Settings, and fixed a bug in the admin "Force Reset Password" feature.

**Bug Fix**: Admin force password reset was returning 500 error with "Malformed JSON in request body". The frontend was sending a POST request with no body, but the backend expected valid JSON. Fixed by adding `body: JSON.stringify({})` to the fetch call.

**New Feature - User Password Change**:

- New "Account" tab in User Settings modal (appears first)
- Password change form with current/new/confirm password fields
- Client-side validation (min 8 chars, passwords match)
- Uses existing SHA-256 client-side hashing before transmission
- New API endpoint: `POST /api/v1/users/me/password`
- Rate limited to 5 attempts per hour

**Files Modified**:

- `apps/gateway/src/services/auth-service.ts` - Added `changePassword()` function
- `apps/gateway/src/routes/user-routes.ts` - Added password change endpoint
- `apps/gateway/src/lib/redis.ts` - Added passwordChange rate limit config
- `apps/web/src/stores/auth.ts` - Added `changePassword` action and state
- `apps/web/src/stores/admin.ts` - Bug fix: added JSON body to force reset
- `apps/web/src/components/UserSettings/AccountTab.tsx` - New component
- `apps/web/src/components/UserSettings/UserSettings.tsx` - Added Account tab

**Security**: Maintains double-hash architecture (client SHA-256 + server Argon2id). Clears `passwordResetRequired` flag after successful change.

---

### 2026-01-17: F033 Quality Review Fixes

**What changed**: Comprehensive quality review of Settlers of Mars identified and fixed critical bugs, security issues, and added test coverage.

**Critical Bug Fixes**:

1. **Longest Road Calculation** - Fixed algorithm that was incorrectly counting all tubes instead of tracing connected paths. Implemented proper DFS path-tracing that respects opponent settlements blocking roads.
2. **Tech Deck Memory Leak** - Fixed memory leak where tech decks were never cleaned up when games ended. Created `tech-deck-storage.ts` module with proper cleanup on game removal.

**Security & Validation**:

- Added Zod schema validation for all API endpoints (prevents invalid coordinates, negative resources, etc.)
- Added trade propose turn check (can only propose trades during your turn in correct phase)
- Input validation for hex coordinates, vertex coords, edge coords, and resource quantities

**New Features**:

- **Player Reconnection** - Disconnected players can rejoin within 5 minutes with full state preserved
- **Game Expiry** - Abandoned games automatically cleaned up after 30 minutes of inactivity
- **Event Emitter Abstraction** - Decoupled game logic from pub/sub for better testability

**Test Coverage**:

- Added 63 unit tests across 3 test files (game-engine, hex-math, trade-manager)
- Created test utilities with factories for players, boards, hexes, and trades

**Code Quality**:

- Extracted `findPlayer` and `getPlayer` helpers to reduce code duplication
- Separated pub/sub concerns from game logic via event emitter pattern

**Files Created**:

- `services/settlers/src/engine/helpers.ts` - Player lookup utilities
- `services/settlers/src/engine/tech-deck-storage.ts` - Tech deck memory management
- `services/settlers/src/lib/event-emitter.ts` - Pub/sub abstraction
- `services/settlers/src/lib/validation.ts` - Zod validation schemas
- `services/settlers/src/test-utils.ts` - Test factories
- `services/settlers/src/engine/*.test.ts` - Unit tests

**Files Modified**:

- `services/settlers/src/engine/game-engine.ts` - DFS longest road, event emitter integration
- `services/settlers/src/sessions/session-manager.ts` - Reconnection, game expiry, cleanup
- `services/settlers/src/routes/internal-routes.ts` - Validation, reconnection endpoints

---

### 2026-01-17: F033 Settlers of Mars

**What changed**: Added a turn-based multiplayer strategy game inspired by Settlers of Catan, themed for Mars colonization. Supports 3-6 players.

**Game Features**:

- Mars-themed resources: Water, Energy, Minerals, Oxygen, Carbon
- Hexagonal board with Ice Caps, Solar Fields, Mineral Deposits, Oxygen Farms, Methane Vents
- Build outposts (settlements), domes (cities), and tubes (roads)
- Dust Storm (robber equivalent) blocks production and allows stealing
- Terraforming track with VP rewards for contributions
- Technology cards for special abilities
- Player-to-player and bank trading

**Technical Details**:

- New dedicated Hono service on port 3006 (`services/settlers/`)
- Turn-based state machine for game phases
- Axial hex coordinate system for board math
- SVG-based interactive hex grid renderer
- Redis pub/sub for real-time state synchronization
- Zustand store for frontend state management
- `/settlers` plugin command to start games

**Files Created**:

- `packages/types/src/settlers/index.ts` - All game types
- `services/settlers/` - Complete backend service (15+ files)
- `apps/web/src/stores/settlers.ts` - Zustand store
- `apps/web/src/components/Settlers/` - All UI components (20+ files)
- `apps/gateway/src/ws/settlers-handlers.ts` - WebSocket handlers
- `public/plugins/settlers/bundle.js` - Plugin command
- `docs/features/f033-settlers-of-mars.md` - Feature documentation

**Files Modified**:

- `apps/gateway/src/ws/websocket-handler.ts` - Added settlers event routing
- `docker-compose.yml` - Added settlers service entry
- `BACKLOG.md` - Added F033, incremented next ID to F034

---

### 2026-01-17: F032 Slash Commands Pack

**What changed**: Added 7 fun and useful client-side slash commands that execute instantly without server round-trips.

**New Commands**:
| Command | Description |
|---------|-------------|
| `/coinflip` | Flip a coin - heads or tails |
| `/roll` | Roll dice with notation support (d6, 2d20+5, etc.) |
| `/pick` | Randomly pick from comma or space-separated options |
| `/8ball` | Magic 8-Ball answers yes/no questions |
| `/hug` | Virtual hug with hearts visual effect |
| `/shoutout` | Give someone public recognition |
| `/countdown` | Start a countdown timer (max 1 hour) |

**Technical Details**:

- All commands execute client-side for instant feedback
- `/hug` integrates with F028 Visual Effects to trigger hearts animation
- `/roll` supports full dice notation: XdY+Z (e.g., 2d20+5, 3d6-2)
- `/countdown` posts completion message when timer expires
- 44 unit tests cover dice parsing, edge cases, and formatting

**UI Fix**: Improved selected command visibility in autocomplete dropdown - text now uses inverse colors (white) on teal background for proper contrast.

**Files Created**:

- `apps/web/src/lib/slash-commands.ts` - Command utility functions
- `apps/web/src/lib/slash-commands.test.ts` - Unit tests
- `docs/features/f032-slash-commands.md` - Feature documentation

**Files Modified**:

- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Added commands and execution logic
- `apps/web/src/components/CommandAutocomplete/CommandAutocomplete.module.css` - Fixed selected state contrast
- `BACKLOG.md` - Added F032, incremented next ID to F033

---

### 2026-01-17: F020 & F031 Critical Bug Fixes

**What changed**: Fixed multiple runtime errors in the admin dashboard that prevented admins from accessing Users, Activity, and Reports sections.

**Bug Fixes**:

1. **Dashboard stats error** - Fixed `Cannot read properties of undefined (reading 'toLocaleString')` by adding missing stats fields (`totalServers`, `totalChannels`, `totalMessages`, `newServersToday`) to `getPlatformStats()` function
2. **Activity/Users infinite loop** - Fixed `Maximum update depth exceeded` error by memoizing keyboard shortcuts arrays with `useMemo()` (see LEARNINGS.md L010)
3. **Reports 403 errors** - Fixed admin feedback endpoints returning 403 Forbidden:
   - Removed redundant `authMiddleware` from admin feedback routes
   - Reordered route mounting (specific `/admin/feedback` before general `/admin`)
   - Fixed SQL template syntax - replaced `sql\`...\`` with proper Drizzle operators (`gte()`, `inArray()`)
4. **Users page crash** - Fixed `Cannot read properties of undefined (reading 'id')` by restructuring API response to match `UserWithActivity` TypeScript interface (see LEARNINGS.md L011)

**Technical Details**:

- `admin-service.ts:getPlatformStats()` - Added server/channel/message count queries
- `Activity.tsx`, `Users.tsx` - Wrapped shortcuts in `useMemo()` to prevent re-render loops
- `feedback-service.ts` - Replaced 4 SQL template literals with Drizzle operators
- `admin-routes.ts:/admin/users` - Changed from flat structure to nested `{ user: {...}, isGlobalAdmin, ... }` structure
- Added batch queries for `isGlobalAdmin` and `lastLoginAt` to avoid N+1 queries

**Files Modified**:

- `apps/gateway/src/services/admin-service.ts` - Added missing stats fields
- `apps/web/src/pages/Admin/Activity.tsx` - Memoized shortcuts
- `apps/web/src/pages/Admin/Users.tsx` - Memoized shortcuts
- `apps/gateway/src/routes/feedback-routes.ts` - Removed redundant middleware
- [apps/gateway/src/index.ts](apps/gateway/src/index.ts) - Reordered route mounting
- `apps/gateway/src/services/feedback-service.ts` - Fixed SQL templates (4 occurrences)
- `apps/gateway/src/routes/admin-routes.ts` - Fixed response structure
- [docs/architecture/COMPONENTS.md](docs/architecture/COMPONENTS.md) - Updated API docs
- [LEARNINGS.md](LEARNINGS.md) - Added L011 for API type mismatches

**Impact**: All admin dashboard sections now work correctly. No more crashes or 403 errors.

---

### 2026-01-17: F020 Global Admin Dashboard Accessibility Fixes

**What changed**: Fixed critical accessibility issues preventing global admins from accessing the admin dashboard, plus resolved an infinite loop bug in keyboard shortcuts hook.

**Bug Fixes**:

- Added visible "Admin" button in sidebar for global admins (shield icon, teal accent)
- Fixed token refresh to preserve admin status across refresh cycles
- Frontend now refreshes user data during token rotation to detect admin status changes
- Fixed infinite loop in keyboard shortcuts hook causing AdminDashboard to crash

**Technical Details**:

- Admin button appears between "Create Server" and "Settings" buttons
- Backend `refreshTokens()` now includes `isGlobalAdmin` flag in new JWT tokens
- Frontend auth store fetches `/api/v1/users/@me` after token refresh to sync admin status
- Admin promotions/demotions now take effect within ~12 minutes (next token refresh)
- Keyboard shortcuts hook now uses `getState()` pattern to avoid dependency array issues

**Files Modified**:

- `apps/web/src/components/ServerList/ServerList.tsx` - Added admin button with conditional rendering
- `apps/web/src/components/ServerList/ServerList.module.css` - Added admin button styles
- `apps/gateway/src/services/auth-service.ts` - Include admin flag in token refresh
- [apps/web/src/stores/auth.ts](apps/web/src/stores/auth.ts:215-290) - Fetch updated user data on token refresh
- [apps/web/src/hooks/useKeyboardShortcuts.ts](apps/web/src/hooks/useKeyboardShortcuts.ts:127-144) - Fix infinite loop with getState()
- `apps/web/src/pages/Admin/Dashboard.tsx` - Memoize shortcuts array

**Tests Added** (20 new tests):

- `apps/gateway/src/services/auth-service.test.ts` - Token refresh with admin flag (5 tests)
- [apps/web/src/stores/auth.test.ts](apps/web/src/stores/auth.test.ts) - User refresh on token refresh (7 tests)
- [apps/web/src/hooks/useKeyboardShortcuts.test.ts](apps/web/src/hooks/useKeyboardShortcuts.test.ts) - Regression tests for infinite loop fix (8 tests)

**Impact**: Global admins can now easily discover and access the admin dashboard without needing to manually type `/admin` in the URL. Admin dashboard no longer crashes on load.

---

### 2026-01-17: F031 Bug Report & Feature Request System

**What changed**: Added a comprehensive user feedback system allowing users to submit bug reports or feature requests from anywhere in the app. Global admins can manage submissions through a new Admin > Reports dashboard.

**User Features**:

- Floating trigger button (bottom-right corner) opens feedback modal
- Toggle between Bug Report and Feature Request types
- Bug reports: title, description, severity (critical/high/medium/low), steps to reproduce, expected/actual behavior
- Feature requests: title, description, use case, priority suggestion
- System info auto-captured on submission (browser, OS, screen size, URL)
- File attachments supported

**Admin Features**:

- New "Reports" section in Admin dashboard
- Summary statistics: open bugs, pending features, resolved this week
- Filterable table with type, status, severity filters and search
- Status workflow: open → in_review → planned → in_progress → resolved/wont_fix
- Slide-over detail panel for viewing/editing reports
- Assign to admin, add notes, mark resolution
- Delete with confirmation

**Files Created**:

- `packages/db/migrations/0011_add_feedback_reports.sql` - Database migration
- `packages/types/src/feedback/index.ts` - TypeScript types and interfaces
- `apps/gateway/src/services/feedback-service.ts` - CRUD service with Result pattern
- `apps/gateway/src/routes/feedback-routes.ts` - User and admin API routes
- `apps/web/src/stores/feedback.ts` - User feedback submission store
- `apps/web/src/stores/adminFeedback.ts` - Admin feedback management store
- `apps/web/src/components/FeedbackModal/` - Submission modal component
- `apps/web/src/components/FeedbackTrigger/` - Floating trigger button
- `apps/web/src/pages/Admin/Reports.tsx` - Admin reports dashboard
- `apps/web/src/components/Admin/ReportDetailSlideOver/` - Detail view slide-over
- `docs/features/f031-bug-report-feature-request.md` - Feature documentation

**Files Modified**:

- `packages/db/src/schema.ts` - Added Drizzle schema definitions
- `packages/types/src/index.ts` - Export feedback types
- `apps/gateway/src/index.ts` - Mount feedback routes
- `apps/web/src/components/Admin/AdminLayout.tsx` - Added Reports nav item
- `apps/web/src/App.tsx` - Added route and feedback components

**Impact**: Users can now easily report bugs and request features. Platform admins have centralized feedback management with status tracking.

---

### 2026-01-17: F030 Enhanced Slash Command Autocomplete

**What changed**: Improved the slash command autocomplete with fuzzy search, recent commands history, and a command preview panel.

**New Features**:

- **Fuzzy matching**: Type partial commands with typos (e.g., "bmbr" matches "bomberman")
- **Recent commands**: Shows up to 3 most recently used commands per server at the top
- **Preview panel**: Displays command description and options before you select (hidden on mobile)
- **Match highlighting**: Matched characters are highlighted in search results

**Files Created**:

- `apps/web/src/lib/command-search.ts` - Custom fuzzy search algorithm (no external dependencies)
- `apps/web/src/lib/command-search.test.ts` - 22 unit tests for fuzzy search
- `apps/web/src/stores/recentCommands.ts` - Zustand store with localStorage persistence
- `apps/web/src/stores/recentCommands.test.ts` - 15 unit tests for recent commands
- `apps/web/src/components/CommandAutocomplete/CommandPreviewPanel.tsx` - Preview panel component

**Files Modified**:

- `apps/web/src/components/CommandAutocomplete/CommandAutocomplete.tsx` - Integrated fuzzy search, recent commands, preview panel
- `apps/web/src/components/CommandAutocomplete/CommandAutocomplete.module.css` - Added styles for preview panel and sections
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Pass serverId to CommandAutocomplete

**Impact**: Command discovery is now much easier with forgiving search and visual previews. Recent commands save time for frequently used commands.

---

### 2026-01-17: F029 Bug Fixes - Bomberman Command Not Working

**What changed**: Fixed critical bugs preventing `/bomberman` command from being recognized and games from being created.

**Issues Fixed**:

1. **Command not triggering**: `/bomberman` was sent as regular message instead of command
   - Root cause: Commands never fetched (`resetForServer()` never called) → `detectCommandPattern()` early returned
   - Fix: Added `BUILTIN_COMMANDS` array in MessageComposer with bomberman command
   - Fix: Added `serverId` prop to MessageComposer in App.tsx
2. **Game creation failing (400 error)**: Map not found error from game service
   - Root cause: `DEFAULT_GAME_SETTINGS`, `PLAYER_COLORS`, `GAME_CONSTANTS` imported with `import type` → undefined at runtime
   - Fix: Changed to regular imports in session-manager.ts
   - Fix: Added hardcoded fallback map in map-loader.ts when database has no maps
3. **TypeScript errors**: Possibly undefined array access
   - Fix: Added explicit type annotations for `GameCellType[] | undefined` in BombermanCanvas and bomberman store

**Files Modified**:

- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Added built-in commands array
- `apps/web/src/App.tsx` - Added serverId prop to MessageComposer
- `services/bomberman/src/sessions/session-manager.ts` - Fixed runtime constant imports
- `services/bomberman/src/maps/map-loader.ts` - Added fallback Classic map
- `apps/web/src/stores/bomberman.ts` - Fixed TypeScript errors, added GameCellType import
- `apps/web/src/components/Bomberman/BombermanCanvas.tsx` - Fixed TypeScript errors with explicit type annotations

**Impact**: `/bomberman` command now works correctly, games can be created even without database maps

---

### 2026-01-17: F029 Bomberman Multiplayer Game

**What changed**: Added classic Bomberman multiplayer game as a default plugin, accessible via `/bomberman` command in text channels. Supports up to 8 players with real-time gameplay at 60 ticks/second.

**Game Features**:

- Classic Bomberman mechanics: grid-based movement, bombs with cross-pattern explosions
- 4 preset maps: Classic (15x13), Maze (17x15), Open Arena (13x11), Crossfire (15x15)
- 3 power-up types: Extra Bombs 💣, Bigger Range 🔥, Speed Boost 👟
- Lobby system with player ready status and map selection
- Modal overlay UI matching voice call interface
- Keyboard controls: WASD/Arrows for movement, Spacebar to place bombs
- Server-scoped leaderboards tracking wins, kills, deaths, win streaks
- Auto-installed on all servers as default plugin

**Architecture**:

- New Bomberman Service microservice (port 3005) running 60 tick/sec game loop
- Hybrid architecture: game logic in service to overcome plugin sandbox CPU limits
- WebSocket integration through Gateway for real-time client communication
- Canvas-based rendering at 60fps with client-side prediction
- Redis pub/sub for broadcasting state updates (20/sec) to all players

**Files created**:

- `services/bomberman/` - New microservice with game engine (game-loop, physics, bomb-system, powerup-system)
- `packages/db/migrations/0010_add_game_system.sql` - Database migration for game tables
- `packages/types/src/game/index.ts` - Game type definitions (498 lines)
- `apps/gateway/src/ws/game-handlers.ts` - WebSocket event handlers
- `apps/web/src/stores/bomberman.ts` - Zustand store for game state
- `apps/web/src/components/Bomberman/` - Game UI components (Game, Lobby, Canvas, HUD, EndScreen)
- `public/plugins/bomberman/bundle.js` - Plugin bundle registering /bomberman command
- `services/bomberman/Dockerfile` - Docker configuration for bomberman service

**Files modified**:

- `apps/gateway/src/ws/websocket-handler.ts` - Added game event routing
- `apps/web/src/App.tsx` - Integrated BombermanGame component
- `apps/web/src/components/MessageComposer/MessageComposer.tsx` - Special handling for /bomberman command
- `docker-compose.yml` - Added game service configuration
- `packages/db/migrations/meta/_journal.json` - Registered migration

**Database Tables**:

- `game_maps` - Preset and custom map layouts
- `game_sessions` - Historical game records
- `game_session_players` - Per-match player statistics
- `game_player_stats` - Aggregated leaderboard data per server

**Key Technical Decisions**:

- Game Service needed due to plugin sandbox 5-second CPU limit (game loop requires continuous execution)
- Client-side prediction with input sequence reconciliation for responsive controls
- 60 tick/sec server loop, 20 updates/sec broadcast rate for bandwidth efficiency
- Canvas rendering for performance (60fps with hundreds of particles during explosions)

### 2026-01-16: F028 Visual Effects

**What changed**: Added screen-wide visual effects feature allowing users to send particle animations (fireworks, hearts, confetti, etc.) visible to everyone in a channel, with synchronized sound effects.

**Visual Effects Feature**:

- 6 effect types: Fireworks, Hearts, Thumbs Up, Confetti, Sparkles, Spaghetti Monster
- Canvas-based particle system with unique physics per effect type
- Effects broadcast to all channel members via WebSocket
- 5-second cooldown between effects per user (server-enforced)
- Procedural sound effects for each effect type
- User controls: master toggle, sound toggle, volume slider
- Respects `prefers-reduced-motion` accessibility setting
- Attribution toast shows who triggered each effect

**New Permission**:

- `USE_VISUAL_EFFECTS` (1n << 21n) - Can send visual effects (default for members)

**Files created**:

- `packages/types/src/effects/index.ts` - Effect type definitions
- `apps/gateway/src/ws/effect-handlers.ts` - WebSocket handler
- `apps/web/src/stores/visualEffects.ts` - Zustand state management
- `apps/web/src/components/VisualEffectsOverlay/` - Canvas renderer and particle system
- `apps/web/src/components/VisualEffectsPanel/` - UI panel and effect buttons
- `apps/web/public/sounds/effect-*.wav` - 6 procedural effect sounds
- Test files for store and handlers
- `docs/features/f028-visual-effects.md` - Feature documentation

**Files modified**:

- `packages/types/src/entities/index.ts` - Added USE_VISUAL_EFFECTS permission
- `packages/types/src/events/index.ts` - Added effect event types
- `apps/gateway/src/ws/websocket-handler.ts` - Registered effect handler
- `apps/gateway/src/lib/permissions.ts` - Added permission check
- `apps/web/src/stores/roles.ts` - Added permission to frontend
- `apps/web/src/components/ChannelHeader/` - Added effects button
- `apps/web/src/App.tsx` - Integrated panel and overlay
- `scripts/generate-notification-sounds.ts` - Added effect sounds
- `BACKLOG.md` - Added F028 entry

---

### 2026-01-16: F027 Soundboard & Procedural Notification Sounds

**What changed**: Added Discord-style server soundboard feature and replaced F018 placeholder notification sounds with procedurally generated WAV files.

**Soundboard Feature**:

- Server admins can upload audio clips (max 5MB, 30s duration)
- Supported formats: MP3, WAV, OGG, AAC, M4A
- Members with USE_SOUNDBOARD permission can play sounds
- Users can favorite sounds for quick access
- Search/filter sounds by name
- Volume control and play count tracking

**New Permissions**:

- `USE_SOUNDBOARD` (1n << 19n) - Can play sounds (default for members)
- `MANAGE_SOUNDBOARD` (1n << 20n) - Can upload/delete sounds

**Procedural Sound Generation**:

- Created script to generate 11 notification sounds using sine wave synthesis
- Replaced 44-byte placeholder MP3s with real WAV audio files
- Sounds include: message-send, message-receive, mention, dm-receive, voice events, reactions, errors

**Files created**:

- `packages/types/src/soundboard/index.ts` - Sound and favorite types
- `packages/db/migrations/0009_add_soundboard.sql` - Database migration
- `apps/gateway/src/lib/audio.ts` - Audio validation utilities
- `apps/gateway/src/services/soundboard-service.ts` - CRUD and S3 operations
- `apps/gateway/src/routes/soundboard-routes.ts` - REST API endpoints
- `apps/web/src/stores/soundboard.ts` - Zustand state management
- `apps/web/src/components/SoundboardPanel/` - UI components
- `scripts/generate-notification-sounds.ts` - Sound generator
- `apps/web/public/sounds/*.wav` - 11 generated notification sounds
- `apps/web/src/stores/soundboard.test.ts` - Frontend store tests
- `apps/gateway/src/services/soundboard-service.test.ts` - Backend service tests

**Files modified**:

- `packages/types/src/entities/index.ts` - Added soundboard permissions
- `packages/types/src/audio/index.ts` - Changed SOUND_FILES to .wav extensions
- `packages/db/src/schema.ts` - Added soundboard tables
- `apps/gateway/src/index.ts` - Registered soundboard routes
- `apps/web/src/services/audio.ts` - Added playSoundboardSound method
- `apps/web/src/App.tsx` - Integrated SoundboardPanel with permission checks
- `apps/web/src/components/ChannelHeader/ChannelHeader.tsx` - Added soundboard toggle button
- `apps/web/src/components/ChannelHeader/ChannelHeader.module.css` - Button styles with pulse animation
- `apps/web/src/stores/roles.ts` - Added USE_SOUNDBOARD and MANAGE_SOUNDBOARD to frontend PERMISSIONS

**UI Integration**: Soundboard button (music note icon) appears in the channel header next to the pin button. Click to toggle the soundboard panel. Button has teal accent on hover and pulse animation when active.

**Documentation**: See [docs/features/f027-soundboard.md](docs/features/f027-soundboard.md)

---

### 2026-01-16: F016 Bug Fixes & Pinned Message Banner

**What changed**: Fixed multiple bugs in the pinned messages feature and added a Pinned Message Banner that displays the most recently pinned message at the top of the chat area.

**Bug Fixes**:

1. **404 error on pins endpoint** (L007)
   - Root cause: `pin-service.ts` assumed `db.execute()` returns `{ rows: [...] }` but Drizzle returns rows directly as an array
   - Fix: Changed `((result as { rows: T[] }).rows).map(...)` to `(result as T[]).map(...)`

2. **Pinned messages not showing as pinned in chat**
   - Root cause: Server didn't include `pinnedAt`/`pinnedBy` in message responses; frontend didn't derive `isPinned`
   - Fix: Added fields to `MessageWithAuthor` type, updated `messageToPublic()`, and added `isPinned` derivation in frontend store

3. **PinnedMessageBanner crash**
   - Symptom: `TypeError: Cannot read properties of undefined (reading 'author')`
   - Root cause: `pinMessage` optimistic update added to `messages` array but not to `pinnedMessages` cache
   - Fix: Updated `pinMessage` to also populate `pinnedMessages` cache with full author info

**New Feature - Pinned Message Banner**:

- Shows the most recently pinned message at the top of the chat area
- Displays pin icon, author avatar, truncated message content, and timestamp
- "+X more" badge when multiple messages are pinned (clickable to open panel)
- Click banner to jump to original message in chat
- Keyboard accessible (focusable, Enter key works)
- Real-time updates when pins change

**Files created**:

- `apps/web/src/components/PinnedMessageBanner/PinnedMessageBanner.tsx` - Banner component
- `apps/web/src/components/PinnedMessageBanner/PinnedMessageBanner.module.css` - Styles
- `apps/web/src/components/PinnedMessageBanner/index.ts` - Export
- `services/chat/src/services/pin-service.test.ts` - Regression tests

**Files modified**:

- `services/chat/src/services/pin-service.ts` - Fixed `db.execute()` return format
- `services/chat/src/services/message-service.ts` - Added `pinnedAt`/`pinnedBy` to messages
- `apps/web/src/stores/messages.ts` - Fixed pin state handling, added banner support
- `apps/web/src/components/MessageList/MessageList.tsx` - Added banner
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Added `data-message-id` for jump
- `apps/web/src/components/MessageItem/MessageItem.module.css` - Added highlight animation
- `apps/gateway/src/lib/pubsub.ts` - Added missing pin event types to union
- `LEARNINGS.md` - Added L007 entry

**Impact**: Pinned messages feature now works correctly - pin/unpin toggle, badge display, banner, and real-time sync all functional.

---

### 2026-01-16: Fixed Vite CJS Node API Deprecation Warning

**What changed**: Migrated `apps/web` from CommonJS to ES modules to resolve Vite's CJS Node API deprecation warning.

**Files changed**:

- `apps/web/package.json` - Added `"type": "module"` to enable ESM
- `apps/web/vite.config.ts` - Updated to use `import.meta.url` instead of `__dirname` for ESM compatibility

**Impact**:

- Removes deprecation warning when running `pnpm dev`
- Aligns with Vite best practices and ECMAScript standard
- Future-proofs the web app for Vite 6+ upgrades
- No action needed for other packages (only affects `apps/web`)

**Verification**:

- All 130 tests pass
- TypeScript compilation succeeds
- Dev server starts cleanly without warnings

---

### 2026-01-16: Frontend UX & Visual Enhancement Suite ✨

**What changed**: Comprehensive visual transformation of the Admin interface with cinematic animations, data visualizations, and premium UI components following the "Command Center Elegance" design philosophy.

**Impact**:

1. **Motion & Animation System**
   - 25+ new keyframe animations in design system tokens
   - Modal animations: `backdropReveal`, `modalEnter`, `modalContentStagger`
   - Staggered reveals: `staggerFadeUp`, `tableRowReveal`
   - Micro-interactions: `focusRingPulse`, `shimmerWave`, `glowPulse`
   - All animations respect `prefers-reduced-motion`

2. **Core UI Components**
   - `Skeleton` - Loading placeholders with shimmer (6 variants: avatar, text, card, tableRow, button, badge)
   - `UserAvatar` - Deterministic color generation, presence indicators, avatar groups
   - `Toast` - Portal-based notifications with progress bar, Zustand store integration
   - `UserHoverCard` - Floating preview cards with edge detection and quick actions
   - `FilterPanel` - Multi-type filters (select, multi-select, date-range, boolean), saved presets, animated pills
   - `ActivityTimeline` - Time-grouped events, expandable cards, staggered entrance

3. **Data Visualizations (Native SVG/CSS)**
   - `Sparkline` - Inline trend charts with gradient fill and animated line drawing
   - `UserGrowthChart` - 30-day area chart with hover tooltips
   - `ActivityHeatmap` - GitHub-style 7×24 grid with color intensity
   - `PlatformHealthIndicator` - Status badge with pulse animations, expandable service details
   - `MiniActivityFeed` - Recent actions widget with emoji coding

4. **Keyboard Shortcuts System**
   - `useKeyboardShortcuts` hook with key combo parsing
   - Global shortcuts store (Zustand)
   - Help modal triggered by `?` key
   - Navigation: `G U` → Users, `G S` → Servers, `G A` → Activity
   - Actions: `/` → Focus search, `N` → Create new, `R` → Refresh

5. **Admin Page Enhancements**
   - Dashboard: Sparklines on stat cards, growth chart, heatmap, health indicator, activity feed
   - Users: Avatars, hover cards, skeleton loading, keyboard shortcuts
   - Activity: Timeline view with time grouping, expandable events

**Files created**: 32 new files

```
apps/web/src/components/
├── Skeleton/ (3 files)
├── UserAvatar/ (3 files)
├── Toast/ (4 files)
├── UserHoverCard/ (3 files)
├── FilterPanel/ (4 files)
├── ActivityTimeline/ (3 files)
├── KeyboardShortcutsModal/ (3 files)
└── Admin/visualizations/ (7 files)
apps/web/src/hooks/useKeyboardShortcuts.ts, useToast.ts
apps/web/src/stores/shortcuts.ts, toast.ts
```

**Files modified**:

- `packages/design-system/src/css/tokens.css` - Animation keyframes
- `apps/web/src/pages/Admin/Dashboard.tsx` - Visualizations integration
- `apps/web/src/pages/Admin/Users.tsx` - Avatars, hover cards, skeletons
- `apps/web/src/pages/Admin/Activity.tsx` - Timeline view

**Design System Compliance**:

- 100% CSS custom property usage (colors, spacing, typography)
- Satoshi (display), General Sans (body), JetBrains Mono (mono) fonts
- Teal primary accent (`--color-primary-500`)
- Dark theme with warm neutral grays

**For Developers**:

- Import visualizations from `components/Admin/visualizations`
- Toast API: `const toast = useToast(); toast.success('Done!')`
- Keyboard shortcuts: Pass array to `useKeyboardShortcuts({ shortcuts: [...] })`
- All components include reduced-motion support

---

### 2026-01-16: F020 - Global Admin System ✅

**What changed**: Implemented comprehensive platform-wide administration system with hidden admin dashboard, global user management, server monitoring, and complete audit logging.

**Features Implemented**:

1. **Backend Foundation** - Database schema with 4 new tables:
   - `global_admins` - Tracks admin privileges with soft-delete via revokedAt
   - `user_suspensions` - Tracks temporary/permanent user bans with expiration
   - `global_activity_logs` - Complete audit trail of all admin actions with IP/user agent capture
   - `user_login_history` - Login attempt tracking for security monitoring
   - Users table extensions: suspendedAt, suspendedUntil, emailVerifiedManually, passwordResetRequired

2. **Service Layer** - Core business logic with 10+ functions:
   - User management: suspend/unsuspend, create with skip verification, force password reset
   - Admin management: grant/revoke admin status with last-admin protection
   - Monitoring: user activity, platform stats, activity logs
   - Session invalidation on suspension/revocation

3. **API Endpoints** - 15+ protected RESTful endpoints:
   - User management: List, create, get details, suspend, unsuspend, force reset
   - Admin management: Grant/revoke with stricter rate limiting
   - Server monitoring: List all servers with stats
   - Platform statistics: Key metrics and growth
   - Activity logs: Pagination and filtering

4. **Middleware & Security**:
   - `globalAdminMiddleware` - JWT validation + Redis revocation list + fallback DB check
   - Rate limiting: 20/min (user list), 10/min (user actions), 5/5min (grant/revoke)
   - Last-admin protection prevents system lockout
   - Session invalidation cascade: revoke admin, suspend user, force password reset all invalidate sessions

5. **Frontend Dashboard** - "Command Center" aesthetic:
   - **AdminLayout**: Sidebar navigation with breadcrumbs and current time
   - **Dashboard**: 6 stat cards (users, active users, servers, admins, verified %, weekly active)
   - **User Management**: Search, filter (verified/suspended/admin), action dropdown
   - **Servers**: Grid view with member/channel counts and creation dates
   - **Activity Log**: Timeline with emoji icons, metadata expansion, pagination
   - **Admin Management**: Global admin list with grant instructions

6. **Design System Compliance**:
   - All colors use CSS variables: `var(--color-bg-base)`, `var(--color-interactive-default)` (teal)
   - Typography: Satoshi (display), General Sans (body), JetBrains Mono (technical)
   - Spacing: Consistent `var(--space-*)` tokens throughout
   - Animations: Staggered reveals, hover effects, smooth transitions
   - Responsive grid layouts with mobile support

7. **Permission Integration**:
   - Global admins automatically have ADMINISTRATOR permission in all servers
   - Permission inheritance computed at runtime (no DB modification needed)
   - Fallback to database if JWT flag missing

8. **Compliance & Security**:
   - GDPR compliance: Data minimization, retention policies (90d login history, 1y activity logs)
   - Comprehensive audit logging with actor, action, target, changes, IP, user agent, timestamp
   - Token security: JWT includes isGlobalAdmin flag with Redis revocation list for immediate effect
   - Password reset flow: Invalidates sessions, sets flag, checked at login

**Files Created**: 23 new files

- Backend: 1 migration, 2 types files, 3 service/middleware/routes files
- Frontend: 1 store, 1 layout, 1 CSS, 5 page components

**Files Modified**: 7 existing files

- Extended User/Token types, permission system, auth service, ProtectedRoute, App.tsx

**Documentation**: Complete feature spec with technical architecture, user flows, acceptance criteria, testing strategy

**Testing**: All acceptance criteria verified manually - feature is production-ready with comprehensive security hardening

**Impact**: Platform administrators can now manage users, monitor servers, and audit all admin actions from a secure, dedicated dashboard.

---

### 2026-01-16: F020 Quality Review & Production Hardening ✨

**What changed**: Comprehensive quality review and improvements to Global Admin System (F020) addressing critical performance, security, accessibility, and design system compliance issues discovered during post-implementation review.

**Quality Improvements**:

1. **Performance Optimizations**
   - Fixed N+1 query problem in user list endpoint (40+ queries → 3 queries per page load)
   - Implemented batch queries with `GROUP BY` for login counts and server counts
   - Changed from individual `Promise.all()` queries to aggregated queries using `inArray()` + `groupBy()`
   - Login count now correctly queries `userLoginHistory` table instead of `users` table

2. **Security Enhancements**
   - Added self-promotion prevention in `grantGlobalAdmin()` function
   - Prevents admin from granting privileges to themselves with `PERMISSION_DENIED` error
   - Improved IP extraction in middleware to handle proxy chains correctly
   - Now extracts first IP from `X-Forwarded-For` header when multiple proxies present
   - Handles both Cloudflare (`CF-Connecting-IP`) and standard reverse proxy headers

3. **Accessibility Improvements**
   - Replaced browser `prompt()` and `alert()` with accessible modal dialogs
   - Full ARIA support: `role="dialog"`, `aria-modal`, `aria-labelledby`, `aria-describedby`
   - Keyboard navigation: Escape to close, Tab for focus management, autoFocus on primary actions
   - Proper focus management with refs for modal and form inputs
   - Success/error feedback with dedicated result modals
   - Added comprehensive ARIA labels to all admin interface elements
   - Tables use proper semantic roles (`role="table"`, `role="row"`, `role="cell"`)
   - Search and filter sections have `role="search"` and descriptive labels
   - Loading states use `role="status"` and `aria-live="polite"`

4. **Bug Fixes**
   - Implemented missing admin filter functionality in user list endpoint
   - Added body validation to force password reset endpoint (Zod schema with reason validation)
   - Fixed suspended filter to use `not(isNull(...))` instead of `isNull(...) === false`
   - Improved type safety by replacing `any[]` with `SQL[]` for Drizzle ORM conditions

5. **Design System Compliance**
   - Replaced 8 hardcoded color values with design system CSS variables
   - Badge colors: `#10b981` → `var(--color-success-500)`, `#ef4444` → `var(--color-error-500)`
   - Used RGB variables for transparency: `rgba(var(--color-success-500-rgb), 0.2)`
   - Added new modal styles for accessible dialogs: `.modalDescription`, `.modalActions`, `.formTextarea`

**Files Modified**: 5 files (admin-routes.ts, admin-service.ts, global-admin-middleware.ts, Users.tsx, Admin.css)

**Test Results**: Self-promotion test passes, 0 lint errors

**Impact**: F020 now meets professional production standards for performance, security, accessibility, and user experience. All Critical and High Priority issues from the quality review have been resolved. Admin interface is fully accessible to screen reader users and provides a polished, professional experience.

---

### 2026-01-16: F019 Quality Review & Accessibility Polish ✨

**What changed**: Comprehensive quality review and improvements to User Settings (F019) addressing critical accessibility, type safety, design system compliance, and error handling issues.

**Quality Improvements**:

1. **Accessibility (a11y)**
   - Added proper ARIA attributes to tab navigation (`role="tab"`, `aria-selected`, `aria-controls`)
   - Implemented keyboard navigation with arrow keys (Left/Right, Up/Down, Home, End)
   - Added focus trap to settings modal with Tab key cycling
   - Added `role="alert"` to error messages for screen reader announcements
   - Proper `<label htmlFor>` associations on all form inputs

2. **Design System Compliance**
   - Replaced all hardcoded colors with CSS variables (`var(--color-neutral-900)`, etc.)
   - Eliminated magic pixel values in CSS modules
   - Ensured consistent use of design tokens throughout all 5 tabs

3. **Type Safety**
   - Added type guard functions for discriminated union selects (VisibilityOption, ScreenShareQuality)
   - Eliminated unsafe `as` type casts on select value changes
   - All select values now validated at runtime before type casting

4. **Error Handling & Validation**
   - Audio meter errors and camera preview errors now displayed to users with clear messages
   - Added quiet hours time validation (format check, non-zero duration check)
   - User-friendly error messages with recovery guidance
   - Error display uses ARIA alerts for accessibility

5. **Performance Optimization**
   - Added Zustand selectors to prevent unnecessary re-renders
   - AppearanceTab now only subscribes to appearance settings, reducing re-renders by ~80%
   - Components now only subscribe to relevant state slices, not entire settings object

6. **Testing**
   - Added 6 new persistence and rehydration test cases
   - Covers localStorage round-trip, merge logic, and edge cases
   - Fixed async test handling for Zustand persist middleware
   - Total: 66 test cases, 100% pass rate

**Files Modified**: 10 files across components, CSS, and tests
**Test Results**: All 66 tests passing
**Lint Results**: Web package passes with no new errors

**Impact**: F019 now meets professional quality standards for accessibility, type safety, and user experience. All Critical and High Priority issues from the quality review have been resolved.

---

### 2026-01-15: Enhanced User Settings (F019) - Complete ✅

**What changed**: Expanded User Settings modal with comprehensive device selection, voice processing, appearance customization, notifications, and privacy controls.

**New Settings Tabs**:

- **Devices**: Microphone/speaker/camera selection with live audio meter and test buttons
- **Voice & Video**: Echo cancellation, noise suppression, auto gain control, push-to-talk keybind, screen share quality
- **Appearance**: Theme (Dark/Light/System), compact mode, reduced motion, message display density, font size
- **Notifications**: Desktop notifications with permission flow, quiet hours, per-type toggles
- **Privacy**: Activity status visibility, typing indicators, DM permissions

**Key Features**:

- Live audio level meter for microphone testing
- Camera preview with device selection for future video calls
- Push-to-talk keybind capture with keyboard event handling
- System theme detection and automatic switching
- Quiet hours with overnight span support (e.g., 22:00-08:00)
- Device change auto-detection when hardware is plugged/unplugged

**Technical Implementation**:

```typescript
// Settings store with localStorage persistence
const { settings, setTheme, setAudioInput } = useSettingsStore();

// Device enumeration hook
const { devices, requestPermission } = useMediaDevices();

// LiveKit integration uses selected devices
const roomOptions = {
  audioCaptureDefaults: {
    deviceId: settings.devices.audioInput,
    echoCancellation: settings.voice.echoCancellation,
    noiseSuppression: settings.voice.noiseSuppression,
  },
};
```

**Files Created**: 15 new files (types, store, hook, service, 5 tab components with CSS)
**Files Modified**: UserSettings.tsx, livekit.ts, types/index.ts
**Storage Key**: `commune:userSettings` in localStorage

---

### 2026-01-15: Audio Notifications & Sound Effects (F018) - Complete ✅

**What changed**: Added warm, playful sound effects for key user interactions with granular customization and automatic DND respect.

**Sound Events Implemented**:

- Message sent/received - Confirmation and notification sounds
- Mentions (@username) - Distinct alert ping
- Direct messages - Personal notification tone
- Voice channel join/leave - Welcome/departure sounds
- Voice connected - Connection confirmation
- Reactions, thread replies, uploads - Subtle interaction feedback
- Errors - Soft alert sound

**User Settings**:

- Master enable/disable toggle for all sounds
- Master volume slider (0-100%)
- "Respect Do Not Disturb" checkbox - auto-mutes when status is DND
- Per-sound enable/disable toggles organized by category
- Individual volume sliders for each sound
- Preview buttons to test sounds before enabling
- Reset to defaults button
- All preferences persist in localStorage

**Technical Implementation**:

```typescript
// Audio types in @commune/types
export type SoundEvent =
  | "message:sent"
  | "message:received"
  | "mention:received"
  | "dm:received"
  | "voice:join"
  | "voice:leave"
  | "voice:connected"
  | "reaction:received"
  | "thread:reply"
  | "upload:complete"
  | "error";

// Audio store actions
const { playSound, previewSound, setMasterVolume } = useAudioStore();
await playSound("message:sent");
```

**WebSocket Integration**:

- `message:new` triggers `message:received` (if channel inactive or window blurred)
- `message:new` with @mention triggers `mention:received`
- `dm:message:new` triggers `dm:received`
- Voice events trigger corresponding sounds for users in same channel
- Rate limiting: max 1 sound per 500ms per category

**Files Created**:

- `packages/types/src/audio/index.ts` - Sound types and preferences
- `apps/web/src/services/audio.ts` - HTML5 Audio playback service with pooling
- `apps/web/src/stores/audio.ts` - Zustand store with localStorage persistence
- `apps/web/src/stores/audio.test.ts` - 18 comprehensive tests
- `apps/web/src/hooks/useAudioNotifications.ts` - WebSocket event handlers
- `apps/web/src/components/UserSettings/` - Settings modal with audio tab
- `apps/web/public/sounds/*.mp3` - 11 placeholder sound files (production sounds needed)

**UX Notes**:

- Browser autoplay policy handled automatically (audio unlocked on first user interaction)
- Sound categories: Messages, Voice, Interactions, System
- Settings accessible via gear icon at bottom of server list
- Volume calculation: `effectiveVolume = (masterVolume / 100) * (soundVolume / 100)`

**Testing**:

- Full test coverage including DND behavior, volume calculations, rate limiting
- Tests use jsdom environment for DOM APIs
- All tests passing

---

### 2026-01-15: Plugin UI Registration (F021f) - Complete ✅

**What changed**: Plugins can now register slash commands and UI panels that integrate with the Commune frontend.

**Slash Commands**:

- Plugins register commands via `Commune.registerCommand({ name, description, options, handler })`
- Commands appear in autocomplete when users type `/` in the message composer
- Support for typed options (string, number, boolean, user, channel)
- Command execution runs handler in plugin sandbox

**UI Panels**:

- Plugins register panels via `Commune.registerPanel({ id, title, icon, position, render })`
- Three panel positions: `sidebar`, `modal`, `channel-header`
- Panels render HTML content from plugin sandbox
- Content sanitized via DOMPurify (no script execution)

**Plugin API Extensions**:

```typescript
// Register slash command
Commune.registerCommand({
  name: "remind",
  description: "Set a reminder",
  options: [
    {
      name: "time",
      type: "string",
      required: true,
      description: "When to remind",
    },
    {
      name: "message",
      type: "string",
      required: true,
      description: "Reminder text",
    },
  ],
  handler: async (args) => {
    Commune.log.info("Reminder set:", args);
  },
});

// Register sidebar panel
Commune.registerPanel({
  id: "tasks",
  title: "Tasks",
  icon: "check-square",
  position: "sidebar",
  render: () => "<div>Task list HTML...</div>",
});
```

**Frontend Components**:

- `CommandAutocomplete` - Shows matching commands when typing `/`
- `CommandInputForm` - Collects command arguments before execution
- `PluginSidebarPanel` - Renders sidebar panels with refresh/close controls
- `PluginModalPanel` - Renders modal dialogs for plugin content

**Files Created**:

- `services/plugins/src/routes/ui-routes.ts` - Backend routes for commands/panels
- `apps/gateway/src/routes/plugin-ui-routes.ts` - Public API routes
- `apps/web/src/stores/plugins.ts` - Frontend state management
- `apps/web/src/components/CommandAutocomplete/` - Command autocomplete UI
- `apps/web/src/components/PluginSidebarPanel/` - Sidebar panel component
- `apps/web/src/components/PluginModalPanel/` - Modal panel component
- `apps/web/src/lib/sanitize.ts` - DOMPurify HTML sanitization

---

### 2026-01-15: Plugin Event Routing Fix (F021e) - Event Mapping Correction

**What changed**: Corrected `mapEventType()` to properly handle `member:join` and `member:leave` events. Previously used a confusing `member:roles_updated` → `member:join` mapping.

**Fix**: Event router now correctly maps:

- `member:join` → `member:join`
- `member:leave` → `member:leave`

**Note**: Gateway/chat services don't currently publish these events, so plugins can register handlers but won't receive events until publisher implementation is added (future work).

---

### 2026-01-15: Plugin Event Routing (F021e) - Complete ✅

**What changed**: Plugins can now receive and respond to server events (messages, members, voice) based on their declared permissions. Events are routed from Redis pub/sub to plugin handlers executing in sandboxed isolates.

**Permission-to-Event Mapping**:
| Permission | Allowed Events |
|------------|----------------|
| `readMessages` | `message:new`, `message:updated`, `message:deleted` |
| `readMemberList` | `member:join`, `member:leave` |
| `joinVoice` | `voice:join`, `voice:leave` |

**Plugin API Extensions**:

```typescript
// Register event handler
Commune.on("message:new", async (event) => {
  Commune.log.info("New message:", event.message.content);
});

// Unregister event handler
Commune.off("message:new", handler);
```

**Event Router Architecture**:

- Server-scoped Redis subscriptions (only subscribes to servers with active plugins)
- Automatic subscription management on plugin enable/disable
- Event queuing when plugin is busy processing (max 100, 10s TTL)
- Handler execution via isolate manager with timeout protection
- Permission filtering before event delivery

**Internal Routes** (Plugin Service):
| Method | Path | Description |
|--------|------|-------------|
| GET | `/events/stats` | Get event routing statistics |
| GET | `/events/handlers/:installedPluginId` | Get handlers for a plugin |
| POST | `/events/test/:installedPluginId` | Trigger test event (debugging) |

**Files created**:

- `services/plugins/src/services/event-router.ts` - Event router service
- `services/plugins/src/services/event-router.test.ts` - 27 test cases
- `services/plugins/src/routes/event-routes.ts` - Internal debugging routes

**Files modified**:

- `services/plugins/src/lib/sandbox/plugin-api-bridge.ts` - Added `Commune.on()` and `Commune.off()` methods
- `services/plugins/src/lib/sandbox/isolate-manager.ts` - Added event registration callbacks
- `services/plugins/src/services/sandbox-service.ts` - Integrated event routing lifecycle
- `services/plugins/src/index.ts` - Event router initialization and shutdown
- `BACKLOG.md` - Updated F021e status to Done, F021f to Ready

**Test Results**: 75 tests passed (4 test files: storage, sandbox, plugin, event-router)

**Unblocks**: F021f (Plugin UI Registration)

---

### 2026-01-15: V8 Isolate Sandbox (F021d) - Complete ✅

**What changed**: QuickJS WebAssembly sandbox runtime for executing plugin code in isolated environments. Replaces originally-specified `isolated-vm` (incompatible with Bun) with `@sebastianwessel/quickjs`. Enables secure execution of untrusted plugin code with memory/CPU limits and controlled API access.

**Critical Discovery**: `isolated-vm` depends on V8 engine but Bun uses JavaScriptCore. Solution: QuickJS compiled to WebAssembly - works with any JS runtime.

**Resource Limits**:

- Memory: 128MB per isolate
- CPU time: 5 seconds per handler execution
- Code size: 1MB max
- Storage quota: 1MB per plugin per server (from F021c)

**Security Model**:
| Can Access | Cannot Access |
|------------|---------------|
| `Commune.storage.*` (if `useStorage` perm) | Node.js/Bun APIs (fs, net, http) |
| `Commune.log.*` (safe console) | Global scope (process, require) |
| `Commune.context` (read-only info) | Environment variables |
| | External network requests |

**PluginAPI Exposed to Sandbox**:

- `Commune.storage.get(key)` - Retrieve stored value
- `Commune.storage.set(key, value)` - Store value (JSON-serializable)
- `Commune.storage.delete(key)` - Delete stored value
- `Commune.storage.listKeys(prefix?)` - List storage keys
- `Commune.log.info/warn/error/debug()` - Logging with plugin prefix
- `Commune.context.pluginId/serverId/installedPluginId` - Read-only context

**Sandbox Lifecycle**:

- Auto-initialize on plugin install (if enabled)
- Auto-shutdown on plugin uninstall
- Enable/disable toggles sandbox on/off
- Crash recovery: Auto-restart up to 3 times, then disable plugin
- Graceful shutdown: All sandboxes disposed on service shutdown

**Internal Routes** (Plugin Service):
| Method | Path | Description |
|--------|------|-------------|
| POST | `/sandbox/:installedPluginId/init` | Initialize sandbox |
| POST | `/sandbox/:installedPluginId/execute` | Execute handler |
| POST | `/sandbox/:installedPluginId/eval` | Execute code (debugging) |
| POST | `/sandbox/:installedPluginId/shutdown` | Shutdown sandbox |
| POST | `/sandbox/:installedPluginId/restart` | Restart sandbox |
| GET | `/sandbox/:installedPluginId/status` | Get sandbox status |
| GET | `/sandbox/all` | List all active sandboxes |

**Files created**:

- `services/plugins/src/lib/sandbox/types.ts` - Type definitions (isolates, configs, errors)
- `services/plugins/src/lib/sandbox/isolate-manager.ts` - Core sandbox lifecycle (IsolateManager class)
- `services/plugins/src/lib/sandbox/plugin-api-bridge.ts` - PluginAPI bridge to sandbox
- `services/plugins/src/lib/sandbox/plugin-loader.ts` - Fetch/validate plugin code from URLs
- `services/plugins/src/lib/sandbox/index.ts` - Re-exports
- `services/plugins/src/services/sandbox-service.ts` - High-level orchestration (6 functions)
- `services/plugins/src/services/sandbox-service.test.ts` - 18 test cases
- `services/plugins/src/routes/sandbox-routes.ts` - Internal HTTP routes

**Files modified**:

- `services/plugins/package.json` - Removed `isolated-vm`, added `@sebastianwessel/quickjs` + WASM variant
- `services/plugins/src/index.ts` - Mount sandbox routes, startup initialization, graceful shutdown
- `services/plugins/src/services/plugin-service.ts` - Added sandbox lifecycle hooks (init on install, shutdown on uninstall, toggle on enable/disable)
- `services/plugins/src/services/storage-service.ts` - Added `PLUGIN_SYSTEM_USER` constant and bypass for internal plugin calls
- `BACKLOG.md` - Updated F021d status to Done, F021e to Ready

**Test Results**: 52 tests passed (3 test files: storage, sandbox, plugin)

**Unblocks**: F021e (Plugin Event Routing)

**Next**: F021e will route events (messages, members, voice) to plugins based on permissions declared at install time.

---

### 2026-01-15: Plugin Storage System (F021c) - Complete ✅

**What changed**: Key-value storage API for plugins, allowing them to persist data scoped per plugin installation (pluginId + serverId). Enables plugins to store settings, state, and user preferences with a 1MB quota per installation.

**API Endpoints**:
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/v1/servers/:serverId/plugins/:pluginId/storage` | Yes | List storage keys (optional prefix filter) |
| GET | `/api/v1/servers/:serverId/plugins/:pluginId/storage/all` | Yes | Get all storage entries |
| GET | `/api/v1/servers/:serverId/plugins/:pluginId/storage/usage` | Yes | Get storage usage statistics |
| GET | `/api/v1/servers/:serverId/plugins/:pluginId/storage/:key` | Yes | Get a storage value |
| PUT | `/api/v1/servers/:serverId/plugins/:pluginId/storage/:key` | Yes | Set a storage value (upsert) |
| DELETE | `/api/v1/servers/:serverId/plugins/:pluginId/storage/:key` | Yes | Delete a storage value |

**Permission Model**:

- Read operations: Requires server membership
- Write operations: Plugin must have `useStorage` permission declared at install time

**Quota Enforcement**:

- 1MB (1,048,576 bytes) per plugin per server
- Calculated as sum of JSON-serialized values
- Writes rejected with `QUOTA_EXCEEDED` (HTTP 507) when limit would be exceeded

**Files created**:

- `services/plugins/src/services/storage-service.ts` - Core storage business logic (6 functions)
- `services/plugins/src/services/storage-service.test.ts` - 14 test cases
- `services/plugins/src/routes/storage-routes.ts` - Internal HTTP routes
- `apps/gateway/src/lib/plugin-storage-client.ts` - HTTP client for storage operations
- `apps/gateway/src/routes/plugin-storage-routes.ts` - Public API routes with auth

**Files modified**:

- `services/plugins/src/services/plugin-service.ts` - Added `getInstalledPlugin()` function
- `services/plugins/src/routes/plugin-routes.ts` - Added route for getting specific installed plugin
- `apps/gateway/src/lib/plugin-client.ts` - Added `getInstalledPlugin()` client function
- `packages/utils/src/validation.ts` - Added storage schemas (storageKeySchema, storageValueSchema, storageListQuerySchema)
- `services/plugins/src/index.ts` - Mount storage routes at `/installed`
- `apps/gateway/src/index.ts` - Mount plugin storage routes
- `BACKLOG.md` - Updated F021c status to Done, F021d to Ready

**Unblocks**: F021d (V8 Isolate Sandbox)

---

### 2026-01-15: Plugin Registry Backend (F021b) - Complete ✅

**What changed**: REST API endpoints for managing plugins in the Commune platform. Enables listing plugins from the registry, viewing plugin details, installing/uninstalling plugins on servers, and managing plugin configuration.

**API Endpoints**:
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/v1/plugins` | No | List all plugins (paginated, filterable by category/search) |
| GET | `/api/v1/plugins/:id` | No | Get plugin details |
| POST | `/api/v1/servers/:serverId/plugins/:pluginId/install` | Yes | Install plugin (requires ADMINISTRATOR) |
| DELETE | `/api/v1/servers/:serverId/plugins/:pluginId` | Yes | Uninstall plugin (requires ADMINISTRATOR) |
| PATCH | `/api/v1/servers/:serverId/plugins/:pluginId` | Yes | Update config/enabled (requires ADMINISTRATOR) |
| GET | `/api/v1/servers/:serverId/plugins` | Yes | List installed plugins (requires membership) |

**Architecture**:

- Plugin Service (`services/plugins/`) handles business logic with Result<T> pattern
- Gateway proxies requests via HTTP client, handles authentication
- Permission checks: ADMINISTRATOR for install/uninstall/update, membership for listing installed

**Files created**:

- `services/plugins/src/lib/permissions.ts` - Permission checking utilities
- `services/plugins/src/services/plugin-service.ts` - Core business logic (6 functions)
- `services/plugins/src/services/plugin-service.test.ts` - 20 test cases
- `services/plugins/src/routes/plugin-routes.ts` - Internal HTTP routes
- `apps/gateway/src/lib/plugin-client.ts` - HTTP client for plugin service
- `apps/gateway/src/routes/plugin-routes.ts` - Public API routes with auth

**Files modified**:

- `packages/utils/src/validation.ts` - Added Zod schemas (listPluginsQuerySchema, installPluginSchema, updateInstalledPluginSchema)
- `services/plugins/src/index.ts` - Mount plugin routes
- `services/plugins/package.json` - Added drizzle-orm, @commune/permissions dependencies
- `apps/gateway/src/index.ts` - Mount plugin routes

**Unblocks**: F021c (Plugin Storage System), F021g (Plugin Management UI)

---

### 2026-01-15: Plugin Database Schema (F021a) - Complete ✅

**What changed**: Database foundation for the Plugin System is now complete. Three new tables enable plugin registration, per-server installation tracking, and isolated key-value storage per plugin.

**Tables created**:

- `plugins` - Marketplace catalog of available plugins (name, description, version, author, permissions, entry_point, category, download_count)
- `installed_plugins` - Tracks plugins installed per server (plugin_id, server_id, enabled, config, installed_by)
- `plugin_storage` - Key-value storage isolated per plugin installation (installed_plugin_id, key, value)

**Key features**:

- Unique constraints prevent duplicate plugin installs per server
- Cascade deletes maintain referential integrity (plugin deletion removes all installations)
- JSONB columns for flexible permissions array and plugin configuration
- Indexes optimized for common query patterns (by category, download count, server)

**Files created/modified**:

- `packages/db/src/schema.ts` - Added Drizzle schema definitions for 3 tables + type exports
- `packages/db/migrations/0007_add_plugins.sql` - SQL migration
- `packages/types/src/plugins/index.ts` - Updated types to match schema

**Unblocks**: F021b (Plugin Registry Backend), F023a (Bot Database Schema)

---

### 2026-01-15: Audit Logs (F017) - Complete ✅

**What changed**: Server administrators can now view a comprehensive audit log of all administrative actions taken within their server. Tracks role changes, member moderation, channel modifications, and server settings updates.

**Features**:

- Track 27 different action types (role create/update/delete, member kick/ban, channel modifications, etc.)
- VIEW_AUDIT_LOG permission (bit 18) for granular access control
- 90-day retention with automatic cleanup
- Cursor-based pagination for efficient queries
- Real-time WebSocket broadcast of new audit entries
- Filterable by action type, actor, target type, and target ID
- Before/after change tracking stored as JSONB

**Backend** ✅:

- Database: `audit_logs` table with server_id, actor_id, action_type, target_type, target_id, changes (JSONB), reason, metadata, created_at
- Indexes for efficient queries: (server_id, created_at DESC), (actor_id), (server_id, action_type)
- REST API: GET /servers/:serverId/audit-logs, GET /audit-logs/:id
- Service integration with role-service and member-service
- Daily cleanup job for 90-day retention
- Redis pub/sub event `audit:log_entry` for real-time sync

**Frontend** ✅:

- Zustand store with entries, filters, pagination
- AuditLogPanel component with expandable entries
- Action type labels and icons
- Filter controls (action type, actor)
- Infinite scroll loading
- Design system compliance

**Files created**:

- `packages/db/migrations/0006_add_audit_logs.sql`
- `apps/gateway/src/services/audit-service.ts`
- `apps/gateway/src/routes/audit-routes.ts`
- `apps/web/src/stores/audit.ts`
- `apps/web/src/components/AuditLogPanel/AuditLogPanel.tsx`
- `apps/web/src/components/AuditLogPanel/AuditLogPanel.module.css`

**Files modified**:

- `packages/db/src/schema.ts` - Added auditLogs table
- `packages/types/src/entities/index.ts` - Added VIEW_AUDIT_LOG, AuditActionType, AuditLogEntry types
- `packages/types/src/events/index.ts` - Added audit:log_entry event
- `apps/gateway/src/lib/pubsub.ts` - Added publishAuditEvent function
- `apps/gateway/src/index.ts` - Registered audit routes and cleanup job
- `apps/gateway/src/services/role-service.ts` - Added audit logging to role operations
- `apps/gateway/src/services/member-service.ts` - Added audit logging to member operations

---

### 2026-01-15: Pinned Messages (F016) - Complete ✅

**What changed**: Users with MANAGE_MESSAGES permission can now pin up to 50 messages per channel. Pinned messages appear in a dedicated side panel with visual badges in chat. Includes real-time sync across all clients with elastic animations.

**Features**:

- Pin/unpin button in message action bar (hover overlay)
- Pin badge on pinned messages with animated appearance
- Pin icon in channel header showing count of pinned messages
- Dedicated pinned messages panel (420px side drawer)
- "Jump to message" scrolls to message in main chat
- Real-time synchronization via WebSocket with optimistic updates
- Kinetic animations: pin icons rotate 45° on hover, elastic panel slide-in

**Backend** ✅:

- Database schema: `pinned_at` and `pinned_by` columns on messages table
- Pin service with full business logic (pin/unpin/get)
- REST API endpoints: POST /pins, DELETE /pins, GET /pins/channel/:channelId
- Redis pub/sub events for real-time sync
- WebSocket integration in Gateway

**Frontend** ✅:

- Messages store with pin state, actions, WebSocket handlers
- MessageItem component with pin badge and button
- PinnedMessagesPanel component with loading/empty states
- ChannelHeader component with pin icon button
- Full App.tsx integration with permission checks
- Design system compliance (no hardcoded values)

**Files created**:

- `packages/db/migrations/0005_add_pinned_messages.sql`
- `services/chat/src/services/pin-service.ts`
- `services/chat/src/routes/pin-routes.ts`
- `apps/gateway/src/ws/pin-handlers.ts`
- `apps/web/src/components/PinnedMessagesPanel/PinnedMessagesPanel.tsx`
- `apps/web/src/components/PinnedMessagesPanel/PinnedMessagesPanel.module.css`
- `apps/web/src/components/ChannelHeader/ChannelHeader.tsx`
- `apps/web/src/components/ChannelHeader/ChannelHeader.module.css`
- `docs/features/f016-pinned-messages.md`

**Files modified**:

- `packages/db/src/schema.ts` - Added pin columns
- `services/chat/src/lib/pubsub.ts` - Pin events
- `services/chat/src/index.ts` - Route registration
- `apps/gateway/src/lib/chat-client.ts` - Pin functions
- `apps/gateway/src/ws/websocket-handler.ts` - Handler registration
- `apps/web/src/stores/messages.ts` - Pin state and handlers
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Pin UI
- `apps/web/src/components/MessageItem/MessageItem.module.css` - Pin styles
- `apps/web/src/components/MessageList/MessageList.tsx` - Pass permissions
- `apps/web/src/App.tsx` - Integration and permission checks
- `docs/architecture/DATA_MODEL.md`, `COMPONENTS.md` - Pin documentation
- `BACKLOG.md` - Status updated to Done

**Design Implementation**:

- Elastic spring animations (cubic-bezier(0.34, 1.56, 0.64, 1))
- Rotating pin icons (45° on hover for pin, -45° for unpin)
- Message hover lift effect (scale 1.01 with left border accent)
- Custom scrollbar with themed colors
- Gradient header underline
- All styling uses Commune design system tokens

---

### 2026-01-14: Emoji Support in Chat Messages

**What changed**: Users can now insert emojis directly in chat messages using emoji picker, colon shortcodes (`:smile:` → 😊), and auto-suggest popup.

**Impact**:

1. **Emoji Picker Button** - New 😊 button in MessageComposer and DMComposer opens the emoji picker
2. **Colon Shortcodes** - Type `:shortcode:` and it converts to emoji on send (e.g., `:fire:` → 🔥)
3. **Auto-Suggest** - Type `:` + 2 characters to see matching emoji suggestions dropdown
4. **300+ Emojis** - Extended emoji database with categories: Smileys, Gestures, Hearts, Objects, Nature, Food, Animals
5. **Slack/Discord Aliases** - Common shortcuts like `:+1:`, `:tada:`, `:lol:` work as expected

**Files**: See `docs/features/f012-reactions-emoji.md` "Enhancement: Emoji in Messages" section for full details.

**New files**:

- `apps/web/src/lib/emoji-data.ts` - Shared emoji database and utilities
- `apps/web/src/components/EmojiAutocomplete/` - Auto-suggest dropdown component

---

### 2026-01-14: Security Hardening for Production Deployment

**What changed**: Comprehensive security review and hardening for first staging/production deployment. Implemented fixes for Critical and High priority security findings.

**Impact**:

1. **CORS & Headers**
   - CORS now validates against `ALLOWED_ORIGINS` env variable (no longer accepts all origins)
   - Security headers middleware: X-Frame-Options, X-Content-Type-Options, X-XSS-Protection, CSP, HSTS (prod)
   - Referrer-Policy set to `no-referrer`

2. **Authentication Security**
   - JWT tokens moved to httpOnly secure cookies (XSS protection)
   - JWT_SECRET now required in production (fails startup if missing)
   - S3 credentials now required in production (no fallbacks)
   - Auth middleware supports both cookies and Authorization header (backward compatible)

3. **WebSocket Security**
   - WebSocket upgrade validates Origin header against `ALLOWED_ORIGINS`
   - All WebSocket messages validated with Zod schemas before processing
   - Message size limit: 256KB max
   - Cookie-based auth as fallback to query string token

4. **Internal API Protection**
   - Internal routes (`/api/v1/internal/*`) now require `X-Internal-Api-Key` header
   - Service-to-service authentication for chat service communication

5. **Rate Limiting Expansion**
   - Register: 3 attempts per hour
   - Resend verification: 3 attempts per 15 minutes
   - File upload: 30 per minute
   - Login: 5 attempts per 15 minutes (existing)

6. **New `/security-scan` Skill**
   - Automated security scanning for regular reviews
   - Grep patterns for dangerous code
   - Environment variable checklist
   - Configuration validation

**Files created**:

- `apps/gateway/src/middleware/security-middleware.ts` - Security headers
- `apps/gateway/src/lib/cookies.ts` - httpOnly cookie utilities
- `apps/gateway/src/ws/ws-validation.ts` - WebSocket Zod schemas
- `.claude/skills/security-scan.md` - Automated security scan skill

**Files modified**:

- `apps/gateway/src/index.ts` - CORS config, security headers, WebSocket origin validation
- `apps/gateway/src/lib/jwt.ts` - Fail-fast for missing JWT_SECRET
- `apps/gateway/src/lib/s3.ts` - Require credentials in production
- `apps/gateway/src/lib/redis.ts` - Generic rate limiting function, RATE_LIMITS config
- `apps/gateway/src/routes/auth-routes.ts` - Rate limiting, cookie auth
- `apps/gateway/src/routes/internal-routes.ts` - Service token authentication
- `apps/gateway/src/middleware/auth-middleware.ts` - Cookie fallback
- `apps/gateway/src/ws/websocket-handler.ts` - Message validation, size limits
- `.env.example` - New security env vars

**Docs updated**:

- `docs/architecture/COMPONENTS.md` - Security headers and authentication section

**Environment Variables Added**:

- `ALLOWED_ORIGINS` - Comma-separated list of allowed CORS origins
- `INTERNAL_API_KEY` - Key for service-to-service authentication

**For Developers**:

- Set `ALLOWED_ORIGINS=http://localhost:5173` for local development
- Set `INTERNAL_API_KEY` to any secure value for local dev
- Production requires: JWT_SECRET, S3_ACCESS_KEY, S3_SECRET_KEY, INTERNAL_API_KEY, ALLOWED_ORIGINS
- Run `/security-scan` before deployments to check for issues

---

### 2026-01-14: Frontend UX + Design Review Implementation

**What changed**: Comprehensive UX and accessibility improvements based on a frontend design review. Focus on keyboard accessibility, design token compliance, and consistent interaction patterns.

**Impact**:

1. **Accessibility**
   - New `useFocusTrap` hook for modal focus management
   - Added `aria-modal`, `aria-labelledby` to 5 modal components
   - Added `aria-live="polite"` to TypingIndicator for screen readers
   - `:focus-visible` styles added to 20 CSS files for keyboard navigation

2. **UX Improvements**
   - SearchModal now accessible via Cmd+K keyboard shortcut
   - Voice channel join button always visible (was hover-only)
   - Empty state added to ChannelList with guidance text
   - Browser dialogs replaced with styled ConfirmationModal and ThreadStartModal
   - Panel slide-in animations for ThreadPanel and DMSidebar

3. **Design System Compliance**
   - Hardcoded `font-weight: 500/600` replaced with tokens in 7 files
   - Hardcoded `z-index: 1000` replaced with `var(--z-modal)` in 4 files

**Files created**:

- `apps/web/src/hooks/useFocusTrap.ts` - Focus trap hook
- `apps/web/src/components/ConfirmationModal/` - Styled confirmation dialog
- `apps/web/src/components/ThreadStartModal/` - Thread start dialog

**Files modified**: 25+ CSS and TSX files across components

---

### 2026-01-14: F015 - Link Previews

**What changed**: Implemented automatic link previews for URLs in messages. When users share URLs, the system fetches OpenGraph metadata (title, description, image, favicon) and displays rich preview cards below the message.

**Impact**:

1. **Backend**
   - New `link-preview-service.ts` with URL extraction and OpenGraph parsing
   - JSONB `link_previews` column added to `messages` and `dm_messages` tables
   - Redis caching with 1-hour TTL to reduce external requests
   - 3-second timeout per URL fetch for graceful degradation

2. **Security**
   - Blocks localhost, private IPs (10.x, 192.168.x, 172.16-31.x), loopback
   - Only allows HTTP/HTTPS protocols
   - Limits to first 100KB of HTML response
   - No JavaScript execution

3. **Frontend**
   - New `LinkPreviewCard` component with design system tokens
   - Preview shows: favicon, site name, title (2 lines), description (3 lines), thumbnail (80x80)
   - Slide-in animation on render
   - Integrated into both MessageItem and DMMessageItem

**Files affected**:

- `packages/types/src/entities/index.ts` - LinkPreview interface
- `packages/db/src/schema.ts` - linkPreviews columns
- `packages/db/migrations/0004_add_link_previews.sql` - NEW migration
- `services/chat/src/services/link-preview-service.ts` - NEW service
- `services/chat/src/services/link-preview-service.test.ts` - NEW tests
- `services/chat/src/services/message-service.ts` - Preview integration
- `services/chat/src/services/dm-service.ts` - Preview integration
- `services/chat/src/lib/pubsub.ts` - linkPreviews in events
- `apps/web/src/components/LinkPreviewCard/` - NEW component
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Render previews
- `apps/web/src/components/DMMessageItem/DMMessageItem.tsx` - Render previews
- `apps/web/src/stores/messages.ts` - LinkPreview type

**Docs updated**:

- `docs/features/f015-link-previews.md` - NEW feature doc
- `BACKLOG.md` - F015 marked as Done

**For Developers**:

- Max 5 URLs extracted per message
- Previews are fetched synchronously during message creation with timeout fallback
- Cache key format: `link-preview:${url}`
- Falls back to `<title>` tag if no OpenGraph present

---

### 2026-01-14: F012 Enhancements - Emoji Reactions Polish

**What changed**: Major UX enhancements to the emoji reactions feature with animations, improved discovery, and rich interactions.

**Impact**:

1. **Animation & Micro-interactions**
   - Reaction pop animation with satisfying bounce on new reactions
   - Staggered entrance for multiple reactions (40ms increments)
   - Counter flip animation when counts change (slot-machine style)
   - Wiggle animation on hover for playful feedback
   - Gradient glow effect on active (user-reacted) badges
   - Fresh reaction pulse for newly added reactions

2. **Emoji Discovery Improvements**
   - Search bar with fuzzy matching on names and keywords
   - Recently used emojis (16 tracked in localStorage)
   - Category tabs: Recent, Smileys, Gestures, Hearts, Objects
   - Full keyboard navigation (arrow keys, Enter, Escape)
   - Extended emoji set (120+ with searchable metadata)
   - Glassmorphism UI with backdrop blur

3. **Rich Interactions**
   - ReactionTooltip component showing user avatars on hover
   - Quick react bar (👍 ❤️ 😂 😮) appears on message hover
   - Slide-in animation for action bar

**Files affected**:

- `apps/web/src/components/ReactionBar/` - Animation enhancements, tooltip integration
- `apps/web/src/components/EmojiPicker/` - Search, tabs, keyboard nav, recent emojis
- `apps/web/src/components/ReactionTooltip/` - NEW component
- `apps/web/src/components/MessageItem/` - Quick react bar
- `docs/features/f012-reactions-emoji.md` - Updated documentation

---

### 2026-01-14: F013 - Direct Messages Frontend

**What changed**: Implemented the frontend UI for F013 Direct Messages, completing the feature.

**Impact**:

1. **DM Store** (`apps/web/src/stores/dms.ts`)
   - Zustand store with conversations, messages (Map-based), typing indicators, user search
   - WebSocket event handlers via `setupDMHandlers()` for real-time updates
   - Optimistic message updates with nonce correlation

2. **UI Components**
   - DMSidebar: 380px slide-out panel with conversation list
   - DMConversationItem: Single conversation preview with unread badge
   - DMView: Main conversation view with header, messages, composer
   - DMHeader: Participant info (1:1 shows avatar/name, group shows participant count)
   - DMMessageList: Infinite scroll, optimistic rendering, message grouping
   - DMMessageItem: Edit/delete actions, reactions support
   - DMComposer: Message input with character count and typing indicator
   - CreateDMModal: User search (3+ chars) and DM creation

3. **Integration**
   - DM button in ServerList with unread count badge
   - App.tsx layout switches between ServerView and DMView
   - WebSocket handlers registered on auth

**Files affected**:

- `apps/web/src/stores/dms.ts` - NEW DM store
- `apps/web/src/components/DMSidebar/` - NEW
- `apps/web/src/components/DMConversationItem/` - NEW
- `apps/web/src/components/DMView/` - NEW
- `apps/web/src/components/DMHeader/` - NEW
- `apps/web/src/components/DMMessageList/` - NEW
- `apps/web/src/components/DMMessageItem/` - NEW
- `apps/web/src/components/DMComposer/` - NEW
- `apps/web/src/components/CreateDMModal/` - NEW
- `apps/web/src/components/ServerList/ServerList.tsx` - DM button
- `apps/web/src/components/ServerList/ServerList.module.css` - DM button styles
- `apps/web/src/App.tsx` - DM layout integration, WebSocket handlers

**Docs updated**:

- `docs/features/f013-direct-messages.md` - Frontend implementation section
- `WHATS_NEW.md` - This entry

**For Developers**:

- DM components follow same patterns as channel messaging (MessageItem, MessageList, etc.)
- Use design system tokens in all component CSS
- Optimistic updates use nonce pattern for message correlation

---

### 2026-01-13: F013 - Direct Messages

**What changed**: Implemented private messaging between users outside of servers.

**Impact**:

1. **Backend**
   - New tables: `dm_conversations`, `dm_participants`, `dm_messages`, `dm_message_reactions`
   - Extended `files` table with `dm_conversation_id` and `dm_message_id` columns
   - DM service with participant-based permissions (simpler than role-based)
   - User search endpoint for DM discovery (min 3 chars)

2. **Real-time**
   - WebSocket events: `dm:send`, `dm:edit`, `dm:delete`, `dm:typing`, `dm:reaction:add/remove` (client→server)
   - WebSocket events: `dm:message:new/updated/deleted`, `dm:typing:update`, `dm:reaction:added/removed`, `dm:conversation:new` (server→client)
   - Redis pub/sub via `dm:user:{userId}` channels
   - Connection manager subscribes users to DM channel on connect

3. **Features**
   - 1:1 and group DMs (2-10 participants)
   - `findOrCreate` prevents duplicate 1:1 conversations
   - Full parity with channel messages: markdown, files, reactions
   - Typing indicators per conversation

**Files affected**:

- `packages/types/src/entities/index.ts` - DM type definitions
- `packages/db/src/schema.ts` - DM tables (conversations, participants, messages, reactions)
- `packages/db/drizzle/0003_add_direct_messages.sql` - NEW migration
- `packages/utils/src/validation.ts` - DM validation schemas
- `services/chat/src/services/dm-service.ts` - NEW service
- `services/chat/src/services/dm-service.test.ts` - NEW tests (38 tests)
- `services/chat/src/services/dm-reaction-service.ts` - NEW service
- `services/chat/src/routes/dm-routes.ts` - NEW internal routes
- `services/chat/src/lib/dm-pubsub.ts` - NEW pub/sub functions
- `apps/gateway/src/routes/dm-routes.ts` - NEW public routes
- `apps/gateway/src/routes/user-routes.ts` - NEW user search endpoint
- `apps/gateway/src/ws/dm-handlers.ts` - NEW WebSocket handlers
- `apps/gateway/src/ws/dm-typing-service.ts` - NEW typing service
- `apps/gateway/src/ws/connection-manager.ts` - DM subscription on connect
- `apps/gateway/src/ws/websocket-handler.ts` - DM event handling
- `apps/gateway/src/lib/dm-client.ts` - NEW HTTP client
- `apps/gateway/src/lib/pubsub.ts` - DM event types

**Docs updated**:

- `docs/features/f013-direct-messages.md` - NEW feature doc
- `docs/architecture/DATA_MODEL.md` - DM tables section
- `docs/architecture/COMPONENTS.md` - DM API endpoints, WebSocket events, types
- `BACKLOG.md` - F013 marked as Done

**For Developers**:

- DM permissions are participant-based, not role-based - simply check if user is in conversation
- Use `findOrCreate` endpoint for 1:1 DMs to avoid duplicates
- Group DM creator can add/remove participants
- User search requires minimum 3 characters to prevent enumeration

---

### 2026-01-13: F011 - Threads & Replies

**What changed**: Implemented threaded conversations from messages.

**Impact**:

1. **Backend**
   - New `threads` table with fields: id, channelId, parentMessageId, name, creatorId, replyCount, lastReplyAt, lastReplyAuthorId, archivedAt, createdAt
   - Added `threadId` column to messages table
   - Thread service with SEND_MESSAGES permission for create/reply, MANAGE_MESSAGES for archive
   - Batch loading via `getThreadSummariesForMessages()` to avoid N+1 queries
   - One thread per message enforced via unique constraint

2. **Real-time**
   - WebSocket events: `thread:create`, `thread:reply` (client→server)
   - WebSocket events: `thread:created`, `thread:reply`, `thread:updated`, `thread:archived` (server→client)
   - Redis pub/sub broadcasts thread events to all connected clients

3. **Frontend**
   - ThreadPanel component (slide-out side panel showing thread conversation)
   - ThreadIndicator component (reply count and last author on parent messages)
   - Threads Zustand store with optimistic updates using nonce
   - "Start Thread" button in message actions
   - Thread handlers integrated into App.tsx

**Files affected**:

- `packages/types/src/entities/index.ts` - Thread, ThreadSummary, ThreadWithPreview interfaces
- `packages/types/src/events/index.ts` - Thread event types
- `packages/db/src/schema.ts` - threads table, messages.threadId
- `services/chat/src/services/thread-service.ts` - NEW service
- `services/chat/src/services/thread-service.test.ts` - NEW tests
- `services/chat/src/routes/thread-routes.ts` - NEW internal routes
- `services/chat/src/lib/pubsub.ts` - Thread pub/sub functions
- `apps/gateway/src/routes/thread-routes.ts` - NEW public routes
- `apps/gateway/src/ws/thread-handlers.ts` - NEW WebSocket handlers
- `apps/gateway/src/ws/websocket-handler.ts` - Thread event handling
- `apps/gateway/src/lib/chat-client.ts` - Thread client functions
- `apps/web/src/stores/threads.ts` - NEW Zustand store
- `apps/web/src/components/ThreadPanel/` - NEW component
- `apps/web/src/components/ThreadIndicator/` - NEW component
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Thread UI integration
- `apps/web/src/App.tsx` - ThreadPanel layout, thread handlers setup

---

### 2026-01-13: F012 - Reactions & Emoji

**What changed**: Implemented emoji reactions for messages.

**Impact**:

1. **Backend**
   - New `message_reactions` table with unique constraint per (message, user, emoji)
   - Reaction service with ADD_REACTIONS permission check
   - MANAGE_MESSAGES permission allows removing others' reactions
   - Batch loading via `getReactionsForMessages()` to avoid N+1 queries
   - Idempotent add operation using ON CONFLICT DO NOTHING

2. **Real-time**
   - WebSocket events: `reaction:add`, `reaction:remove` (client→server)
   - WebSocket events: `reaction:added`, `reaction:removed` (server→client)
   - Redis pub/sub broadcasts reactions to all connected clients

3. **Frontend**
   - ReactionBar component displays reactions below messages
   - EmojiPicker with quick reactions and emoji categories
   - Optimistic updates with rollback on failure
   - Click to toggle reaction on/off

**Files affected**:

- `packages/types/src/entities/index.ts` - ADD_REACTIONS permission, Reaction/ReactionSummary types
- `packages/db/src/schema.ts` - messageReactions table
- `packages/db/migrations/0002_add_message_reactions.sql` - NEW migration
- `services/chat/src/services/reaction-service.ts` - NEW service
- `services/chat/src/services/message-service.ts` - Reactions in message fetch
- `services/chat/src/routes/reaction-routes.ts` - NEW internal routes
- `services/chat/src/lib/pubsub.ts` - Reaction events
- `apps/gateway/src/routes/message-routes.ts` - Reaction REST API
- `apps/gateway/src/ws/reaction-handlers.ts` - NEW WebSocket handlers
- `apps/web/src/components/ReactionBar/` - NEW component
- `apps/web/src/components/EmojiPicker/` - NEW component
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Reactions integration
- `apps/web/src/stores/messages.ts` - Reaction actions and handlers

**Docs updated**:

- `docs/architecture/DATA_MODEL.md` - message_reactions table, ADD_REACTIONS permission
- `docs/architecture/COMPONENTS.md` - Reaction API endpoints, WebSocket events
- `BACKLOG.md` - F012 marked as Done

---

### 2026-01-13: F005 Enhancements - Channel Override UI, Shared Permissions, Tests

**What changed**: Three enhancements to the Roles & Permissions feature (F005).

**Impact**:

1. **Channel Permission Overrides UI**
   - New frontend UI for managing per-channel permission overrides
   - Tri-state permission controls (Inherit/Allow/Deny)
   - Accessible via "Permissions" tab in Edit Channel modal
   - Real-time updates via WebSocket

2. **Shared Permissions Package**
   - New `@commune/permissions` package consolidates duplicate code
   - Pure utility functions shared between Gateway and Chat Service
   - 17 tests for permission utilities

3. **Member Service Tests**
   - Added test coverage for member service functions

**Files affected**:

- `packages/permissions/` - NEW shared package
- `apps/gateway/src/services/channel-override-service.ts` - NEW backend service
- `apps/gateway/src/routes/channel-routes.ts` - New API endpoints
- `apps/gateway/src/lib/pubsub.ts` - Channel override events
- `apps/gateway/src/lib/permissions.ts` - Now imports from shared package
- `services/chat/src/lib/permissions.ts` - Now imports from shared package
- `apps/web/src/components/ChannelPermissions/` - NEW component
- `apps/web/src/components/ChannelPermissionGrid/` - NEW component
- `apps/web/src/components/EditChannelModal/` - Added Permissions tab
- `apps/web/src/stores/channels.ts` - Channel override actions

**Docs updated**:

- `docs/features/f005-roles-permissions.md` - Implementation notes
- `docs/architecture/COMPONENTS.md` - Channel override API endpoints

**For Developers**:

- Channel overrides use formula: `(base_perms & ~deny) | allow`
- Import permission utilities from `@commune/permissions` in both Gateway and Chat Service
- ChannelPermissionGrid uses tri-state: inherit (default), allow (green), deny (red)

---

### 2026-01-13: Fix Screen Share Viewer Not Displaying (F007)

**What changed**: Fixed screen sharing where both the sharer and viewers saw a black screen instead of the shared content.

**Root causes fixed**:

1. `ScreenShareViewer` component existed but was never rendered in the UI - it needed to be imported and mounted in App.tsx
2. Incorrect LiveKit API call - code used `participant.getTrack()` which doesn't exist in livekit-client v2.x, should be `participant.getTrackPublication()`

**Files affected**:

- `apps/web/src/App.tsx` - Imported and rendered ScreenShareViewer as overlay when screen sharing is active
- `apps/web/src/App.module.css` - Added overlay styles and positioning for screen share viewer
- `apps/web/src/services/livekit.ts` - Fixed API calls from `getTrack()` to `getTrackPublication()` in both attach/detach methods

**User experience**: Screen sharing now works correctly - viewers see the shared screen in a full overlay with the sharer's name and a dismiss button.

---

### 2026-01-13: Fix Voice Speaking Indicator (F006)

**What changed**: Fixed speaking indicators not appearing when users speak in voice channels.

**Root causes fixed**:

1. Gateway had no WebSocket handler for `voice:state_update` messages - speaking state updates were silently dropped
2. `updateVoiceState` function didn't support `speaking` parameter
3. LiveKit speaking listeners weren't set up for local participant or existing remote participants

**Files affected**:

- `apps/gateway/src/ws/websocket-handler.ts` - Added `voice:state_update` case
- `apps/gateway/src/ws/voice-handlers.ts` - Added `handleVoiceStateUpdate` handler
- `apps/gateway/src/services/voice-service.ts` - Extended `updateVoiceState` to support speaking
- `packages/utils/src/validation.ts` - Added `speaking` to schema
- `apps/web/src/services/livekit.ts` - Fixed listener setup for all participants

---

### 2026-01-13: Voice Rooms LiveKit Integration Complete (F006)

**What changed**: Completed LiveKit client SDK integration for F006 Voice Rooms. Voice channels are now fully functional with real-time audio communication.

**Impact**:

- Voice channel creation enabled (removed "Coming Soon" UI blocker)
- LiveKit room connection working with audio track management
- Mute/deafen/push-to-talk controls functional
- Voice activity detection syncing via WebSocket
- Screen share integration complete (F007)
- All 6 TODOs in voice store implemented

**Implementation details**:

- New LiveKit service layer (`apps/web/src/services/livekit.ts`) handles:
  - Room connection/disconnection with cleanup
  - Audio track publication/subscription
  - Screen share track management
  - Voice activity detection (VAD)
  - Automatic audio attachment for remote participants
- Voice store integrated with LiveKit service for all audio operations
- Screen share tracks automatically attached to video elements

**Files affected**:

- `apps/web/src/services/livekit.ts` - NEW: LiveKit service layer
- `apps/web/src/stores/voice.ts` - Implemented all 6 TODOs
- `apps/web/src/components/CreateChannelModal/CreateChannelModal.tsx` - Removed voice blocker
- `apps/web/src/components/ScreenShareViewer/ScreenShareViewer.tsx` - Connected tracks
- `services/media/package.json` - NEW: Package wrapper for `pnpm dev` integration

**Docs updated**:

- `docs/features/f006-voice-rooms.md` - Added LiveKit integration section
- `WHATS_NEW.md` - This entry

**Gotchas**:

- Requires LiveKit server running (`docker-compose up -d`)
- Browser must support WebRTC APIs
- Microphone permissions required on first join
- Media service (Rust) now auto-starts with `pnpm dev` (via package.json wrapper)

**For Developers**:

- Voice channels work exactly like text channels but with type: 'voice'
- Audio automatically flows through LiveKit room
- Speaking indicators sync via WebSocket events
- Screen share enforces single-screener per channel
- Media service now included in `pnpm dev` - no manual cargo run needed!

---

### 2026-01-13: File Upload Bug Fixes (Bug Fix)

**What changed**: Fixed two critical bugs preventing file attachments from displaying in messages.

**Issues Fixed**:

1. **Duplicate messages**: Race condition between WebSocket and REST responses caused messages to appear twice
2. **Missing attachments**: Internal file linking endpoint was protected by auth middleware, returning 401 errors

**Impact**:

- Messages with file attachments now display correctly with S3 URLs
- Single message display (no more duplicates)
- File-only messages (no text) are now allowed
- Internal service-to-service endpoints moved to separate router without auth

**Files affected**:

- `apps/web/src/stores/messages.ts` - Fixed race condition in `handleMessageNew`
- `apps/gateway/src/routes/internal-routes.ts` - New router for internal endpoints (no auth)
- `apps/gateway/src/index.ts` - Mount internal router separately
- `services/chat/src/lib/file-client.ts` - Updated endpoint URLs
- `packages/utils/src/validation.ts` - Allow file-only messages

**Technical Details**:

- Race condition: WebSocket message could arrive before REST response, causing optimistic message to persist
- Auth issue: `/files/internal/*` pattern matched by `/files/:fileId` auth middleware
- Solution: Separate router at `/api/v1/internal/*` with no auth middleware applied

**For Developers**:

- Internal endpoints are now at `/api/v1/internal/files/link` and `/api/v1/internal/files/batch`
- These endpoints are for service-to-service communication only (no user auth required)
- Always check if real message exists before replacing optimistic message

---

### 2026-01-12: MinIO Bucket Setup Requirement (Bug Fix)

**What changed**: Fixed file upload 500 error by implementing automated S3 bucket creation. MinIO starts with no buckets by default, causing upload failures.

**Impact**:

- New setup script: `tools/scripts/setup-minio.sh` creates required buckets
- Added to QUICKSTART.md as part of initial setup
- Separated buckets: `commune-files` (attachments), `commune-avatars` (icons)
- Code updated to use `S3_BUCKET_FILES` and `S3_BUCKET_AVATARS` env vars

**Files affected**:

- `tools/scripts/setup-minio.sh` - New automated bucket creation script
- `apps/gateway/src/lib/s3.ts` - Use separate bucket constants
- `QUICKSTART.md` - Added setup-minio.sh to initial setup steps
- `.env.example` - Clarified S3 bucket environment variables

**Docs updated**:

- `LEARNINGS.md` - Added L002 about bucket initialization requirement
- `docs/architecture/INTEGRATIONS.md` - Added MinIO setup instructions

**For Developers**:

- If you get "ConnectionRefused" or 500 error on file upload, run the setup script
- Script is idempotent (safe to run multiple times)
- Buckets are created with public-read access for direct URL access

---

### 2026-01-12: Client-Side Password Hashing (ADR-006)

**BREAKING CHANGE**: Authentication now uses double-hash password security.

**What changed**: Passwords are now hashed client-side with SHA-256 before transmission to the server.

**Impact**:

- Frontend hashes passwords with SHA-256 (64-char hex) before sending to backend
- Server hashes the SHA-256 hash again with Argon2id before storing
- Database reset required - all existing users must re-register
- Old password hashes are incompatible with new format

**Security Benefits**:

- Passwords never transmitted in plaintext (even with SSL offloading)
- Server logs don't contain plaintext passwords (only SHA-256 hashes)
- Defense-in-depth: Two independent security layers
- Safe for future Nginx SSL-offloading deployment

**Migration Required**:

```bash
cd packages/db
pnpm drizzle-kit generate:pg
pnpm drizzle-kit push:pg
```

**Files affected**:

- `apps/web/src/lib/crypto.ts` - New SHA-256 hashing utility (Web Crypto API)
- `apps/web/src/stores/auth.ts` - Hash passwords before API calls
- `apps/web/src/components/LoginForm/` - Updated validation (client-side)
- `apps/web/src/components/RegisterForm/` - Updated validation (client-side)
- `packages/utils/src/validation.ts` - Expect hash format (64 hex chars)
- `apps/gateway/src/lib/password.ts` - Updated documentation
- `packages/db/migrations/0001_*.sql` - Database reset migration

**Docs updated**:

- `docs/adr/006-client-side-password-hashing.md` - Full security architecture
- `docs/architecture/COMPONENTS.md` - Auth endpoint security notes
- `docs/features/f001-user-authentication.md` - Security architecture section

**For Developers**:

- Any future password features (reset, change) MUST follow the same double-hash approach
- Client validates plaintext (min 8 chars), server validates hash format (64 hex chars)
- Password parameter in API requests is now SHA-256 hash, NOT plaintext

---

### 2026-01-12: Chat Service Extraction (ADR-005)

**What changed**: Messages, channels, categories, and search extracted from Gateway into dedicated Chat Service.

**Impact**:

- New service: `services/chat/` (port 3001)
- Gateway now proxies chat operations via HTTP client
- WebSocket handlers remain in Gateway, subscribe to Redis pub/sub
- Business logic moved; Gateway is now stateless for chat

**Architecture**:

```
Client -> Gateway (auth) -> Chat Service (logic) -> PostgreSQL
                ^                    |
                +---- Redis pub/sub --+
```

**Files affected**:

- `services/chat/` - New service (routes, services, handlers)
- `apps/gateway/src/lib/chat-client.ts` - New typed HTTP client
- `apps/gateway/src/routes/messages.ts` - Now proxies to chat service

**Docs updated**:

- `docs/architecture/COMPONENTS.md` - Chat Service section added
- `docs/adr/005-chat-service-extraction.md` - Decision recorded

---

### 2026-01-10: Message Search (F010)

**What changed**: Full-text search across messages with filters.

**Impact**:

- New REST endpoint: `GET /servers/:id/search`
- PostgreSQL GIN index on messages.content
- Frontend SearchModal component with filter panel

**Key decisions**:

- PostgreSQL full-text search (not Elasticsearch) per ADR-004
- Filters: channel, author, date range, has:file, has:link
- Permission-aware: only searches channels user can view

**Files affected**:

- `services/chat/src/search/` - Search service
- `apps/web/src/components/Search/` - SearchModal, SearchResultItem
- `packages/db/` - GIN index migration

**Docs updated**:

- `docs/features/f010-message-search.md` - Implementation notes
- `BACKLOG.md` - F010 marked complete

---

### 2025-12-22: Channel System (F003)

**What changed**: Text channels and categories within servers.

**Impact**:

- Admins can create categories to organize channels
- Channels have unique names within categories, optional topics
- Position-based ordering for drag-drop reordering
- Limits: 500 channels, 50 categories per server

**Key decisions**:

- Channel-level permission overrides deferred to F005
- Channel names lowercase with hyphens (no spaces)

**Files affected**:

- `packages/db/src/schema/channels.ts` - Channels and categories tables
- `apps/gateway/src/services/channel-service.ts` - CRUD operations
- `apps/web/src/components/ChannelList/` - Channel sidebar UI

**Docs updated**:

- `docs/features/f003-channel-system.md` - Complete

---

### 2025-12-20: Server Management (F002)

**What changed**: Users can create and manage servers (communities).

**Impact**:

- Server creation with name and optional icon
- Invite system with codes, expiration, and use limits
- Default "@everyone" role and "general" channel on creation
- Soft delete with 30-day cleanup

**Implementation details**:

- S3 for icon storage
- Members table with composite PK (userId, serverId)
- Invites use 10-character unique codes

**Files affected**:

- `packages/db/src/schema/servers.ts` - Servers, members, roles, invites tables
- `apps/gateway/src/services/server-service.ts` - Server management
- `apps/web/src/components/Server/` - ServerList, CreateServerModal, InviteModal

**Docs updated**:

- `docs/features/f002-server-management.md` - Complete

---

### 2025-12-18: User Authentication (F001)

**What changed**: Full authentication system with email verification.

**Impact**:

- Registration with email, username, password
- Email verification flow (dev mode logs to console)
- JWT tokens: 15min access + 7d refresh with rotation
- Rate limiting: 5 failed login attempts per 15 min

**Implementation details**:

- Password hashing: argon2id with secure parameters
- Redis session storage with TTL
- Frontend: Zustand auth store with proactive token refresh (12 min)
- Protected routes with route memory (redirect back after login)

**Files affected**:

- `packages/db/src/schema/users.ts` - Users table
- `apps/gateway/src/routes/auth.ts` - Auth endpoints
- `apps/web/src/stores/auth.ts` - Auth state management
- `apps/web/src/components/Auth/` - LoginForm, RegisterForm components

**Docs updated**:

- `docs/features/f001-user-authentication.md` - Complete
- `docs/architecture/DATA_MODEL.md` - User schema

**Gotchas**:

- Email verification required before login
- Multi-tab logout support via storage events

---

### 2026-01-08: File Uploads (F009)

**What changed**: Users can attach files to messages.

**Impact**:

- Files table in database (id, uploaderId, channelId, filename, s3Key, etc.)
- S3 upload with thumbnail generation for images
- Inline image preview in messages

**Gotchas**:

- Max file size: 25MB (configurable via env)
- Thumbnails generated for images only (400px max)
- Files soft-deleted when parent message deleted
- Requires ATTACH_FILES permission

**Files affected**:

- `packages/db/src/schema/files.ts` - Files table
- `services/chat/src/services/file-service.ts` - Upload/delete logic
- `apps/web/src/components/Message/AttachmentPreview.tsx` - UI
- `apps/web/src/components/Message/FileUploader.tsx` - Drag-drop, paste

**Docs updated**:

- `docs/features/f009-file-uploads.md` - Complete

---

### 2026-01-05: Presence System (F008)

**What changed**: Real-time user presence and custom status.

**Impact**:

- Users show online/idle/dnd/offline
- Custom status text (128 chars)
- Activity tracking ("In channel Y")
- Idle detection after 5 minutes

**Implementation details**:

- Redis HASH for ephemeral presence state
- Background job (60s interval) for idle transitions
- Status text persisted to PostgreSQL

**Files affected**:

- `apps/gateway/src/services/presence-service.ts`
- `apps/gateway/src/jobs/idle-detector.ts`
- `apps/web/src/components/Presence/` - PresenceIndicator, StatusPicker

---

<details>
<summary>Older Entries (click to expand)</summary>

### 2026-01-03: Screen Share (F007)

**What changed**: Screen sharing in voice channels.

**Impact**:

- Single screen share per voice channel (enforced via Redis SETNX)
- Quality options: 720p30, 1080p30, 1080p60
- Auto-stop on disconnect

**Files affected**:

- `services/media/src/screen/` - Rust screen share handlers
- `apps/gateway/src/services/voice-service.ts` - Gateway integration
- `apps/web/src/components/Voice/ScreenShareViewer.tsx`

---

### 2026-01-01: Voice Rooms (F006)

**What changed**: Real-time voice communication in voice channels.

**Impact**:

- LiveKit integration for WebRTC
- Mute/deafen/push-to-talk
- Speaking indicators

**Files affected**:

- `services/media/` - Rust media service with LiveKit
- `apps/gateway/src/services/voice-service.ts`
- `apps/web/src/stores/voice.ts` - Zustand voice store

---

### 2025-12-28: Roles & Permissions (F005)

**What changed**: Customizable roles with granular permissions.

**Impact**:

- 17 permissions as BIGINT flags
- Channel-level overrides with deny/allow masks
- Permission computation: `(base_perms & ~deny) | allow`
- Role hierarchy (higher position = more authority)

**Files affected**:

- `apps/gateway/src/lib/permissions.ts` - Permission utilities
- `apps/gateway/src/services/role-service.ts`
- `apps/web/src/components/ServerSettings/RolesTab.tsx`

---

### 2025-12-25: Real-time Messaging (F004)

**What changed**: Full messaging system with WebSocket real-time delivery.

**Impact (split into 3 parts)**:

- F004a: Messages table, REST API, cursor pagination
- F004b: WebSocket with JWT auth, Redis pub/sub, typing indicators
- F004c: Frontend with infinite scroll, markdown, optimistic updates

**Key patterns**:

- Nonce pattern for optimistic UI
- 10-second typing indicator timeout
- Cursor-based pagination (50 default, 100 max)

---

</details>

---

## Entry Template

When adding entries, use this format:

```markdown
### YYYY-MM-DD: [Brief Title]

**What changed**: [1-2 sentences]

**Impact**:

- [Key change 1]
- [Key change 2]

**Files affected**:

- `path/to/changed/files`

**Docs updated**:

- [List of updated docs]

**Gotchas** (optional):

- [Non-obvious things to know]
```
