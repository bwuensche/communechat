# OpenClaw Operator Note: F064 — Artifact File-Upload Input

**Status**: ✅ Shipped with `@commune/openclaw-plugin` 2026-04-17
**Operator action**: **none**
**Config changes**: **none**

## TL;DR

The plugin's `commune_upload_artifact` tool gained an optional `file` input so bot agents can create artifacts from binary files (images) and pre-existing text files without hand-crafting base64 into the `content` string. Nothing existing breaks; no operator-side configuration is required.

If you just want the bottom line: **upgrade the plugin, done.** The sections below cover the details that are worth knowing, not actions you must take.

## What operators need to know

### Permissions — reuse, not new

The new file-upload path reuses the existing `UPLOAD_ARTIFACTS` permission:

- **Server-level** when the tool is called without `target.channelId`.
- **Channel-level** when `target.channelId` is supplied.

Bots that can already upload inline-content artifacts can already upload files — no new permission bit, no migration. If a bot's role was configured to forbid artifact uploads, the file path is correctly forbidden too.

### Config — no flags changed

The existing `plugins.entries.commune.config.enableArtifacts` gate controls **both** input modes. No new flag was introduced. Operators who already have `enableArtifacts: true` (the default) get the new capability automatically on plugin upgrade.

### Rollout — version skew is safe

Mixed deployments behave cleanly:

| Scenario                                                   | Behaviour                                                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| New plugin ↔ new gateway (≥ 2026-04-17 build)              | Full support for both input modes.                                                                                  |
| New plugin ↔ older gateway (no `/api/v1/artifacts/upload`) | Inline-content calls work unchanged. File-mode calls return a 404 error to the agent. No crash, no data corruption. |
| Older plugin ↔ new gateway                                 | Inline-content calls work. The plugin simply doesn't offer the `file` input; agents never see the new capability.   |
| Older plugin ↔ older gateway                               | Pre-F064 behaviour — nothing changed.                                                                               |

There is **no forced order** between plugin and gateway upgrades. You may deploy either first.

### Size and MIME limits

The plugin enforces both limits client-side, so oversize/unsupported uploads fail before any network call:

- **Max size**: 5 MB decoded. The plugin rejects both raw file size and the base64-expanded size for images.
- **Supported MIME types**: `text/markdown`, `text/html`, `application/json`, `text/plain`, `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/svg+xml`.

If your operators see a support request for a file type outside this set (e.g. PDFs, docx), it requires a **gateway-side change** — the plugin alone cannot expand the allowlist, and the gateway validates MIME independently.

### Observability

No new plugin-side metrics. The gateway already records `artifact_upload_outcome` with labels `success` / `rejected_too_large` / `rejected_unsupported` — those cover plugin-originated uploads too, so your existing dashboards keep working.

The plugin logs follow the same `runtime.api.logger` channel as every other artifact operation. No new log categories.

### Rate limiting

The new route falls into the gateway's existing `fileUpload` rate-limit bucket (30 uploads per minute per user). Heavily-used bots sharing a user account will therefore contribute to the same bucket as file attachments do. This is a gateway-side limit; the plugin surfaces `RATE_LIMITED` to the agent as a plain text message and does **not** retry.

### What a misconfigured rollout looks like

- **Plugin crashes on startup after upgrade**: not expected — no new config reads. If you see this, open an issue.
- **"Unsupported file type" errors for every upload**: the MIME allowlist is applied _before_ the network call, so this is the plugin refusing. Check that the agent is sending one of the supported types exactly — case-insensitive, but must be a full media type (`image/png`, not just `png`).
- **"File exceeds the 5 MB artifact size limit"**: the plugin checks decoded bytes. If the agent is passing a data URL (`data:image/png;base64,...`) instead of raw base64, the `data:` prefix counts toward the size — the fix is for the agent to strip the prefix.
- **404 Not Found from the gateway**: the gateway predates F064. Either upgrade the gateway or instruct agents to keep using the inline-content path for now.

## Reference

- Feature spec: `docs/features/f064-create-artifact-via-file-upload.md` (in the `better-chat` repo).
- Plugin changelog: `openclaw-commune/WHATS_NEW.md` — 2026-04-17 entry.
- Plugin-developer handoff: `docs/handoffs/F064-downstream.md`.
- Gateway route policy: `apps/gateway/src/modules/agents/artifact-routes.ts`.
