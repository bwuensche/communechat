# Component Interfaces

Public interfaces for each component. Click a service link for the full API contract.

> **Split structure**: Each component's full interface spec lives in its own file under [`components/`](components/).
> Bare references to `COMPONENTS.md` still reach this index. Anchored links like `#gateway` redirect to the per-service file.

| Component     | ~Lines | Description                                                 | File                                            |
| ------------- | ------ | ----------------------------------------------------------- | ----------------------------------------------- |
| Gateway       | 633    | REST API, WebSocket events, voice/LiveKit, security headers | [gateway.md](components/gateway.md)             |
| Web App       | 73     | Frontend routes, Zustand stores                             | [web.md](components/web.md)                     |
| Chat Service  | 96     | Internal API, Redis pub/sub events                          | [chat-service.md](components/chat-service.md)   |
| Media Service | —      | File uploads, image processing, media storage               | [media-service.md](components/media-service.md) |
| Agent APIs    | 94     | F038+F042+F043+F045 endpoints, rate limits                  | [agent-apis.md](components/agent-apis.md)       |
| Shared Types  | 138    | Core entity TypeScript interfaces                           | [shared-types.md](components/shared-types.md)   |
| Admin App     | —      | Admin React client (VPN-only)                               | [admin.md](components/admin.md)                 |
| Admin GW      | —      | Admin API gateway (VPN-only)                                | [admin-gateway.md](components/admin-gateway.md) |

## Quick Links

- **REST endpoints**: [Gateway](components/gateway.md) (public) · [Chat](components/chat-service.md) (internal) · [Admin Gateway](components/admin-gateway.md) (VPN-only)
- **WebSocket events**: [Gateway § WebSocket](components/gateway.md)
- **Extension APIs**: [Agent APIs](components/agent-apis.md)
- **TypeScript interfaces**: [Shared Types](components/shared-types.md)
- **Admin interfaces**: [Admin App](components/admin.md) · [Admin Gateway](components/admin-gateway.md)
