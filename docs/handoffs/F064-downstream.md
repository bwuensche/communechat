# Downstream Handoff: F064 — Create Artifact via File Upload

**Status**: 📋 Pending (openclaw-commune) · ✅ Done (commune-cli — landed with F064)
**Gateway PR / Commit**: (set on merge)
**Written**: 2026-04-17

## API Surface Change Summary

- **New REST route**: `POST /api/v1/artifacts/upload` — `multipart/form-data`. Fields:
  - `file` (File, required) — the file to turn into an artifact
  - `serverId` (UUID, required)
  - `channelId` (UUID, optional)
  - `title` (string 1–255, optional — defaults to filename without extension)
  - `summary` (string 0–500, optional)
- Response envelope identical to existing `POST /api/v1/artifacts`: `{ok: true, value: Artifact}` with 201 status.
- Error codes:
  - `400 INVALID_INPUT` — missing file / missing or non-UUID serverId / missing channelId UUID / title > 255 / summary > 500
  - `400 UNSUPPORTED_TYPE` — file MIME + extension do not map to a supported `ArtifactType`
  - `403 FORBIDDEN` (or existing `NOT_MEMBER` / `PERMISSION_DENIED`) — missing UPLOAD_ARTIFACTS (server-level, or channel-level when `channelId` set)
  - `413 TOO_LARGE` — file > 5 MB, or encoded content > 5 MB (relevant for images with base64 expansion)
  - `429 RATE_LIMITED` — exceeded `fileUpload` bucket (30/min/user)
- **No existing routes changed.** `POST /api/v1/artifacts` (JSON) still works as-is for callers that can construct content strings.
- **Type inference (authoritative table — identical server and client)**:
  | MIME / extension | Resulting `ArtifactType` |
  | ------------------------------------------------------------------- | ------------------------ |
  | `text/markdown`, `.md`, `.markdown` | `markdown` |
  | `text/html`, `.html`, `.htm` | `html` |
  | `application/json`, `.json` | `json` |
  | `text/plain`, `.txt` | `text` |
  | `image/*` (png, jpeg, gif, webp, svg+xml), `.png/.jpg/.jpeg/.gif/.webp/.svg` | `image` |
- **Storage details**:
  - Text types → UTF-8 string in `artifacts.content`
  - Image types → `data:<mime>;base64,<payload>` data URL in `artifacts.content` (matches existing rendering path `ArtifactViewer` uses)
  - `artifacts.metadata` gets `{ upload: { filename, contentType, size } }` for future auditability
- **Shared types**: `packages/types/src/agent.ts` now exports `SUPPORTED_UPLOAD_MIME_TYPES` and `inferArtifactTypeFromMime(mime, filename)` — both safe for plugin consumption via `@commune/types`.

## openclaw-commune plugin (`openclaw-commune/`)

**Update required**: yes — current tool `commune_upload_artifact` takes `content: string` and cannot accept binary files.
**Files likely affected**:

- `openclaw-commune/src/tools/commune-artifacts.ts` (existing `commune_upload_artifact`)
- `openclaw-commune/src/artifacts.ts` (runtime helper that POSTs to `/api/v1/artifacts`)
- `openclaw-commune/openclaw.plugin.json` (tool schema changes)
- Tests in `openclaw-commune/src/**/*.test.ts` covering the new code path

**Action checklist**:

- [ ] Decide on the tool surface. Recommended: **extend the existing `commune_upload_artifact` tool** with an optional OpenClaw-native file input (`{ mimeType, base64EncodedContent, filename }`) that, when present, routes through the new multipart endpoint. Fall back to the current string-content path otherwise. This keeps the tool name stable for agents already using it.
  - Alternative: a brand-new `commune_upload_artifact_file` tool. Cleaner boundary, but doubles the surface an agent has to learn.
- [ ] In `openclaw-commune/src/artifacts.ts`, add a `uploadArtifactFile(runtime, { serverId, channelId?, title?, summary?, file: { mimeType, base64EncodedContent, filename } })` helper that:
  1. Decodes the base64 content into a `Uint8Array` / `Buffer`.
  2. Builds a `FormData` with a `Blob([bytes], { type: mimeType })`, `filename`.
  3. POSTs to `/api/v1/artifacts/upload` with `rawResponse`-equivalent semantics (no auto JSON-encode, no content-type override — let the browser/runtime set the multipart boundary).
  4. Maps errors the same way the existing tool does; surface `UNSUPPORTED_TYPE` and `TOO_LARGE` distinctly.
- [ ] Use `SUPPORTED_UPLOAD_MIME_TYPES` from `@commune/types` to precheck the requested MIME on the plugin side and fail fast with a friendly message before the multipart roundtrip.
- [ ] Update `openclaw.plugin.json` tool schema to describe the new optional input (or the new tool, per the decision above).
- [ ] Add tests mirroring the CLI: happy path per type (markdown / html / json / text / png), unsupported type → error, oversize → error.
- [ ] `scripts/validate-plugin-api-calls.ts` already checks that every plugin-side fetch path matches a gateway route — the new upload call should appear as `PASS POST /api/v1/artifacts/upload` once added.

## commune-cli (`tools/commune-cli/`)

**Update required**: no (shipped with F064).
**Files touched in this feature**:

- `tools/commune-cli/src/commands/artifact.ts` — new `artifact upload <path>` subcommand
- `tools/commune-cli/src/commands/artifact.test.ts` — handler unit tests for all declared exit codes
- `tools/commune-cli/src/lib/exit-code-coverage.test.ts` — registry updated; leaf-command count bumped 88 → 89

**Verification** (shipped):

```bash
pnpm commune-cli artifact upload ./README.md
pnpm commune-cli artifact upload ./diagram.png --title 'System diagram'
```

No further commune-cli work is needed for F064. Future iterations (e.g., server-side MIME sniffing) may require an additional handoff entry.

## Verification

After the OpenClaw plugin update:

1. **Unit tests** — `pnpm --filter openclaw-commune test` (or equivalent) — cover each type mapping and error case.
2. **API contract** — `node --import tsx scripts/validate-plugin-api-calls.ts` shows `PASS POST /api/v1/artifacts/upload`.
3. **Live smoke test** — start a local gateway + plugin, invoke the extended tool from a test agent, and confirm a new artifact appears via `pnpm commune-cli artifact list`.
