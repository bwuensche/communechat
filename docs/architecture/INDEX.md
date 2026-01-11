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

## Component Quick Reference

| Component | Purpose | Key Location | Interface Doc |
|-----------|---------|--------------|---------------|
| Gateway | API + WebSocket | `apps/gateway/` | [COMPONENTS.md#gateway](COMPONENTS.md#gateway) |
| Web App | React frontend | `apps/web/` | [COMPONENTS.md#web](COMPONENTS.md#web) |
| Chat Service | Messaging | `services/chat/` | [COMPONENTS.md#chat](COMPONENTS.md#chat) |
| Media Service | Voice/Video | `services/media/` | [COMPONENTS.md#media](COMPONENTS.md#media) |
| Plugin Runtime | Extensions | `services/plugins/` | [COMPONENTS.md#plugins](COMPONENTS.md#plugins) |
| Bot Framework | Chatbots | `services/bots/` | [COMPONENTS.md#bots](COMPONENTS.md#bots) |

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

*No changes yet - project just initialized.*
