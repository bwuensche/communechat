# Downstream Handoff: F065 — Agent–Category Bindings & Category-Scoped Artifacts

**Status**: 📋 Pending
**Gateway PR / Commit**: F065 branch (TBD)
**Written**: 2026-04-18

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

**Update required**: yes
**Files likely affected**:

- `tools/commune-cli/src/commands/agents/` (or wherever bindings live) — add a `category` option to the binding subcommand.
- `tools/commune-cli/src/commands/artifacts/` — add a `--category <id>` flag to `artifact create` / `artifact upload`; add a `--category <id>` filter to `artifact list`.
- `schema --json` output — regenerate so the CLI's embedded schema reflects the new enum value + artifact field.

**Action checklist**:

- [ ] Bump `@commune/types` to the F065 release.
- [ ] `commune-cli agent bind --target category --id <categoryId>` works end-to-end.
- [ ] `commune-cli artifact create --scope category --id <categoryId> --title "..." --content "..."` succeeds and the JSON envelope includes `categoryId`.
- [ ] `commune-cli artifact list --category <categoryId>` returns filtered results.
- [ ] `commune-cli artifact create` refuses to pass both `--channel` and `--category` (exit code for bad usage; mirror gateway's 400).
- [ ] Re-run `schema --json` and commit any diff in the schema file so agent-context efficiency is preserved.

## Verification

After both downstreams are updated:

1. **Gateway integration tests** (remain green):

   ```bash
   pnpm --filter @commune/gateway exec vitest run --config vitest.integration.config.ts \
     agent-category-binding artifact-category-scope
   ```

   Expect 7/7 pass (3 binding tests + 4 artifact tests).

2. **commune-cli smoke**:

   ```bash
   pnpm commune-cli dev bootstrap
   pnpm commune-cli category create --server $S --name Support
   pnpm commune-cli agent bind --agent $A --target category --id $CAT
   pnpm commune-cli artifact create --scope category --id $CAT \
     --title Playbook --content "# Plays"
   pnpm commune-cli artifact list --category $CAT   # expect: 1 row
   ```

3. **openclaw-commune plugin**: add an integration test that wires a category binding + category artifact and confirms the plugin's artifact observer sees `categoryId` populated on the `artifact:created` WS event.

Close this handoff by ticking both consumer sections to ✅ Done once their PRs land and their acceptance commands succeed.
