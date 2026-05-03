# ADR-018: F066 Whiteboard — CRDT Engine and Canvas Library Choice

## Status

Accepted

## Context

F066 introduces the codebase's first realtime, multi-user collaborative editing surface (whiteboards). The design needs:

- A CRDT engine that converges across N concurrent editors with no central authority required for correctness — the gateway is a fan-out point, not a serialiser.
- A drawing surface that's polished, accessible, and exposes a per-record store API a CRDT binding can hook into.
- Wire-format compactness: the gateway has a 256 KB WS payload ceiling and an explicit 64 KB decoded-byte cap on a single op.
- Compatibility with the existing F063 versioning model (rolling 50-snapshot cap per server, content stored as a single text/blob in `artifacts.content`).
- A library footprint small enough to lazy-load behind a dynamic import without regressing the main bundle for users who never open a whiteboard.

The two decisions made together — **CRDT engine** and **canvas library** — are coupled because the canvas's binding determines which CRDT shapes are practical. Bundling them in one ADR lets a future reader see the trade-off as one decision, not two.

## Decision

- **CRDT engine: Yjs** (`yjs@13.6.30`, exact pin), with `y-protocols` for awareness and the standard sync-protocol primitives.
- **Canvas: tldraw** (`tldraw@^4.5.10`), wired through a thin custom binding that maps tldraw `TLRecord`s into a `Y.Map<id, recordJson>`.
- **Wire format**: base64-encoded `Y.encodeStateAsUpdate` and state vectors. Awareness blobs are base64-encoded `y-protocols` packets.
- **Persistence**: `artifacts.content` stores a JSON envelope `{ v: 1, yjsState: <base64>, scene?: <tldraw store JSON>, snapshotAt: <ISO> }`. `yjsState` is authoritative; `scene` is a hint for SSR / agent inspection / disaster recovery and is dropped when a save would exceed the 5 MB content cap.

`yjs` is pinned to **the same exact version in both `apps/web` and `apps/gateway`** so encoded updates round-trip cleanly. Encoding format compatibility is a soft contract Yjs keeps across minor versions, but we've taken the safe path and pinned exact for v1.

## Consequences

### Positive

- **Convergence is library-provided**: any order of `Y.applyUpdate` calls on equivalent state vectors converge to the same document. The gateway doesn't need a global ordering; it just fans out.
- **Tooling is mature**: tldraw's store API is designed for multiplayer (it has a built-in `mergeRemoteChanges` hook) and the Yjs ecosystem includes `y-protocols`, `y-indexeddb` (for offline, deferred), and a community `y-tldraw` reference binding that informed our minimal one.
- **The gateway side stays slim**: a single in-memory `Y.Doc` per artifact, coordinator-elected idle snapshots, and no custom OT logic. The gateway is one of N replicas — survivable even if it crashes, since Postgres has the last good snapshot.
- **The wire format is small**: Yjs's binary update format is byte-efficient — typical drawing ops are a few hundred bytes. The 64 KB op cap is comfortably above any realistic single-mutation rate.

### Negative

- **`yjs` is a new dependency** in `apps/gateway` (alongside `apps/web`). Two more transitive deps (`y-protocols`, `lib0`). Combined gzipped size ~30–60 KB.
- **`tldraw`'s bundle is the bulk of the cost** — about 250 KB gzipped for its full toolset. Mitigated by lazy-loading `WhiteboardEditor` behind a dynamic import; the main bundle is unaffected.
- **The v1 binding is `Y.Map<id, recordJson>` granularity** — the natural diff unit is one tldraw record. Two clients editing different fields of the same shape clobber each other on the colliding fields (last-write-wins per record-id). A finer-grained binding (Y.Map per record) is left to a follow-up if we hit it in practice.
- **Pinning `yjs` exact across two packages adds release-time coordination** — bumping the gateway-side `yjs` without simultaneously bumping the web-side risks an encoding-mismatch incident.

### Neutral

- We don't run `y-websocket` (the upstream Yjs reference WS server). Our gateway already terminates WS, owns auth, and fans out via Redis pub/sub. Bringing in `y-websocket` would mean either running a parallel server or building a shim — instead, we re-encode Yjs updates as WS events and route them through the same scope-aware broadcast helpers the rest of the artifact system uses. Worth the small re-implementation cost to preserve the auth + scope invariants.

## Alternatives Considered

### Alternative 1: Automerge

- Pros: Strong typing in TypeScript, includes a binary-format encoder, mature.
- Cons: Larger wire format than Yjs in our spot-checks, fewer canvas-binding examples in the wild, smaller community for the canvas use case specifically.
- Why rejected: Yjs's binary updates are smaller and round-trip cleanly through base64; community canvas bindings (y-tldraw, y-fabric) gave us a head start; Automerge's typed-document approach is appealing but doesn't outweigh the ecosystem gap for v1.

### Alternative 2: Excalidraw

- Pros: MIT license; popular for whiteboarding; built-in libraries of shapes.
- Cons: Its store isn't designed for external CRDT bindings — multiplayer in Excalidraw uses a custom protocol (Excalidraw Cloud) that's tightly coupled to its hosted service. Hooking a Yjs binding in is fighting the framework.
- Why rejected: tldraw's `store.listen` and `mergeRemoteChanges` API is purpose-built for the binding pattern we needed; we'd have spent months reverse-engineering Excalidraw's internals to match.

### Alternative 3: Custom OT (Operational Transform) on a homegrown shape model

- Pros: Smallest possible wire format; full control.
- Cons: Convergence proofs are notoriously hard to get right; canvas-shaped OT is significantly harder than text OT (you have positional, structural, and styling axes interacting). Bug-fix cycles in OT systems are long.
- Why rejected: this is a high-stakes correctness surface. CRDTs converge by construction; OT requires hand-proven invariants. The weeks we'd save on wire format are dwarfed by the months we'd spend de-risking convergence.

### Alternative 4: Postgres-only ("save snapshot every N seconds")

- Pros: No new infra; fits the F063 model exactly.
- Cons: Concurrent saves would always conflict on `baseVersion`; the only way around it is to keep a server-side merge layer — which is just a poor reimplementation of a CRDT, with worse latency.
- Why rejected: the whole point of F066 is to support _concurrent_ collaboration. Snapshots are a persistence detail, not a synchronisation strategy.

## References

- F066 spec: [docs/features/f066-whiteboard-artifact.md](../features/f066-whiteboard-artifact.md)
- Downstream handoff: [docs/handoffs/F066-downstream.md](../handoffs/F066-downstream.md)
- F063 (lock-based artifact editor — the model whiteboards opt out of): [docs/features/f063-artifact-editor.md](../features/f063-artifact-editor.md)
- Yjs: <https://github.com/yjs/yjs>
- tldraw store + multiplayer architecture: <https://tldraw.dev/>
