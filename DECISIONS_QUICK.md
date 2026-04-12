# Quick Decision Reference

One-line summaries of architectural decisions. Full details in [docs/adr/](docs/adr/).

## Active Decisions

| ID      | Decision                     | Why (Brief)                                             | Trade-off                               |
| ------- | ---------------------------- | ------------------------------------------------------- | --------------------------------------- |
| ADR-001 | Monorepo with Turborepo      | Shared types, atomic deploys, unified tooling           | Build complexity                        |
| ADR-002 | TypeScript + Rust split      | TS for web/API (velocity), Rust for media (performance) | Two toolchains                          |
| ADR-003 | LiveKit for WebRTC           | Battle-tested, Rust-based, handles SFU complexity       | External dependency                     |
| ADR-004 | PostgreSQL + Redis           | ACID for data, Redis for real-time pub/sub + cache      | Two datastores to manage                |
| ADR-005 | Chat Service Extraction      | Separates chat logic from gateway for scalability       | Additional service to maintain          |
| ADR-006 | Client-Side Password Hashing | Argon2id in browser before transmission                 | Requires client JS, HTTPS still needed  |
| ADR-007 | Audit Logging System         | Tracks security-relevant actions for accountability     | Storage overhead, query complexity      |
| ADR-008 | QuickJS Plugin Sandbox       | REMOVED                                                 | Smaller ecosystem than V8 isolated-vm   |
| ADR-009 | Separate Game Microservices  | REMOVED                                                 | More services to deploy/monitor         |
| ADR-010 | JSONB Storage for Components | Single column, no joins, schema-free evolution          | No relational queries on component data |
| ADR-011 | API Token Auth for Agents    | SHA-256 prefix+hash over bcrypt for headless tokens     | No refresh flow                         |
| ADR-012 | Permission Bitmap Projection | Precomputed permission bitmaps as read cache            | Dual-write complexity                   |
| ADR-013 | Gateway-Shared Package       | Shared security/auth utils between public + admin       | Versioning constraints                  |

## Superseded (Don't Follow)

| ID         | Was | Now | Why Changed |
| ---------- | --- | --- | ----------- |
| _None yet_ | -   | -   | -           |

## Quick Links

- [ADR-001: Monorepo Structure](docs/adr/001-monorepo-structure.md)
- [ADR-002: TypeScript + Rust Split](docs/adr/002-typescript-rust-split.md)
- [ADR-003: LiveKit for Media](docs/adr/003-livekit-for-media.md)
- [ADR-004: PostgreSQL + Redis](docs/adr/004-postgres-redis-stack.md)
- [ADR-005: Chat Service Extraction](docs/adr/005-chat-service-extraction.md)
- [ADR-006: Client-Side Password Hashing](docs/adr/006-client-side-password-hashing.md)
- [ADR-007: Audit Logging System](docs/adr/007-audit-logging.md)
- [ADR-008: QuickJS Plugin Sandbox](docs/adr/008-quickjs-plugin-sandbox.md)
- ADR-009: Separate Game Microservices (deprecated — games removed)
- [ADR-010: JSONB Storage for Components](docs/adr/010-genui-jsonb-components.md)
- [ADR-011: API Token Auth for Agents](docs/adr/011-api-token-auth-design.md)
- [ADR-012: Permission Bitmap Projection](docs/adr/012-permission-bitmap-projection-architecture.md)
- [ADR-013: Gateway-Shared Package](docs/adr/013-gateway-shared-package.md)
