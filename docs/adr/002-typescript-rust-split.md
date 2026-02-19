# ADR-002: TypeScript + Rust Split

## Status

Accepted

## Context

We need languages that balance:

1. **Development velocity** for rapid iteration on features
2. **Performance** for real-time communication (voice, video)
3. **Type safety** to reduce bugs in a complex system

## Decision

Use **TypeScript** for web, API, and most services. Use **Rust** for the media service where performance is critical.

| Component         | Language   | Rationale                               |
| ----------------- | ---------- | --------------------------------------- |
| Web frontend      | TypeScript | React ecosystem, type safety            |
| API Gateway       | TypeScript | Hono/Bun, fast development              |
| Chat Service      | TypeScript | Business logic, DB queries              |
| Plugin Runtime    | TypeScript | V8 isolates, JS plugin support          |
| Bot Framework     | TypeScript | LLM SDKs are TypeScript-first           |
| **Media Service** | **Rust**   | Low latency, memory safety, LiveKit SDK |

## Consequences

### Positive

- **TypeScript velocity**: Fast iteration for 80% of the codebase
- **Rust performance**: Sub-millisecond operations for voice/video routing
- **Type safety everywhere**: Both languages are strongly typed
- **Memory safety**: Rust prevents classes of bugs in long-running media processes

### Negative

- **Two toolchains**: Developers need familiarity with both Rust and TypeScript
- **Integration overhead**: Media service communicates via HTTP/Redis (not in-process)
- **Hiring**: Rust developers are less common than TypeScript developers

### Neutral

- Media service is naturally isolated (stateless, communicates with LiveKit)

## Alternatives Considered

### All TypeScript (Node.js/Bun)

- Pros: Single language, shared developers
- Cons: Garbage collection pauses problematic for real-time media
- Why rejected: Voice quality would suffer

### All Rust

- Pros: Consistent performance, single toolchain
- Cons: Slower development velocity, steeper learning curve
- Why rejected: Overkill for CRUD operations and business logic

### Go for Media Service

- Pros: Simpler than Rust, good performance
- Cons: Less mature LiveKit SDK, weaker type system
- Why rejected: Rust has better LiveKit support and memory safety guarantees

## References

- [LiveKit Rust SDK](https://github.com/livekit/rust-sdks)
- [Bun Performance](https://bun.sh/docs)
