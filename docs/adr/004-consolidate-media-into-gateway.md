# ADR-004: Consolidate Media Service into Gateway

## Status

Accepted (supersedes ADR-002)

## Context

ADR-002 established a TypeScript + Rust split, placing the media service in Rust for "low latency, memory safety, LiveKit SDK" reasons. After implementation and usage, we found:

1. The Rust media service (~775 lines) only performs JWT token generation and Redis CRUD — no actual media processing (LiveKit handles all WebRTC/media).
2. The gateway already managed half the voice state (mute/deafen/speaking) in the same Redis hashes, creating split-brain ownership.
3. LiveKit provides a well-maintained JavaScript server SDK (`livekit-server-sdk`) that supports token generation identically.
4. The inter-service HTTP hop added latency and failure modes to every voice join/leave.
5. Two toolchains (Cargo + pnpm), two Dockerfiles, and two languages raised the contributor barrier without measurable benefit.

## Decision

Consolidate the Rust media service into the TypeScript gateway (`apps/gateway/src/modules/voice/`). Use `livekit-server-sdk` (JS) for token generation. Manage all voice participant state and screen share coordination directly in the gateway via Redis.

## Consequences

### Positive

- **Single source of truth**: All voice state managed in one place (no split-brain Redis writes)
- **Lower latency**: Eliminated network hop for every voice join/leave/screen-share operation
- **One toolchain**: Rust and Cargo removed from the project entirely
- **Simpler deployment**: One fewer Docker container to build, deploy, and monitor
- **Easier contribution**: All service code is TypeScript
- **Better testing**: Direct function calls instead of HTTP fetch mocking

### Negative

- **Larger gateway**: Voice logic adds ~150 lines to the gateway service module (mitigated by clean module structure)

### Neutral

- If Rust is needed in the future for actual media processing (transcoding, recording, AI audio), a new service can be created at that time with a clear performance justification.

## Alternatives Considered

### Keep Rust, improve integration

- Pros: No migration work
- Cons: Perpetuates split-brain, keeps unnecessary complexity
- Why rejected: The Rust service provided no measurable performance benefit for its actual workload

## References

- ADR-002 (superseded): TypeScript + Rust Split
- ADR-003: LiveKit for Media (still valid — LiveKit is still the media server)
- [livekit-server-sdk (npm)](https://www.npmjs.com/package/livekit-server-sdk)
