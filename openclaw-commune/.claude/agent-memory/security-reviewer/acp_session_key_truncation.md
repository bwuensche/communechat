---
name: ACP session key SHA-256 truncation to 64 bits
description: buildAcpSessionKey truncates SHA-256 to the first 16 hex chars (64 bits); birthday collision probability becomes non-negligible at hundreds of bindings
type: project
---

`buildAcpSessionKey` in acp.ts:95-99 hashes `"commune:{accountId}:{conversationId}"` with SHA-256 then takes `.slice(0, 16)` — 64 bits.

Birthday paradox: at N=2^32 (~4 billion) bindings collisions become expected, but practical concern is much lower: at N=10,000 bindings the probability of any collision is ~2.7e-9. At today's deployment scale (dozens of bindings) this is negligible.

The real risk is if an attacker can control conversationId values (e.g. create channels). With a fixed accountId they can search for a conversationId that produces the same hash16 as a target binding, routing their messages into the target ACP session. This requires ~2^32 channel creation attempts — impractical but not cryptographically impossible.

**Why:** Matches OpenClaw convention (Discord plugin uses the same format). Not a current exploitable vulnerability at real deployment scale.

**How to apply:** Acceptable as-is. If the system ever needs to support attacker-controlled conversationIds at high volume, increase to 32 hex chars (128 bits).
