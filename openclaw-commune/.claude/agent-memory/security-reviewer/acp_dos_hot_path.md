---
name: ACP config re-parsing on every inbound message (hot path DoS)
description: parseCommuneAcpBindings walks the full cfg object and filters bindings[] on every inbound message; no caching, no binding count cap
type: project
---

`shouldProcess` (inbound.ts:353) and `sessionKeyFor` (inbound.ts:399) each call `parseCommuneAcpBindings(api.config)` synchronously on every inbound WebSocket message. This function iterates `cfg.bindings[]` with a filter that does multiple property accesses per entry.

With N bindings and M messages/second, cost is O(N\*M) per second. No maximum binding count is enforced. A config file with thousands of bindings entries would noticeably degrade throughput on a high-traffic channel.

**Why:** Config is a static object so the work per call is deterministic (no I/O), but it is still wasteful and non-obvious.

**How to apply:** Recommend caching the parsed bindings array at plugin registration time (or on config reload), not on every message. Flag if a code review touches inbound.ts shouldProcess or sessionKeyFor.
