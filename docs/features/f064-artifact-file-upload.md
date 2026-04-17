# Feature: Create Artifact via File Upload

**ID**: F064 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Users and agents can create an artifact by uploading a file directly. The server infers the artifact type from the file's MIME type / extension, decodes or base64-encodes the content as appropriate, and defaults the title to the filename. Exposed in the web UI (drag-drop on the new-artifact modal), over REST (`POST /api/v1/artifacts/upload`), via `commune-cli` (`artifact upload <path>`), and — through a downstream handoff — in the OpenClaw Commune plugin.

## Why

Artifact creation today requires pasting content into a textarea or passing a `content` string to the API. That blocks the most natural workflow: "I have a `.md` / `.html` / `.png` on disk (or dragged into the browser) — make it an artifact." It also prevents agents from uploading binaries (the existing JSON `content` field is UTF-8 only). This closes the gap across UI, REST, CLI, and plugin so humans and agents have the same one-step upload path.

## Acceptance Criteria

- [x] `POST /api/v1/artifacts/upload` accepts `multipart/form-data` with field `file` (required) plus `serverId` (required), `channelId`, `title`, `summary` (all optional), and returns the same `{ok, value: Artifact}` envelope as existing `POST /api/v1/artifacts`
- [x] Server maps file → `ArtifactType` based on MIME + extension (markdown / html / json / text / image) and stores inline content (UTF-8 for text types; `data:<mime>;base64,...` data URL for images)
- [x] Unsupported file types return `400 UNSUPPORTED_TYPE` with a clear message; files over 5 MB return `413 TOO_LARGE`
- [x] `UPLOAD_ARTIFACTS` permission is enforced identically to JSON POST (server-level, or channel-level when `channelId` is provided)
- [x] Upload shares the existing `fileUpload` rate-limit bucket (30/min/user)
- [x] Title defaults to the filename without extension when `title` is not provided
- [x] `ArtifactUploadForm` in the web client exposes a drop-zone / file picker that prefills the title from the filename and submits to the new endpoint; falls back to paste mode if the file is cleared
- [x] `commune-cli artifact upload <path>` reads a local file and posts it as multipart, emitting the standard JSON envelope with the created artifact
- [x] `docs/handoffs/F064-downstream.md` exists describing how the OpenClaw plugin should adopt the endpoint
- [x] Gateway integration tests cover golden path per type, unsupported extension, oversize, missing permission, and title override
- [x] No schema changes, no migrations

## Technical Approach

### Components Affected

| Component                                                    | Change | Details                                                                                                                                            |
| ------------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/gateway/src/modules/agents/artifact-routes.ts`         | Modify | Add `POST /artifacts/upload` route: multipart parse, permission check, rate limit, type inference, delegate to existing `createArtifact` service   |
| `apps/gateway/src/modules/agents/artifact-upload-helpers.ts` | New    | Pure helpers: `inferArtifactType`, `encodeFileToContent`, size constants, MIME/extension tables                                                    |
| `apps/gateway/src/platform/route-security.ts`                | Modify | Register the new route in the security manifest                                                                                                    |
| `packages/types/src/agent.ts`                                | Modify | Export `SUPPORTED_UPLOAD_MIME_TYPES` + `inferArtifactTypeFromMime()` helper (shared between UI validation and server logic)                        |
| `apps/web/src/components/ai/ArtifactUploadForm/`             | Modify | Add drop-zone section; when a file is staged, hide type dropdown + content textarea and submit via new store action                                |
| `apps/web/src/stores/artifacts.ts`                           | Modify | Add `uploadArtifactFile(file, { serverId, channelId?, title?, summary? })` using `formDataFetch`                                                   |
| `tools/commune-cli/src/commands/artifact.ts`                 | Modify | New `artifact upload <path>` subcommand using the `FormData` + `rawResponse` pattern from `commands/file.ts`                                       |
| `apps/gateway/src/modules/agents/artifact-service.ts`        | Modify | Reuse existing `artifact_save_total` counter with new `type` values (`upload_success`, `upload_rejected_unsupported`, `upload_rejected_too_large`) |

### Interface Contract

```typescript
// POST /api/v1/artifacts/upload  (multipart/form-data)
//   Fields:
//     file       — File (required)
//     serverId   — UUID (required)
//     channelId  — UUID (optional)
//     title      — string 1-255 (optional; defaults to filename without ext)
//     summary    — string 0-500 (optional)
//   Response: same shape as POST /api/v1/artifacts
//
// Errors:
//   400 INVALID_INPUT     — no file / missing serverId
//   400 UNSUPPORTED_TYPE  — MIME/extension not in the allowlist
//   403 FORBIDDEN         — missing UPLOAD_ARTIFACTS permission
//   413 TOO_LARGE         — file or encoded content > 5 MB
//   429 RATE_LIMITED      — fileUpload bucket exhausted

// packages/types/src/agent.ts
export const SUPPORTED_UPLOAD_MIME_TYPES: readonly string[];
export function inferArtifactTypeFromMime(
  mime: string,
  filename: string,
): ArtifactType | null;
```

### Data Changes

None. Reuses `artifacts.content` TEXT (5MB cap) and `artifacts.metadata` JSONB (stores uploaded filename + MIME for future auditability).

## Test Cases

### Functional (Gateway integration, vitest against live gateway on :3333)

| Scenario              | Given               | When                       | Then                                                                |
| --------------------- | ------------------- | -------------------------- | ------------------------------------------------------------------- |
| Upload markdown       | Owner authenticated | POST `hello.md` + serverId | 201; artifact `type=markdown`, `title="hello"`, content = raw UTF-8 |
| Upload HTML           | Owner authenticated | POST `page.html`           | 201; `type=html`                                                    |
| Upload JSON           | Owner authenticated | POST `data.json`           | 201; `type=json`                                                    |
| Upload plain text     | Owner authenticated | POST `notes.txt`           | 201; `type=text`                                                    |
| Upload PNG            | Owner authenticated | POST small PNG             | 201; `type=image`, content starts with `data:image/png;base64,`     |
| Title override        | Owner authenticated | POST with `title=Custom`   | Artifact title is `Custom` (not filename)                           |
| Channel-scoped upload | Owner authenticated | POST with `channelId`      | Artifact persists with that `channelId`                             |

### Security

| Scenario                 | Attack Vector            | Expected Response     |
| ------------------------ | ------------------------ | --------------------- |
| Unauthenticated          | No auth cookie           | 403                   |
| Missing UPLOAD_ARTIFACTS | Member with default role | 403 PERMISSION_DENIED |
| Non-member               | Not a member of server   | 403 NOT_MEMBER        |
| Unsupported extension    | `.pdf` / `.exe`          | 400 UNSUPPORTED_TYPE  |
| Oversize                 | 6 MB markdown file       | 413 TOO_LARGE         |
| Missing file field       | Multipart without `file` | 400 INVALID_INPUT     |

### Integration

| Scenario            | Services Involved | Assertion                                         |
| ------------------- | ----------------- | ------------------------------------------------- |
| Broadcast           | Gateway + Redis   | `artifact:created` WS event includes new artifact |
| Frontend round-trip | Web + Gateway     | Drop file → ArtifactBrowser shows new artifact    |

## Observability

### Metrics

Upload outcomes are tracked via the existing `commune_artifact_save_total` counter with three F064-specific label values:

| Label value                   | When                                                    |
| ----------------------------- | ------------------------------------------------------- |
| `upload_success`              | `createArtifact` returned ok and artifact was persisted |
| `upload_rejected_too_large`   | Raw bytes OR base64-encoded content exceeded 5 MB       |
| `upload_rejected_unsupported` | MIME type / extension not in the allowlist              |

### Structured logs

All upload events are logged at `commune.gateway` (request correlation via AsyncLocalStorage provides requestId + userId automatically):

| Message                                                 | Level | Fields                           |
| ------------------------------------------------------- | ----- | -------------------------------- |
| `"Artifact upload rate limited"`                        | warn  | `userId`                         |
| `"Artifact upload rejected: file too large"`            | warn  | `userId`, `mimeType`, `fileSize` |
| `"Artifact upload rejected: unsupported type"`          | warn  | `userId`, `mimeType`, `fileName` |
| `"Artifact upload rejected: encoded content too large"` | warn  | `userId`, `mimeType`, `fileSize` |
| `"Failed to parse multipart form data"`                 | error | `userId`, `error`                |

### Audit log

A successful upload emits an `ARTIFACT_SAVE` audit entry (visible in the admin Activity page) with `changes.after = { contentChanged: true, titleChanged: false, summaryChanged: false, versionNumber: 1 }`. This ensures file-uploaded artifacts appear alongside editor saves in the audit trail.

## Dependencies

- **Requires**: F051 (channel-scoped artifacts & UPLOAD_ARTIFACTS permission bit)
- **Blocks**: OpenClaw plugin update (tracked via `docs/handoffs/F064-downstream.md`)

## ADR References

None — this is a straightforward extension of an existing route using the established multipart + inline-content pattern.

## Open Questions

None remaining — all design decisions confirmed during the Phase 1 interview.
