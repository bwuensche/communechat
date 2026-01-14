# Architecture Documentation Index

Use this to find the right doc quickly.

## Finding What You Need

| If you're working on... | Read | ~Lines |
|-------------------------|------|--------|
| Understanding the system | [OVERVIEW.md](OVERVIEW.md) | ~150 |
| Component interfaces | [COMPONENTS.md](COMPONENTS.md) | ~200 |
| Data models | [DATA_MODEL.md](DATA_MODEL.md) | ~150 |
| External integrations | [INTEGRATIONS.md](INTEGRATIONS.md) | ~100 |
| Module dependencies | [DEPENDENCIES.md](DEPENDENCIES.md) | ~80 |
| Implementation plans | [../plans/](../plans/) | varies |
| **Guides** |
| Adding a new service | [../guides/adding-a-service.md](../guides/adding-a-service.md) | ~400 |
| **Security & Operations** |
| Rate limiting pattern | [../concepts/rate-limiting.md](../concepts/rate-limiting.md) | ~300 |
| Security headers | [../concepts/security-middleware.md](../concepts/security-middleware.md) | ~250 |
| File upload flow | [../concepts/file-upload-flow.md](../concepts/file-upload-flow.md) | ~400 |

## Documentation Commands

Use these skills to navigate and maintain docs efficiently:

| Command | Purpose |
|---------|---------|
| `/docs-index` | Overview of all documentation |
| `/docs-context FXXX` | Reading list for a specific feature |
| `/docs-touched` | What docs need updating after changes |
| `/docs-validate` | Check for broken links, orphaned docs |
| `/docs-quality` | Score documentation effectiveness |

## Component Quick Reference

| Component | Purpose | Key Location | Interface Doc | Module Doc |
|-----------|---------|--------------|---------------|------------|
| Gateway | API + WebSocket | `apps/gateway/` | [COMPONENTS.md#gateway](COMPONENTS.md#gateway) | - |
| Web App | React frontend | `apps/web/` | [COMPONENTS.md#web](COMPONENTS.md#web) | - |
| Chat Service | Messaging | `services/chat/` | [COMPONENTS.md#chat](COMPONENTS.md#chat) | [MODULE.md](../../services/chat/MODULE.md) |
| Media Service | Voice/Video | `services/media/` | [COMPONENTS.md#media](COMPONENTS.md#media) | [MODULE.md](../../services/media/MODULE.md) |
| Plugin Runtime | Extensions | `services/plugins/` | [COMPONENTS.md#plugins](COMPONENTS.md#plugins) | [MODULE.md](../../services/plugins/MODULE.md) |
| Bot Framework | Chatbots | `services/bots/` | [COMPONENTS.md#bots](COMPONENTS.md#bots) | [MODULE.md](../../services/bots/MODULE.md) |

## Concept Dependencies

```
Understanding order (read left to right if unfamiliar):

Authentication ─────► Authorization ─────► Sessions
      │
      ▼
Data Model ─────► Queries ─────► Caching
      │
      ▼
API Layer ─────► Real-time (WebSocket) ─────► Presence
      │
      ▼
Media Layer ─────► LiveKit Integration ─────► Voice/Screen
```

## Recent Changes

See [WHATS_NEW.md](../../WHATS_NEW.md) for a changelog of recent updates.

**Latest**: Chat Service extraction (ADR-005), F010 Message Search, F009 File Uploads
