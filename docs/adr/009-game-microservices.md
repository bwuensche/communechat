# ADR-009: Separate Game Microservices

## Status

Accepted

## Context

The platform includes multiplayer games (Bomberman, Settlers of Mars) that require real-time game loops. The plugin sandbox (F021) has strict resource limits: 5 second CPU time and HTML-only rendering. Real-time games need:

- 60 tick/second game loops (16.67ms per tick)
- Canvas/WebGL rendering
- Continuous state broadcasts
- Low-latency input processing

## Decision

Implement games as separate microservices outside the plugin sandbox:

- Bomberman Service: Port 3005, 60 tick/sec real-time
- Settlers Service: Port 3006, turn-based strategy
- Communication via Gateway WebSocket handlers
- State sync via Redis pub/sub

## Consequences

### Positive

- Native performance (no sandbox overhead)
- Full control over game architecture
- Independent scaling per game type
- Proper game loop timing

### Negative

- Additional services to deploy and monitor
- More operational complexity
- Each game type requires its own service

### Neutral

- Consistent with chat service extraction pattern (ADR-005)
- Games still integrate via Gateway WebSocket events

## Alternatives Considered

### Alternative 1: Plugin Sandbox

- Pros: Unified extensibility model, no new services
- Cons: 5s CPU limit makes real-time impossible, HTML-only rendering
- Why rejected: Fundamental architectural mismatch for real-time games

### Alternative 2: Embed in Gateway

- Pros: Fewer services, simpler deployment
- Cons: Couples game logic with API gateway, scaling issues
- Why rejected: Violates separation of concerns

### Alternative 3: Client-Side Only

- Pros: No server cost, instant response
- Cons: No authoritative state, enables cheating
- Why rejected: Unacceptable for competitive multiplayer

## References

- [F029: Bomberman Game](../features/f029-bomberman-game.md)
- [F033: Settlers of Mars](../features/f033-settlers-of-mars.md)
- [ADR-005: Chat Service Extraction](005-chat-service-extraction.md)
