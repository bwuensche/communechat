# F051: Channel-Scoped Artifacts with User Uploads and Permissions

**Status**: Complete
**Dependencies**: F045d (Artifact System), F045e (Artifact Browser)

## Summary

Extends the artifact system from server-scoped/agent-only to channel-aware, user-uploadable, and permission-gated. Three new permission bits control view/upload/manage access with channel-level overrides.

## Changes

### Permissions (bits 22-24)

| Bit | Permission       | Default                        | Scopes          |
| --- | ---------------- | ------------------------------ | --------------- |
| 22  | VIEW_ARTIFACTS   | Yes (granted to default roles) | server, channel |
| 23  | UPLOAD_ARTIFACTS | No                             | server, channel |
| 24  | MANAGE_ARTIFACTS | No                             | server, channel |

### API Changes

- **POST /artifacts**: No longer requires `agent:artifacts` scope. Checks `UPLOAD_ARTIFACTS` permission (channel-level if `channelId` provided).
- **GET /artifacts**: Requires `VIEW_ARTIFACTS`. New `search` query param for full-text search across title/summary.
- **GET /artifacts/:id**: Requires `VIEW_ARTIFACTS`.
- **GET /artifacts/:id/render**: Requires `VIEW_ARTIFACTS`.
- **PUT /artifacts/:id**: Author-only (no scope requirement).
- **DELETE /artifacts/:id**: Users with `MANAGE_ARTIFACTS` can delete any artifact.

### Database (Migration 0037)

- GIN indexes on `artifacts.title` and `artifacts.summary` for full-text search
- VIEW_ARTIFACTS bit granted to all default roles

### Frontend

- **ArtifactBrowser**: Accepts `channelId`, `canUpload`, `canManageAny` props. Includes search bar with 300ms debounce.
- **ArtifactUploadForm**: New modal for creating artifacts (title, type, summary, content).
- **App.tsx**: Artifacts button gated behind `VIEW_ARTIFACTS` permission.

### OpenClaw Plugin

- New `commune_list_artifacts` tool for searching/listing artifacts from agent context.
