# Guide: Adding a New Service

Step-by-step instructions for creating a new backend service in the Commune monorepo.

## When to Create a Service

Create a new service when:

- The functionality is a distinct bounded context (e.g., notifications, analytics)
- It will have its own data models and business logic
- It needs independent scaling characteristics
- It will interact with external APIs or services

Don't create a service for:

- A single feature that fits within an existing service
- Simple CRUD operations (add to Gateway instead)
- Frontend-only features

## Prerequisites

- Understand the [monorepo structure](../adr/001-monorepo-structure.md)
- Review [service layer patterns](../concepts/service-layer.md)
- Familiarize with existing services: `services/chat/MODULE.md`

## Step-by-Step Guide

### 1. Create Service Directory

```bash
cd services/
mkdir my-service
cd my-service
```

### 2. Initialize Package

```bash
pnpm init
```

Edit `package.json`:

```json
{
  "name": "@commune/my-service",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "test": "vitest"
  },
  "dependencies": {
    "@commune/db": "workspace:*",
    "@commune/types": "workspace:*",
    "@commune/utils": "workspace:*",
    "hono": "^4.3.0"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "tsx": "^4.7.0",
    "typescript": "^5.3.0",
    "vitest": "^1.6.1"
  }
}
```

### 3. Create TypeScript Config

Create `tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "**/*.test.ts"]
}
```

### 4. Create Basic Service Structure

```bash
mkdir -p src/{handlers,lib}
```

Create `src/index.ts`:

```typescript
import { Hono } from "hono";
import { logger } from "hono/logger";

const app = new Hono();

// Middleware
app.use("*", logger());

// Health check
app.get("/health", (c) => c.json({ status: "ok" }));

// API routes
// app.route('/api', apiRoutes);

const PORT = process.env.PORT || 3002;

console.log(`My Service starting on port ${PORT}...`);

export default {
  port: PORT,
  fetch: app.fetch,
};
```

### 5. Create MODULE.md Documentation

Create `MODULE.md` (use `services/chat/MODULE.md` as template):

```markdown
# My Service

[Brief description of service purpose]

## Quick Start

\`\`\`bash
cd services/my-service
pnpm install
pnpm dev # Starts on :3002
\`\`\`

## Architecture

[Diagram showing how service fits in]

## API Endpoints

| Method | Path    | Description  |
| ------ | ------- | ------------ |
| GET    | /health | Health check |

## Environment Variables

\`\`\`bash
PORT=3002
DATABASE_URL=...
\`\`\`

## Related Docs

- [Feature Spec](../../docs/features/fXXX-feature-name.md)
```

### 6. Add to Turborepo

Edit root `turbo.json` to include your service:

```json
{
  "pipeline": {
    "dev": {
      "cache": false,
      "persistent": true
    },
    "@commune/my-service#dev": {
      "dependsOn": ["^build"],
      "cache": false
    }
  }
}
```

### 7. Update Root package.json Scripts

Edit root `package.json`:

```json
{
  "scripts": {
    "dev": "turbo run dev --parallel",
    "dev:my-service": "turbo run dev --filter=@commune/my-service"
  }
}
```

### 8. Add Gateway Integration

If Gateway needs to call your service, create a client in `apps/gateway/src/lib/`:

```typescript
// apps/gateway/src/lib/my-service-client.ts
const MY_SERVICE_URL = process.env.MY_SERVICE_URL || "http://localhost:3002";

export async function callMyService(endpoint: string, data: unknown) {
  const response = await fetch(`${MY_SERVICE_URL}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw new Error(`My service error: ${response.statusText}`);
  }

  return response.json();
}
```

### 9. Add Service Routes to Gateway

In `apps/gateway/src/index.ts`:

```typescript
import { myServiceRoutes } from "./routes/my-service-routes";

app.route("/api/v1/my-service", myServiceRoutes);
```

### 10. Add Database Tables (if needed)

If your service needs new tables:

1. Create migration in `packages/db/migrations/NNNN_my_service_tables.ts`
2. Update `packages/db/schema.ts`
3. Run `pnpm db:migrate`
4. Document tables in `docs/architecture/data-model/` (add to existing domain file or create new one)

### 11. Add Tests

Create `src/handlers/my-handler.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { myHandler } from "./my-handler";

describe("myHandler", () => {
  it("handles requests correctly", async () => {
    // Test implementation
  });
});
```

### 12. Add Environment Variables

Update `.env.example`:

```bash
# My Service
MY_SERVICE_URL=http://localhost:3002
```

### 13. Update Documentation

- Add entry to `docs/architecture/components/` with API contract (create a new file or add to existing)
- If using Redis pub/sub, document channels in `docs/concepts/event-types.md`
- Create feature spec in `docs/features/` if implementing a user-facing feature
- Create ADR if architectural decisions were made

## Rust Services (Advanced)

For Rust services (like `services/media`):

```bash
cargo init --name my-rust-service
```

Edit `Cargo.toml`:

```toml
[package]
name = "my-rust-service"
version = "0.1.0"
edition = "2021"

[dependencies]
tokio = { version = "1", features = ["full"] }
axum = "0.7"
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
```

## Checklist

Before considering your service complete:

- [ ] `MODULE.md` documentation created
- [ ] Health check endpoint (`/health`) implemented
- [ ] API contract documented in `docs/architecture/components/` (per-service file)
- [ ] Environment variables documented in `.env.example`
- [ ] Integration tests written
- [ ] Gateway integration added (if needed)
- [ ] Redis pub/sub channels documented (if used)
- [ ] Database migrations created and documented (if needed)
- [ ] Added to root `pnpm dev` script
- [ ] Service runs successfully with `pnpm dev:my-service`

## Common Patterns

### Internal API Authentication

Services called by Gateway don't need to re-authenticate users. Gateway passes `userId` in request body:

```typescript
// Gateway calls service
await myServiceClient.post('/internal/action', {
  userId: c.get('userId'),
  data: { ... }
});

// Service trusts Gateway (no internal auth needed)
app.post('/internal/action', async (c) => {
  const { userId, data } = await c.req.json();
  // Use userId directly
});
```

### Publishing Events to Redis

```typescript
import { getRedis } from "@commune/utils/redis";

const redis = getRedis();
await redis.publish(
  `server:${serverId}:my-events`,
  JSON.stringify({ type: "event:happened", data }),
);
```

## Game Plugin Lobby Integration

If your service is a game plugin (like Bomberman or Settlers), you can integrate with the generic **Plugin Lobby System** for lobby discovery and game joining.

### 1. Use Generic Lobby Types

Import the shared lobby types from `@commune/types`:

```typescript
import type { PluginLobbyInfo, PluginLobbyType } from "@commune/types";
```

The `PluginLobbyType` includes your game type (add your game to the type union in `packages/types/src/plugin/lobby.ts`):

```typescript
export type PluginLobbyType = "bomberman" | "settlers" | "your_game";
```

### 2. Implement Lobby Listing Endpoint

Add a method to your session manager to return open lobbies:

```typescript
// services/your-game/src/sessions/session-manager.ts

getOpenLobbiesForChannel(channelId: string): PluginLobbyInfo[] {
  return Array.from(this.games.values())
    .filter(
      (g) =>
        g.lobby.channelId === channelId &&
        g.lobby.status === 'waiting' &&
        g.lobby.players.length < g.lobby.settings.maxPlayers
    )
    .map((g) => {
      const host = g.lobby.players.find((p) => p.id === g.lobby.hostId);
      return {
        id: g.lobby.id,
        pluginType: 'your_game' as const,
        channelId: g.lobby.channelId,
        serverId: g.lobby.serverId,
        hostId: g.lobby.hostId,
        hostName: host?.username || 'Unknown',
        hostAvatarUrl: host?.avatarUrl || null,
        status: g.lobby.status,
        playerCount: g.lobby.players.length,
        maxPlayers: g.lobby.settings.maxPlayers,
        mapName: g.lobby.mapName,
        createdAt: g.lobby.createdAt,
      };
    });
}
```

Add the `/lobbies` endpoint to your internal routes:

```typescript
// services/your-game/src/routes/internal-routes.ts

internalRoutes.get("/channel/:channelId/lobbies", async (c) => {
  const channelId = c.req.param("channelId");
  const lobbies = sessionManager.getOpenLobbiesForChannel(channelId);
  return c.json({ ok: true, lobbies });
});
```

### 3. Register with Gateway

Add your game type to the `handlePluginListLobbies` handler in `apps/gateway/src/ws/game-handlers.ts`:

```typescript
switch (pluginType) {
  case "bomberman":
    serviceUrl = GAME_SERVICE_URL;
    break;
  case "settlers":
    serviceUrl = SETTLERS_SERVICE_URL;
    break;
  case "your_game":
    serviceUrl = YOUR_GAME_SERVICE_URL; // Add this case
    break;
}
```

### 4. Add Frontend Integration

Add the join dialog state to your frontend store:

```typescript
// apps/web/src/stores/your-game.ts

interface YourGameState {
  // ... existing state ...
  joinDialogOpen: boolean;
  joinDialogChannelId: string | null;

  // ... existing actions ...
  openJoinDialog: (channelId: string) => void;
  closeJoinDialog: () => void;
}
```

Use the reusable `GameJoinDialog` component:

```typescript
// In your game component
import { GameJoinDialog } from '../GameJoinDialog';

// Render when dialog is open
if (joinDialogOpen && joinDialogChannelId) {
  return (
    <GameJoinDialog
      open={joinDialogOpen}
      onClose={closeJoinDialog}
      pluginType="your_game"
      channelId={joinDialogChannelId}
      onJoinGame={handleJoinGame}
      onCreateGame={handleCreateGame}
      title="Your Game"
      icon={<span>🎮</span>}
      maxPlayersLabel="2-4 players"
    />
  );
}
```

### 5. Add Slash Command

Register the command in `apps/web/src/components/MessageComposer/MessageComposer.tsx`:

```typescript
const BUILTIN_COMMANDS: PluginCommand[] = [
  // ... existing commands ...
  {
    name: "yourgame",
    description: "Start a game in this channel",
    options: [],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
];

// Handle the command
if (command.name === "yourgame") {
  openYourGameJoinDialog(channelId);
  setSelectedCommand(null);
  textareaRef.current?.focus();
  return;
}
```

### Game Lobby Files Reference

| File                                      | Purpose                                     |
| ----------------------------------------- | ------------------------------------------- |
| `packages/types/src/plugin/lobby.ts`      | Generic lobby types                         |
| `apps/web/src/components/GameJoinDialog/` | Reusable join dialog component              |
| `apps/gateway/src/ws/game-handlers.ts`    | WebSocket handler for `plugin:list_lobbies` |
| `apps/gateway/src/ws/ws-validation.ts`    | Zod validation schema                       |

## Related Documentation

- [ADR-001: Monorepo Structure](../adr/001-monorepo-structure.md)
- [Service Layer Pattern](../concepts/service-layer.md)
- [Chat Service Example](../../services/chat/MODULE.md)
- [Architecture Overview](../architecture/OVERVIEW.md)
