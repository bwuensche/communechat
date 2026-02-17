# Architecture Documentation Index

Use this to find the right doc quickly.

## Finding What You Need

| If you're working on...   | Read                                                                     | ~Lines                 |
| ------------------------- | ------------------------------------------------------------------------ | ---------------------- |
| Understanding the system  | [OVERVIEW.md](OVERVIEW.md)                                               | ~150                   |
| Component interfaces      | [COMPONENTS.md](COMPONENTS.md) (index → [components/](components/))      | ~25 index, ~1700 total |
| Data models               | [DATA_MODEL.md](DATA_MODEL.md) (index → [data-model/](data-model/))      | ~80 index, ~1050 total |
| External integrations     | [INTEGRATIONS.md](INTEGRATIONS.md)                                       | ~100                   |
| Module dependencies       | [DEPENDENCIES.md](DEPENDENCIES.md)                                       | ~80                    |
| Implementation plans      | [../plans/](../plans/)                                                   | varies                 |
| **Guides**                |
| Adding a new service      | [../guides/adding-a-service.md](../guides/adding-a-service.md)           | ~400                   |
| **Security & Operations** |
| Rate limiting pattern     | [../concepts/rate-limiting.md](../concepts/rate-limiting.md)             | ~300                   |
| Security headers          | [../concepts/security-middleware.md](../concepts/security-middleware.md) | ~250                   |
| File upload flow          | [../concepts/file-upload-flow.md](../concepts/file-upload-flow.md)       | ~400                   |

## Documentation Commands

Use these skills to navigate and maintain docs efficiently:

| Command              | Purpose                               |
| -------------------- | ------------------------------------- |
| `/docs-index`        | Overview of all documentation         |
| `/docs-context FXXX` | Reading list for a specific feature   |
| `/docs-touched`      | What docs need updating after changes |
| `/docs-validate`     | Check for broken links, orphaned docs |
| `/docs-quality`      | Score documentation effectiveness     |

## Component Quick Reference

| Component      | Purpose         | Key Location          | Interface Doc                                   | Module Doc                                    |
| -------------- | --------------- | --------------------- | ----------------------------------------------- | --------------------------------------------- |
| Gateway        | API + WebSocket | `apps/gateway/`       | [gateway.md](components/gateway.md)             | -                                             |
| Web App        | React frontend  | `apps/web/`           | [web.md](components/web.md)                     | -                                             |
| Chat Service   | Messaging       | `services/chat/`      | [chat-service.md](components/chat-service.md)   | [MODULE.md](../../services/chat/MODULE.md)    |
| Media Service  | Voice/Video     | `services/media/`     | [media-service.md](components/media-service.md) | [MODULE.md](../../services/media/MODULE.md)   |
| Bomberman      | Browser game    | `services/bomberman/` | [bomberman.md](components/bomberman.md)         | -                                             |
| Settlers       | Browser game    | `services/settlers/`  | [settlers.md](components/settlers.md)           | -                                             |
| Plugin Runtime | Extensions      | `services/plugins/`   | [plugins.md](components/plugins.md)             | [MODULE.md](../../services/plugins/MODULE.md) |
| Bot Framework  | Chatbots        | `services/bots/`      | [bots.md](components/bots.md)                   | [MODULE.md](../../services/bots/MODULE.md)    |
| Agent APIs     | Native agents   | `apps/gateway/`       | [agent-apis.md](components/agent-apis.md)       | -                                             |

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

**Latest**: COMPONENTS.md and DATA_MODEL.md split into per-service/per-domain files under `components/` and `data-model/`
