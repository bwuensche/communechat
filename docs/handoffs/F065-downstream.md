# Downstream Handoff: F065 — Agent–Category Bindings & Category-Scoped Artifacts

**Status**: ✅ Done (both consumers updated)
**Gateway PR / Commit**: d0567f8 `feat(F065): agent–category bindings and category-scoped artifacts`
**Written**: 2026-04-18
**Closed**: 2026-04-18 (openclaw-commune 8153945; commune-cli this commit)

## API Surface Change Summary

- **`agent_bindings.target_type` enum widened** — now `"channel" | "thread" | "dm" | "category"`. Shared type `BindingTargetType` in `packages/types/src/agent.ts` reflects this.
- **`POST /api/v1/servers/:serverId/agent-bindings`** — Zod body accepts `targetType: "category"` with a category UUID in `targetId`. Rejects cross-server categories (400 `INVALID_INPUT`). Duplicate detection unchanged.
- **`Artifact` type** (`packages/types/src/agent.ts`) — gains `categoryId: string | null`. Existing `channelId: string | null` unchanged. An artifact has **at most one** of `categoryId` / `channelId` non-null (DB CHECK `artifacts_scope_exclusive`).
- **`POST /api/v1/artifacts`** — schema accepts `categoryId?: string`. Returns 400 when both `channelId` and `categoryId` are supplied. Permission check dispatches to `checkCategoryUploadArtifacts` when `categoryId` is set.
- **`POST /api/v1/artifacts/upload`** (multipart) — accepts a `categoryId` form field (UUID). Mutually exclusive with `channelId`; permission check dispatches to `checkCategoryUploadArtifacts` when `categoryId` is set.
- **`GET /api/v1/artifacts`** — query gains `categoryId?: string`. Filter returns artifacts where `artifacts.category_id = ?`.
- **`GET /api/v1/artifacts/:id`** — response now includes `categoryId` on every artifact. View-permission dispatch uses `checkCategoryViewArtifacts` when the artifact is category-scoped.
- **New permission scope** — `PermissionScope` union in `@commune/permissions` now includes `"category"`. The four artifact permission bits (`VIEW_ARTIFACTS`, `UPLOAD_ARTIFACTS`, `EDIT_ARTIFACTS`, `MANAGE_ARTIFACTS`) now have `configurableScopes: ["server", "channel", "category"]`. Category-level overrides live in a new `category_permission_overrides (category_id, role_id, allow, deny)` table.

## openclaw-commune plugin (`openclaw-commune/`)

**Update required**: yes — ✅ **Done 2026-04-18**
**Files likely affected**:

- The module that posts `POST /agent-bindings` — widen the local target-type enum; pass through category bindings when the operator creates them.
- Any artifact-creation path — if the plugin creates artifacts, wire a `categoryId` option alongside the existing `channelId`.
- Any artifact listing / rendering — include `categoryId` in the deserialized shape so the UI / logs can surface the scope badge.

**Action checklist**:

- [x] ~~Bump `@commune/types` to the F065 release~~ — **N/A for this plugin**: it uses standalone local type stubs at `openclaw-commune/src/types/plugin-sdk.ts` (not `@commune/types`), so the F065 fields were mirrored there. Typecheck clean.
- [x] ~~If the plugin exposes a "bind agent" command~~ — **N/A**: the plugin has no operator-facing binding command and does not call Commune's native `/agent-bindings` API. ACP routing still reads `openclaw.json` `bindings[]` (documented in `WHATS_NEW.md` F060 entry; unchanged in this release). Category bindings are reachable via `commune-cli` or raw REST — see `openclaw-commune/docs/operator-f065-changes.md`.
- [x] Artifact `categoryId` wired through `createArtifact`, `uploadArtifactFile`, `listArtifacts` in `openclaw-commune/src/artifacts.ts`, and through both `commune_upload_artifact` + `commune_list_artifacts` tools. Mutual exclusion with `channelId` enforced client-side at every layer.
- [x] Artifact type shapes (`Artifact`, `ArtifactSummary`, `CreateArtifactOptions`, `UploadArtifactFileOptions`, `ListArtifactsOptions`, three `artifact:*` WS event types) gained `categoryId` in `openclaw-commune/src/types/plugin-sdk.ts`.
- [x] Tests: `tests/artifacts.test.ts` (+9 F065 cases), `tests/commune-upload-artifact.test.ts` (+4), new `tests/commune-list-artifacts.test.ts` (5). Full plugin suite: **404/404 green**, typecheck clean.
- [x] Smoke-test coverage via mocked helpers: POST body / FormData / list query string / returned summary all verified to carry `categoryId`. A live-gateway smoke run is documented in `openclaw-commune/docs/operator-f065-changes.md` for operators who want to validate their upgrade.

## commune-cli (`tools/commune-cli/`)

**Update required**: yes — ✅ **Done 2026-04-18**
**Files affected**:

- `tools/commune-cli/src/commands/binding.ts` — **new** subtree `agent bind {create,list,delete}` registered under the existing `agent` noun.
- `tools/commune-cli/src/commands/category.ts` — **new** noun `category {create,list,delete}` (CRUD mirrors gateway channel-category routes).
- `tools/commune-cli/src/commands/artifact.ts` — `--category-id` added to `create`, `upload`, `list`; new `assertScopeExclusive` helper enforces `--channel-id` XOR `--category-id` at the CLI layer before the network call.
- `tools/commune-cli/src/commands/agent.ts` — imports `registerBinding` so `commune-cli agent bind …` lives under the `agent` tree.
- `tools/commune-cli/src/commands/index.ts` — `categoryCmd` added to `NOUN_MODULES`.
- `tools/commune-cli/src/lib/exit-code-coverage.test.ts` — 6 new leaf registrations; leaf-count assertion 89 → 95.
- `tools/commune-cli/src/lib/next-actions-coverage.test.ts` — `agent bind delete` + `category delete` registered for I13.
- `docs/commune-cli-schema.json` — regenerated (95 commands).

**Action checklist**:

- [x] ~~Bump `@commune/types` to the F065 release.~~ — N/A in-monorepo; `BindingTargetType` (+ `"category"`) and `Artifact.categoryId` consumed directly from the shared package. Typecheck clean.
- [x] `commune-cli agent bind create --agent-id <id> --target category --target-id <categoryId>` works end-to-end (covered by 7 unit tests in `binding.test.ts`: happy-path wire body + 400/403/404/409/5xx/network mappings).
- [x] `commune-cli artifact create --category-id <categoryId> --title "..." --content "..."` succeeds and the JSON envelope includes `categoryId` (happy-path test added).
- [x] `commune-cli artifact list --category-id <categoryId>` returns filtered results — query-string test added.
- [x] `commune-cli artifact create` / `upload` / `list` refuse to pass both `--channel-id` and `--category-id` (exit 2 `E_USAGE`; `assertScopeExclusive` throws before the HTTP call; mirrors gateway's 400).
- [x] Re-ran `pnpm --filter @commune/cli schema:generate`; committed the `docs/commune-cli-schema.json` diff (+6 commands, `--category-id` on 3 artifact leaves).
- [x] Added `category {create,list,delete}` noun as a prerequisite for the smoke script (gateway routes `POST /servers/:serverId/categories`, `GET /servers/:serverId/channels` flattened, `DELETE /categories/:id`).

**Flag naming note.** The smoke script in this doc originally used
`agent bind --agent ... --target category --id ...`. Implementation
follows the existing CLI convention (`--agent-id`, `--target-id`) so
every ID-bearing flag is self-documenting in `--help` / `schema.json`.
Smoke script updated below.

## Verification

After both downstreams are updated:

1. **Gateway integration tests** (remain green):

   ```bash
   pnpm --filter @commune/gateway exec vitest run --config vitest.integration.config.ts \
     agent-category-binding artifact-category-scope
   ```

   Expect 7/7 pass (3 binding tests + 4 artifact tests).

2. **commune-cli smoke** (✅ commands land in this release):

   ```bash
   pnpm -s commune-cli dev bootstrap
   S=$(jq -r '.profiles.dev.bootstrapServerId' .commune-cli/profile.json)

   CAT=$(pnpm -s commune-cli category create --name Support \
     | jq -r '.data.category.id')
   pnpm -s commune-cli agent bind create \
     --agent-id $A --target category --target-id $CAT
   pnpm -s commune-cli artifact create \
     --type markdown --title Playbook --category-id $CAT \
     --content "# Plays"
   pnpm -s commune-cli artifact list --category-id $CAT   # expect: 1 row

   # mutual-exclusion guard — exits 2 before the HTTP call
   pnpm -s commune-cli artifact create \
     --type markdown --title x --content y \
     --channel-id ch_x --category-id $CAT
   ```

3. **openclaw-commune plugin** (✅ 8153945): integration-test coverage for the
   category-scoped artifact path is included; see the plugin's `WHATS_NEW.md`
   entry and `openclaw-commune/docs/operator-f065-changes.md`.

Both consumer sections are ✅ Done; this handoff is closed.

## Addendum 2026-04-18: WS fan-out tightened (informational, no downstream work)

Gateway now filters category-scoped artifact WS events through `broadcastToCategoryArtifactViewers`, which evaluates `VIEW_ARTIFACTS` at category scope before sending. Previously these events fell through to the server-wide broadcast and were visible to any connected server member.

**Impact on consumers:**

- **openclaw-commune**: none. Event shapes (`artifact:created/updated/deleted/lock_*`) unchanged; `artifact.categoryId` is still populated on every event. Members without category access simply stop receiving the events — which is the intended behavior and mirrors the REST 403 they would have gotten.
- **commune-cli**: none. CLI is bearer-only and does not subscribe to WS.

No consumer-side code or test changes are required. See `docs/concepts/observability.md` "Category Scope (F065)" for the structural detail.
