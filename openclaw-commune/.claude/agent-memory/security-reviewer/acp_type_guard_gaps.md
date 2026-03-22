---
name: ACP binding type guard gaps in parseCommuneAcpBindings
description: The filter in parseCommuneAcpBindings validates type/match/agentId but does not validate match.peer.kind enum or match.peer.id string type; malformed entries reach resolveAcpBinding
type: project
---

`parseCommuneAcpBindings` (acp.ts:28-37) checks:

- `b.type === "acp"`
- `b.match` is non-null object
- `b.match.channel === "commune"`
- `b.agentId` is string

It does NOT check:

- `b.match.peer` exists and is an object
- `b.match.peer.kind` is one of `"channel" | "dm" | "thread"`
- `b.match.peer.id` is a string
- `b.match.accountId` is a string
- `b.acp` fields (mode, cwd, backend) are correct types

A malformed entry like `{ type: "acp", agentId: "x", match: { channel: "commune", accountId: 123, peer: { kind: "invalid", id: null } } }` passes the filter and is cast as `AcpBindingConfig`. When `resolveAcpBinding` then reads `b.match.peer.kind` and `b.match.peer.id`, it gets `"invalid"` and `"null"` (from asString) — unlikely to match anything but no crash either.

The real issue: `b.match.accountId` is not validated as a string. If it's a number, `b.match.accountId === "default"` in resolveAcpBinding always fails silently.

**How to apply:** Add peer.kind enum check, peer.id string check, and match.accountId string check to the filter predicate. No security exploit currently, but defense in depth against config injection.
