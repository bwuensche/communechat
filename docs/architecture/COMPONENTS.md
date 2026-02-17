# Component Interfaces

Public interfaces for each component. Click a service link for the full API contract.

> **Split structure**: Each component's full interface spec lives in its own file under [`components/`](components/).
> Bare references to `COMPONENTS.md` still reach this index. Anchored links like `#gateway` redirect to the per-service file.

| Component      | ~Lines | Description                                                | File                                            |
| -------------- | ------ | ---------------------------------------------------------- | ----------------------------------------------- |
| Gateway        | 633    | REST API, WebSocket events, internal API, security headers | [gateway.md](components/gateway.md)             |
| Web App        | 73     | Frontend routes, Zustand stores                            | [web.md](components/web.md)                     |
| Chat Service   | 96     | Internal API, Redis pub/sub events                         | [chat-service.md](components/chat-service.md)   |
| Media Service  | 37     | Internal API, Redis pub/sub events                         | [media-service.md](components/media-service.md) |
| Bomberman      | 115    | REST API, Redis events, game architecture                  | [bomberman.md](components/bomberman.md)         |
| Settlers       | 150    | REST API, Redis events, game architecture                  | [settlers.md](components/settlers.md)           |
| Plugin Runtime | 304    | Registry, storage, sandbox, events, security               | [plugins.md](components/plugins.md)             |
| Bot Framework  | 65     | CRUD, webhook protocol, triggers                           | [bots.md](components/bots.md)                   |
| Agent APIs     | 94     | F038+F042+F043+F045 endpoints, rate limits                 | [agent-apis.md](components/agent-apis.md)       |
| Shared Types   | 138    | Core entity TypeScript interfaces                          | [shared-types.md](components/shared-types.md)   |

## Quick Links

- **REST endpoints**: [Gateway](components/gateway.md) (public) · [Chat](components/chat-service.md) / [Media](components/media-service.md) (internal)
- **WebSocket events**: [Gateway § WebSocket](components/gateway.md)
- **Game APIs**: [Bomberman](components/bomberman.md) · [Settlers](components/settlers.md)
- **Extension APIs**: [Plugins](components/plugins.md) · [Bots](components/bots.md) · [Agent APIs](components/agent-apis.md)
- **TypeScript interfaces**: [Shared Types](components/shared-types.md)
