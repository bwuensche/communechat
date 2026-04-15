---
name: F063 frontend implementation status
description: Store extensions, new components, and known blockers for F063 artifact editor
type: project
---

F063 Phase 4 frontend implementation is complete. All 11 scaffold tests pass, 1008 total tests pass.

**Why:** F063 turns artifacts from read-only into editable documents with versioned history and soft-lock presence.

**How to apply:** When working on F063-adjacent features (Phase B CRDT, history pagination, etc.) this is the baseline.

## Store additions (`apps/web/src/stores/artifacts.ts`)

- New state: `editLocks: Record<string, ArtifactEditLock>`, `versions: Record<string, ArtifactVersion[]>`
- New actions: `acquireEditLock`, `releaseEditLock`, `saveArtifactEdit` (auto-generates UUID saveNonce per I-004), `loadArtifactVersions`, `getArtifactVersionContent`, `restoreArtifactVersion`
- New WS handlers: `handleArtifactLockAcquired`, `handleArtifactLockReleased`
- `setupArtifactHandlers` extended to wire `artifact:lock_acquired` and `artifact:lock_released`
- `handleArtifactUpdated` now handles enriched F063 event shape (editorId + versionNumber)

## RPC type workaround

F063 routes (`/lock`, `/versions`, `/versions/:versionId/restore`) are not yet in the gateway's AppType (backend in progress). Store uses `f063Api` cast (`as any as F063ArtifactEndpoint`) to unblock. Remove casts when backend wires routes.

## Known TS error (not my code)

`apps/gateway/src/ws/websocket-handler.ts:560` — exhaustiveness check doesn't include `artifact:heartbeat` type. Backend agent needs to add heartbeat handler to the WS dispatcher.

## ArtifactViewer props extended

- `userPermissions?: bigint` — checked against `Permissions.EDIT_ARTIFACTS`
- `currentUserId?: string` — used to detect lock holder vs. viewer
  These are new optional props, backward-compatible with existing callers.
