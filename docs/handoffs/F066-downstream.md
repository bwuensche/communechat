# Downstream Handoff: F066 — Whiteboard Artifact (Realtime CRDT)

**Status**: 🚧 Pending downstream updates
**Gateway commit**: (pending — F066 series)
**Written**: 2026-04-28

## API Surface Change Summary

- **`ArtifactType` widened** — now `"html" | "markdown" | "json" | "image" | "text" | "whiteboard"`. Shared in `packages/types/src/agent.ts`. The DB CHECK `chk_artifact_type` was extended in migration `0050_whiteboard_artifact_type.sql`.
- **`POST /api/v1/artifacts`** — Zod body now accepts `type: "whiteboard"`. When created with `type: "whiteboard"`, the artifact's `collaboration_mode` is set server-side to `"realtime"` (other types continue to default to `"solo"`).
- **`GET /api/v1/artifacts`** — `type` filter accepts `"whiteboard"`.
- **`PUT /api/v1/artifacts/:id`** — for `realtime` artifacts, the `baseVersion` optimistic-concurrency guard is bypassed at the service layer. Clients still send `saveNonce` for retry idempotency. The F063 lock check was already bypassed for `realtime` (no change there). Type guard for `image` / `html` is unchanged — those types still reject content edits.
- **`Artifact`** type — gains no new fields; `collaborationMode` already existed (added by F063). For whiteboards it will read `"realtime"`.
- **New shared types** in `packages/types/src/agent.ts`:
  - `WhiteboardContentEnvelope` — the JSON shape stored in `artifacts.content` for whiteboards: `{ v: 1, yjsState: string (base64), scene?: object, snapshotAt: ISO }`.
  - `MAX_WB_UPDATE_BYTES` constant — the decoded-byte cap (64 KB) for individual Yjs updates.
  - `ArtifactWbSubscribeEvent`, `ArtifactWbUnsubscribeEvent`, `ArtifactWbOpEvent`, `ArtifactWbAwarenessEvent`, `ArtifactWbSyncRequestEvent`, `ArtifactWbSyncResponseEvent`, `ArtifactWbSnapshotSavedEvent`.
- **New WebSocket inbound types** (validated in `apps/gateway/src/ws/ws-validation.ts`):
  - `artifact:wb_subscribe { artifactId }`
  - `artifact:wb_unsubscribe { artifactId }`
  - `artifact:wb_op { artifactId, update: <base64>, originClientId }` — `update` decoded length ≤ 64 KB
  - `artifact:wb_awareness { artifactId, clientId, state: <base64> }` — soft-bucketed
  - `artifact:wb_sync_request { artifactId, sv?: <base64> }`
- **New WebSocket outbound types** (broadcast scope follows the same channel/category/server rules as F063 + F065 artifact events):
  - `artifact:wb_op` — server forwards client ops
  - `artifact:wb_awareness` — server forwards awareness blobs
  - `artifact:wb_sync_response { artifactId, update: <base64>, sceneAt }` — direct send to the requester
  - `artifact:wb_snapshot_saved { artifactId, versionNumber, editorId, snapshotAt }` — broadcast on every persisted snapshot (idle 60s coordinator timer **and** explicit `PUT /artifacts/:id` saves on a `realtime` artifact). Fan-out scope follows the artifact's scope (channel / category / server). Emission was wired up in the 2026-04-30 review follow-up.

## openclaw-commune plugin (`openclaw-commune/`)

**Update required**: minimal
**Why**: agents do not natively author whiteboards (no Yjs participant exists). The realtime protocol is browser-only; agents that want to mutate a whiteboard use the existing `PUT /artifacts/:id` snapshot endpoint with a `WhiteboardContentEnvelope` payload.

**Files likely affected**:

- `openclaw-commune/src/types/plugin-sdk.ts` — widen `ArtifactType` to include `"whiteboard"`, add `WhiteboardContentEnvelope` mirror.
- Any artifact-listing UI in the plugin that switches on `type` — handle `"whiteboard"` (e.g. a "🖼 Whiteboard" badge).

**Action checklist**:

- [ ] Mirror the `ArtifactType` widening in the plugin's local type stubs.
- [ ] Mirror `WhiteboardContentEnvelope` if the plugin reads or writes whiteboard content.
- [ ] If the plugin renders artifact previews, add a placeholder thumbnail for whiteboards (the canvas isn't trivially renderable server-side; show a "Whiteboard" badge).
- [ ] If the plugin's `commune_create_artifact` tool exposes `type` to the agent, allow `"whiteboard"` and document that the agent should pass a serialized `WhiteboardContentEnvelope` as `content`.

**Out of scope for this handoff**:

- Yjs participant on the agent side — not planned. Agents post snapshots, not ops.
- Live cursor for agent activity — defer.

## commune-cli (`tools/commune-cli/`)

**Update required**: small
**Why**: artifact CRUD commands need to accept `"whiteboard"` as a `--type` value; nothing else changes.

**Files likely affected**:

- `tools/commune-cli/src/commands/artifact.ts` — `--type` flag enum, plus a small validator helper that rejects `--content` shapes that aren't a parsable `WhiteboardContentEnvelope` when `--type whiteboard` is passed.
- `tools/commune-cli/src/lib/types/...` — mirror `ArtifactType` (or import from `@commune/types` if used directly).
- `tools/commune-cli/src/lib/exit-code-coverage.test.ts` — leaf count probably unchanged; only the `--type` value set widens.
- `docs/commune-cli-schema.json` — regenerate after the change.

**Action checklist**:

- [ ] `commune-cli artifact create --type whiteboard --title "Sprint retro" --content '{"v":1,"yjsState":"...","snapshotAt":"..."}'` succeeds and the response carries `collaborationMode: "realtime"`.
- [ ] `commune-cli artifact list --type whiteboard` filters correctly.
- [ ] `--type whiteboard` validates the shape of `--content` (must parse to a `WhiteboardContentEnvelope`); reject with `E_USAGE` and a hint pointing at the envelope shape.
- [ ] Regenerate `docs/commune-cli-schema.json`.

**Out of scope**:

- A native CLI command to drive the realtime WS protocol (subscribe / send ops) — the CLI is HTTP/REST-oriented; WS automation is a separate effort.

## Migration Order

1. **Gateway** — F066 series shipped (this commit).
2. **OpenClaw plugin** — widen `ArtifactType` mirror; rebuild + redeploy.
3. **commune-cli** — accept `--type whiteboard`; regenerate schema; cut a release.

No coordinated downtime is needed — the gateway accepts existing artifact types unchanged; downstream consumers that don't yet know about `"whiteboard"` will still work, they just won't be able to create or filter for whiteboards.

## Verification

- **Type widening reaches both consumers**: search for `ArtifactType` literal unions in each downstream and confirm `"whiteboard"` is added.
- **Smoke test**: in commune-cli, run `artifact create --type whiteboard --title test --content '{"v":1,"yjsState":"AAA=","snapshotAt":"2026-04-28T00:00:00.000Z"}'` against a dev gateway and confirm the response includes `"type":"whiteboard","collaborationMode":"realtime"`.
- **In-app smoke**: open a whiteboard in two browser tabs (different users, same channel), draw in tab 1, confirm strokes appear in tab 2; click "Save snapshot" in tab 1 and confirm a new entry appears in the version history panel.
