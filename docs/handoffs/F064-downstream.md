# Downstream Handoff: F064 — Create Artifact via File Upload

**Status**: ✅ Done (openclaw-commune — landed 2026-04-17) · ✅ Done (commune-cli — landed with F064)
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

- [x] Extended the existing `commune_upload_artifact` tool with an optional `file` input (`{ mimeType, base64EncodedContent, filename }`). When present, routes through the multipart endpoint; otherwise keeps the string-content path. Tool name preserved for existing agents.
- [x] Added `uploadArtifactFile(runtime, { serverId, channelId?, title?, summary?, file })` in `openclaw-commune/src/artifacts.ts`. Decodes base64 via `atob` (web-standard, consistent with plugin conventions — no Node `Buffer`), wraps in a `Blob`, builds `FormData`, posts via `runtime.http.upload` (which omits `Content-Type` so the runtime sets the multipart boundary). Reuses the F063 `decodeArtifactError` machinery plus a new `ArtifactTooLargeError` class for the 413 `TOO_LARGE` code.
- [x] Client-side MIME + 5 MB pre-check fails fast before the multipart round-trip. The MIME allowlist (`SUPPORTED_UPLOAD_MIME_TYPES`) and `inferArtifactTypeFromMime` are **mirrored locally** in `openclaw-commune/src/types/plugin-sdk.ts` rather than imported from `@commune/types` — the plugin is intentionally standalone (see `openclaw-commune/src/meta-version.ts` header). The mirror carries a "keep in sync" comment.
- [x] `openclaw.plugin.json` unchanged — `enableArtifacts` gates both paths; no new config flag introduced.
- [x] Tests: 14 new `uploadArtifactFile` cases in `tests/artifacts.test.ts` (happy path for markdown + PNG, client-side rejects for bad MIME / oversize / title-too-long, server error mapping for `UNSUPPORTED_TYPE` / `TOO_LARGE` / `RATE_LIMITED` / `FORBIDDEN` / 5xx) plus a new `tests/commune-upload-artifact.test.ts` (11 cases) covering tool-layer routing between the two input modes and typed-error formatting.
- [x] `node --import tsx scripts/validate-plugin-api-calls.ts` — `POST /api/v1/artifacts/upload` shows as `PASS` (28/28 routes reconciled).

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
