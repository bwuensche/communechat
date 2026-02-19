# ADR-003: LiveKit for Media

## Status

Accepted

## Context

Voice chat, video, and screen sharing require WebRTC infrastructure:

- **Signaling**: Coordinate peer connections
- **SFU (Selective Forwarding Unit)**: Route media streams efficiently
- **TURN/STUN**: NAT traversal for connectivity

Building this from scratch is a multi-year effort. We need a solution that's:

1. Open-source (no vendor lock-in)
2. Scalable (handles many concurrent users)
3. Well-maintained (active development, security patches)

## Decision

Use **LiveKit** as our WebRTC infrastructure.

LiveKit is:

- Open-source (Apache 2.0)
- Written in Go with Rust SDKs
- Battle-tested in production
- Handles SFU, signaling, and TURN

We integrate via:

1. Self-hosted LiveKit server (Docker in dev, Kubernetes in prod)
2. Rust SDK in our media service for server-side room management
3. JavaScript SDK in web client for peer connections

## Consequences

### Positive

- **Time to market**: Skip years of WebRTC infrastructure development
- **Proven reliability**: Used by companies with millions of users
- **Scalability built-in**: Horizontal scaling, multi-region support
- **Feature complete**: Simulcast, dynacast, active speaker detection included

### Negative

- **External dependency**: Critical path depends on LiveKit
- **Learning curve**: Team needs to understand LiveKit concepts
- **Customization limits**: Some features may require LiveKit changes

### Neutral

- Self-hosted means we control the infrastructure
- Can migrate to alternative SFU if needed (interface is abstracted)

## Alternatives Considered

### Custom WebRTC SFU (webrtc-rs)

- Pros: Full control, no external dependency
- Cons: 6-12 months to build MVP, ongoing maintenance burden
- Why rejected: Not core to product differentiation

### Janus Gateway

- Pros: Mature, flexible plugin system
- Cons: C codebase, harder to extend, less active development
- Why rejected: LiveKit is more modern and actively maintained

### Mediasoup

- Pros: JavaScript, good documentation
- Cons: Lower-level, more assembly required
- Why rejected: LiveKit provides more out-of-the-box

### Twilio/Agora (Managed)

- Pros: Zero infrastructure management
- Cons: Vendor lock-in, costs scale with usage, less control
- Why rejected: Anti-goal is avoiding vendor lock-in

## References

- [LiveKit Documentation](https://docs.livekit.io/)
- [LiveKit GitHub](https://github.com/livekit/livekit)
- [WebRTC for the Curious](https://webrtcforthecurious.com/)
