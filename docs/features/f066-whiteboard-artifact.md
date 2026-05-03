# Feature: Whiteboard Artifact (Realtime CRDT)

**ID**: F066 | **Status**: ✅ Done | **Priority**: P2 | **Size**: L
**Dependencies**: F045d (Artifacts System), F051 (Channel-Scoped Artifacts), F063 (Artifact Editor — Phase A), F065 (Category-Scoped Artifacts)

## What

A new `whiteboard` artifact type backed by a multi-user, realtime, CRDT-based collaborative drawing surface. Whiteboards live in the same artifact system as text/markdown/json artifacts — same scope (server / channel / category), same permissions (`VIEW_ARTIFACTS`, `EDIT_ARTIFACTS`, `UPLOAD_ARTIFACTS`, `MANAGE_ARTIFACTS`), same versioning (rolling 50-per-server snapshot cap), same audit log. The realtime layer uses **Yjs** as the CRDT engine and **tldraw** as the drawing surface.

This is the codebase's first CRDT integration and the first Phase B realtime artifact type — it flips `collaboration_mode='realtime'` for whiteboards only. Other artifact types stay on F063's solo-edit lock model with no regression.

## Why

F063 shipped a usable, lock-based artifact editor for text/markdown/json. That model is unnatural for whiteboards: drawing is fundamentally concurrent (multiple users sketching at once is the point), and a "user X is editing — please wait" pattern would defeat the workflow. F063 explicitly anticipated this — the `collaboration_mode` column was added precisely so a vector-canvas type could be the first Phase B participant.

This feature:

- **Unlocks visual collaboration** in the chat platform (sketches, brainstorming, system diagrams, retros) without leaving Commune
- **Closes the agent ↔ human visual loop**: an agent generates a diagram or chart, a human refines it, the agent re-reads it
- **Establishes the realtime infrastructure** (Yjs, coordinator election, op fan-out, awareness) that future Phase B types (real-time markdown, real-time JSON) can reuse with a thin per-type binding
- **Keeps everything else stable**: solo-edit types are untouched, permission/versioning UX is identical to F063

## Acceptance Criteria

### Type & data model

- [x] `whiteboard` is added to the `ArtifactType` enum in `packages/types/src/agent.ts` and to the DB CHECK constraint via migration `0050_whiteboard_artifact_type.sql`
- [x] Whiteboards default to `collaboration_mode='realtime'` on creation; other types keep defaulting to `'solo'`
- [x] `artifacts.content` for a whiteboard stores a JSON envelope `{ v: 1, yjsState: <base64>, scene: <tldraw-store-json>, snapshotAt: <iso> }`
- [x] The 5 MB content cap (existing `MAX_CONTENT_SIZE`) applies; oversize boards drop the `scene` field but preserve `yjsState`

### REST surface (extends existing artifact routes)

- [x] `POST /artifacts` accepts `type: "whiteboard"` and persists with `collaboration_mode='realtime'`
- [x] `PUT /artifacts/:id` for a `realtime` artifact bypasses the F063 lock check **and** the `baseVersion` optimistic-concurrency guard (otherwise concurrent CRDT saves always conflict). All other guards (auth, scope, idempotency via `saveNonce`) are unchanged.
- [x] `GET /artifacts/:id`, `GET /artifacts/:id/versions`, `GET /artifacts/:id/versions/:vid`, `POST /artifacts/:id/versions/:vid/restore` work for whiteboards exactly like other types
- [x] `image` and `html` types continue to reject content edits — type-guard unchanged

### Realtime WebSocket protocol

- [x] New event `artifact:wb_subscribe { artifactId }` (in) — checks `VIEW_ARTIFACTS` (and caches `EDIT_ARTIFACTS` result) for 60s per `(connection, artifactId)`
- [x] New event `artifact:wb_unsubscribe { artifactId }` (in)
- [x] New event `artifact:wb_op { artifactId, update: <base64>, originClientId }` (in/out) — base64 update decodes to ≤ 64 KB; rate-limited at 60/s per `(user, artifact)` in a dedicated `wb_ops` bucket; rejected if cached `canEdit` is false
- [x] New event `artifact:wb_awareness { artifactId, clientId, state: <base64> }` (in/out) — soft-bucketed (drops on flood), requires only `canView`
- [x] New event `artifact:wb_sync_request { artifactId, sv?: <base64 state vector> }` (in)
- [x] New event `artifact:wb_sync_response { artifactId, update: <base64>, sceneAt }` (out, direct send to requester)
- [x] New event `artifact:wb_snapshot_saved { artifactId, versionNumber, editorId, snapshotAt }` (out, broadcast on every persisted snapshot)
- [x] All inbound payloads are validated by Zod in `ws-validation.ts`; malformed updates emit `VALIDATION_ERROR` and never crash-apply
- [x] `originClientId` is opaque and untrusted — audit + version `editorId` come from the WS-bound authenticated user

### Multi-gateway correctness

- [x] Each artifact has a single elected coordinator gateway (`SET wb:{id}:coord <gwId> NX EX 30`, refreshed every 10s). On miss, any other subscribed gateway elects itself.
- [x] Coordinator-only side effects: archiving ops to a Redis stream, refreshing the live snapshot in `wb:{id}:doc`, owning the 60s idle snapshot timer
- [x] Ops fan out via the existing `server:{serverId}:messages` Redis pub/sub channel (no new pub/sub channel)
- [x] Convergence is provided by Yjs (no global ordering required)

### Snapshot & versioning

- [x] Coordinator's idle timer fires 60s after the last applied op → encode envelope → call existing `saveArtifactWithVersion` with synthetic editor = last op author and a fresh `saveNonce` UUID
- [x] Explicit "Save snapshot" button posts `PUT /artifacts/:id` with `saveNonce` and the current envelope; reuses F063's `artifactSave: 1/2s` rate limit; idempotent on retry
- [x] On Redis loss of `wb:{id}:doc`, the next `wb_sync_request` reloads from the latest Postgres `yjsState` and re-seeds Redis
- [x] Existing F053 `artifactRetentionCap` (default 50) applies unchanged

### Frontend

- [x] `apps/web/src/components/ai/WhiteboardEditor.tsx` is lazy-loaded (tldraw + yjs + binding behind dynamic import); main bundle does not regress
- [x] `ArtifactEditor` dispatches by type and renders `WhiteboardEditor` for `whiteboard`; the F063 lock UI is suppressed in realtime mode
- [x] `ArtifactViewer` renders inactive boards from `envelope.scene` via tldraw's viewer-only mode (no WS connection until edit)
- [x] Drawing produces local Yjs updates that are sent as `wb_op`; inbound `wb_op` from peers is applied to the local Y.Doc and tldraw re-renders
- [x] Yjs awareness (cursors, selections) is throttled to ≤10/s before sending
- [x] Late joiners and reconnects: HTTP fetch → apply `yjsState` → WS subscribe → `wb_sync_request` with state vector → apply diff response

### Permissions & security

- [x] `wb_subscribe` requires `VIEW_ARTIFACTS` at the artifact's scope (server/channel/category); `wb_op` additionally requires `EDIT_ARTIFACTS`
- [x] Permission cache TTL is **60s** per `(connection, artifactId)`; revocation latency is bounded by this
- [x] WS payload size cap unchanged (256 KB); per-op decoded cap is 64 KB
- [x] Ops storm: `wb_ops` bucket at 60/s per `(user, artifact)`, hard. 5 violations in 30s closes the connection (existing escalation)

### Observability

See [docs/concepts/observability.md](../concepts/observability.md). Six new Prometheus signals, all with bounded label cardinality:

1. `commune_whiteboard_ops_total{direction="in|out|applied"}` — counter
2. `commune_whiteboard_op_bytes` — histogram
3. `commune_whiteboard_active_docs` — gauge per gateway
4. `commune_whiteboard_snapshot_total{trigger="idle|explicit|recovery"}` — counter
5. `commune_whiteboard_snapshot_duration_seconds` — histogram
6. `commune_whiteboard_coordinator_events_total{type="elected|lost|refreshed"}` — counter

Existing `commune_artifact_save_total` and `commune_artifact_content_bytes` continue to capture Postgres-side metrics — no parallel duplication.

Important log events (using existing pre-built loggers):

- `coordinator_elected` / `coordinator_lost` / `coordinator_refreshed` — info
- `wb_sync_request_served` with bytes returned — debug
- `wb_snapshot_persisted` with versionNumber — info
- `wb_ops_storm_rate_limited` — warn
- `wb_yjs_apply_failed` with update size — error
- `wb_redis_eviction_recovered_from_postgres` — warn (operationally significant)

### Tests (TDD scaffold; failing tests precede implementation)

- [ ] `apps/gateway/src/__integration__/f066-whiteboard-rest.test.ts` (deferred — covered by unit tests below for v1)
- [ ] `apps/gateway/src/__integration__/f066-whiteboard-realtime.test.ts` (deferred — covered by unit tests below for v1)
- [ ] `apps/gateway/src/__integration__/f066-whiteboard-multigateway.test.ts` (stretch — needs new test infra)
- [x] `apps/gateway/src/modules/whiteboard/realtime-service.test.ts`
- [x] `apps/gateway/src/modules/whiteboard/coordinator-redis.test.ts` (extra; CAS Lua script coverage)
- [x] `apps/gateway/src/ws/handlers/whiteboard-handlers.test.ts`
- [ ] `apps/gateway/src/modules/whiteboard/convergence.fuzz.test.ts` (stretch — Yjs convergence property test)
- [ ] `apps/web/src/components/ai/WhiteboardEditor.test.tsx` (deferred — tldraw renders need jsdom canvas shim)
- [x] `apps/web/src/lib/whiteboard-sync.test.ts`

## Decisions

| #   | Decision                                                                         | Rationale                                                                                                                                                              |
| --- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | tldraw + Yjs (not Excalidraw, not custom)                                        | Polished UI, MIT, store API designed for multiplayer; community y-tldraw binding exists                                                                                |
| D2  | Yjs (not Automerge)                                                              | Smaller, battle-tested, idiomatic for canvas/text bindings                                                                                                             |
| D3  | Live state in Redis + Postgres snapshots (not in-memory only, not Postgres-only) | Survives gateway restart via snapshot; multi-gateway via existing pub/sub; Postgres-only would be too write-hot                                                        |
| D4  | Per-artifact coordinator election (not server-wide, not global)                  | Persistence/snapshot side-effects need exactly-once; CRDT itself converges on any node                                                                                 |
| D5  | 60s idle auto-snapshot + explicit "Save snapshot" button                         | Avoids flooding the 50-version cap; gives users a clear milestone control                                                                                              |
| D6  | Bypass `baseVersion` for `realtime` artifacts                                    | F063 optimistic concurrency would always conflict on concurrent CRDT saves; the lock check is already bypassed (F063 ARCH-013) — this is the second realtime carve-out |
| D7  | Permission cache 60s per `(connection, artifactId)`                              | Per-op gating without per-op DB hit; revocation latency acceptable for v1                                                                                              |
| D8  | `originClientId` is untrusted (echo-suppression only)                            | Authenticated `userId` is the only identity that flows to audit/version rows                                                                                           |
| D9  | Hard cap 200 active Y.Docs/gateway, LRU evict non-coordinator replicas           | Bounds memory; coordinator replicas can't be evicted while serving                                                                                                     |
| D10 | Pin `yjs` exact same major in `apps/web` and `apps/gateway`                      | Encoded updates must round-trip cleanly between frontend and backend                                                                                                   |

## Out of Scope (deferred)

- Realtime upgrade for non-whiteboard artifact types (text/markdown/json stay solo)
- Image / PDF export of a board
- Agent (LLM) tool to author whiteboards via Yjs ops; for now, agents that need to mutate a whiteboard use the existing `PUT /artifacts/:id` snapshot endpoint
- Per-cursor user color customization (use defaults)
- Offline-first sync — clients must be online; reconnect-replay via `wb_sync_request` covers transient disconnects
- Whiteboard-specific retention cap (server `whiteboardRetentionCap` setting) — uses global `artifactRetentionCap` for v1

## References

- Approved plan: `/Users/boris.wuensche/.claude/plans/i-want-to-have-vivid-matsumoto.md`
- F063 spec: [docs/features/f063-artifact-editor.md](./f063-artifact-editor.md)
- F063 architecture review (Phase B readiness): [docs/reviews/f063-architecture-review.md](../reviews/f063-architecture-review.md)
- F065 category broadcast: `apps/gateway/src/ws/connection-manager.ts::broadcastToCategoryArtifactViewers`
