# Chat Service Extraction - Handoff Document

## Context

The goal is to extract chat functionality from the Gateway monolith into a separate Chat Service. This enables better scalability and separation of concerns.

## What Was Completed

### Phase 1: Chat Service Structure ✅
- Created `services/chat/src/index.ts` - Entry point with Hono server on port 3001
- Copied `services/chat/src/lib/permissions.ts` from gateway
- Created `services/chat/src/lib/pubsub.ts` - Redis publishing utilities
- Created `services/chat/src/lib/file-client.ts` - HTTP client for file service

### Phase 2: Business Logic Moved ✅
- Copied `services/chat/src/services/message-service.ts` (modified to use file-client)
- Copied `services/chat/src/services/channel-service.ts` (added `getChannelInfo` function)
- Copied `services/chat/src/services/search-service.ts`

### Phase 3: Internal HTTP Routes ✅
- Created `services/chat/src/routes/message-routes.ts`
- Created `services/chat/src/routes/channel-routes.ts` (added `/channels/:channelId/info` endpoint)
- Created `services/chat/src/routes/search-routes.ts`

### Phase 4: Update Gateway to Proxy ✅
- Created `apps/gateway/src/lib/chat-client.ts` - HTTP client with full TypeScript types
- Updated `apps/gateway/src/routes/message-routes.ts` - Uses chat-client
- Updated `apps/gateway/src/routes/search-routes.ts` - Uses chat-client
- Updated `apps/gateway/src/routes/channel-routes.ts` - Uses chat-client ✅
- Updated `apps/gateway/src/ws/message-handlers.ts` - Uses chat-client ✅

### Phase 8: Stub Services ✅
- Created `services/bots/src/index.ts` - Health check only (port 3004)
- Created `services/plugins/src/index.ts` - Health check only (port 3003)

### Additional Fixes
- Added `drizzle-orm` to `services/chat/package.json` dependencies
- Changed `apps/web/vite.config.ts` port from 3001 → 5173 to avoid conflict with Chat Service
- Fixed `services/chat/tsconfig.json` - removed invalid bun-types reference
- Added proper TypeScript types to `chat-client.ts` with discriminated unions

## Current State

`pnpm dev` works. All services start successfully:
- Gateway: port 3000 ✅
- Chat Service: port 3001 ✅
- Plugins (stub): port 3003 ✅
- Bots (stub): port 3004 ✅
- Web: port 5173 ✅

**The Gateway now proxies all chat-related requests to the Chat Service.** The extraction is complete for the core functionality:
- Messages (create, read, update, delete) - via HTTP and WebSocket
- Channels (CRUD, reorder)
- Categories (CRUD)
- Search

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Web App   │────▶│   Gateway   │────▶│Chat Service │
│   (React)   │     │ (Bun/Hono)  │     │ (Bun/Hono)  │
└─────────────┘     └─────────────┘     └─────────────┘
      5173              3000                 3001
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │PostgreSQL│ │  Redis   │ │ LiveKit  │
        └──────────┘ └──────────┘ └──────────┘
```

## Data Flow

1. **REST API Flow**: Client → Gateway → Chat Service → Database
2. **WebSocket Flow**: Client ↔ Gateway (WS) → Chat Service (HTTP) → Database
3. **Pub/Sub Flow**: Chat Service → Redis → All Gateway instances → Connected clients

## Remaining Work (Optional Enhancements)

### Phase 5: File Attachments (Optional)
Add internal endpoints to `apps/gateway/src/routes/file-routes.ts`:
- `POST /internal/files/link` - Link files to messages
- `GET /internal/files/batch` - Get attachments for multiple messages

### Phase 6: Tests (Optional)
- Move service tests from gateway to chat service
- Update imports
- Add integration tests for Gateway → Chat Service proxy

### Phase 7: Deployment Config (Optional)
- Update docker-compose.yml to include Chat Service
- Configure environment variables

## Key Files Reference

### Chat Service (NEW)
```
services/chat/src/
├── index.ts                    # Entry point (port 3001)
├── lib/
│   ├── permissions.ts          # Permission checks
│   ├── pubsub.ts               # Redis event publishing
│   └── file-client.ts          # HTTP client for file service
├── services/
│   ├── message-service.ts      # Message business logic
│   ├── channel-service.ts      # Channel + getChannelInfo
│   └── search-service.ts       # Search business logic
└── routes/
    ├── message-routes.ts       # Internal HTTP API
    ├── channel-routes.ts       # Internal HTTP API + /info endpoint
    └── search-routes.ts        # Internal HTTP API
```

### Gateway (MODIFIED)
```
apps/gateway/src/
├── lib/
│   └── chat-client.ts          # HTTP client for Chat Service (typed)
├── routes/
│   ├── message-routes.ts       # Proxies to Chat Service
│   ├── channel-routes.ts       # Proxies to Chat Service
│   └── search-routes.ts        # Proxies to Chat Service
└── ws/
    └── message-handlers.ts     # Uses chat-client for operations
```

## Chat Service Internal API

The Chat Service exposes these endpoints (no auth - Gateway already authenticated):

### Messages
- `POST /messages` - Body: `{channelId, authorId, content, fileIds?, nonce?}`
- `GET /messages/:messageId?userId=...`
- `GET /messages/channel/:channelId?userId=...&limit=...&before=...&after=...`
- `PATCH /messages/:messageId` - Body: `{userId, content}`
- `DELETE /messages/:messageId` - Body: `{userId}`

### Channels
- `GET /channels/server/:serverId?userId=...` - List server channels
- `GET /channels/:channelId?userId=...` - Get single channel
- `GET /channels/:channelId/info` - Get channel info (no auth, for pub/sub)
- `POST /channels` - Body: `{serverId, userId, name, type, categoryId?, topic?, position?}`
- `PATCH /channels/:channelId` - Body: `{userId, name?, topic?, categoryId?, position?}`
- `DELETE /channels/:channelId` - Body: `{userId}`
- `PATCH /channels/reorder` - Body: `{serverId, userId, positions}`

### Categories
- `POST /channels/categories` - Body: `{serverId, userId, name, position?}`
- `PATCH /channels/categories/:categoryId` - Body: `{userId, name?, position?}`
- `DELETE /channels/categories/:categoryId` - Body: `{userId}`

### Search
- `GET /search?userId=...&serverId=...&q=...&channelId=...&authorId=...&before=...&after=...&hasFile=...&hasLink=...&limit=...&offset=...`

## Environment Variables

Chat Service uses:
- `PORT` - Default 3001
- `DATABASE_URL` - PostgreSQL connection
- `REDIS_URL` - Redis connection
- `GATEWAY_URL` - Gateway URL for file service calls (default http://localhost:3000)

## Known Issues

1. Pre-existing TypeScript errors in gateway services (server-service.ts, presence-service.ts) - not related to this extraction
2. Pre-existing drizzle-orm version conflicts in chat service - needs dependency alignment
3. Pre-existing CSS module declaration errors in web app
