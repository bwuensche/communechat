# Plugin Runtime Service

Sandboxed execution environment for third-party plugins.

## Overview

The Plugin Runtime provides:

- Secure plugin sandbox (V8 isolates)
- Plugin installation and lifecycle
- Permission enforcement
- Event routing to plugins

## Quick Start

```bash
cd services/plugins
pnpm install
pnpm dev    # Starts on :3003
```

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Gateway   │────▶│   Plugin    │────▶│  V8 Isolate │
│   (events)  │     │   Runtime   │     │  (sandbox)  │
└─────────────┘     └──────┬──────┘     └─────────────┘
                           │
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
       ┌─────────────┐           ┌─────────────┐
       │ PostgreSQL  │           │    Redis    │
       │ (registry)  │           │ (state/pub) │
       └─────────────┘           └─────────────┘
```

## API Endpoints

| Method | Path                           | Description              |
| ------ | ------------------------------ | ------------------------ |
| POST   | /plugins/install               | Install plugin to server |
| DELETE | /plugins/:id/servers/:serverId | Uninstall plugin         |
| GET    | /plugins/servers/:serverId     | List installed plugins   |
| POST   | /plugins/:id/execute           | Execute plugin handler   |

## Directory Structure

```
services/plugins/
├── MODULE.md           # This file
├── package.json
├── src/
│   ├── index.ts        # Entry point
│   ├── sandbox/        # V8 isolate management
│   │   ├── isolate.ts
│   │   └── api.ts      # Plugin API exposed to sandbox
│   ├── registry/       # Plugin installation
│   │   └── installer.ts
│   └── permissions/    # Permission checking
│       └── enforcer.ts
└── tests/
    └── sandbox.test.ts
```

## Key Patterns

### Plugin Sandbox

```typescript
// Plugins run in isolated V8 contexts
import ivm from "isolated-vm";

const isolate = new ivm.Isolate({ memoryLimit: 128 });
const context = await isolate.createContext();

// Expose limited API
await context.global.set(
  "commune",
  new ivm.Reference({
    sendMessage: async (channelId, content) => {
      /* ... */
    },
    storage: {
      /* ... */
    },
  }),
);

// Execute plugin code
await isolate.compileScript(pluginCode).run(context);
```

### Permission Model

```typescript
interface PluginPermissions {
  // Channel permissions
  readMessages: boolean;
  sendMessages: boolean;
  manageMessages: boolean;

  // Server permissions
  manageRoles: boolean;
  manageChannels: boolean;

  // User data
  readMemberList: boolean;
  readPresence: boolean;

  // Voice
  joinVoice: boolean;
}
```

### Event Routing

```typescript
// Events from Gateway are routed to relevant plugins
interface PluginEvent {
  type: 'message:new' | 'member:join' | 'voice:join' | ...;
  serverId: string;
  data: unknown;
}

// Only plugins with matching permissions receive events
async function routeEvent(event: PluginEvent) {
  const plugins = await getInstalledPlugins(event.serverId);
  for (const plugin of plugins) {
    if (hasPermission(plugin, event.type)) {
      await executePlugin(plugin.id, event);
    }
  }
}
```

## Environment Variables

```bash
PORT=3003
DATABASE_URL=postgres://commune:commune@localhost:5433/commune
REDIS_URL=redis://localhost:6379
```

## Security Considerations

- Plugins run in isolated V8 contexts (no direct Node.js access)
- Memory limited to 128MB per plugin
- CPU time limited per execution
- Network access is proxied and logged
- File system access is disabled

## Related Docs

- [Plugin API](../../docs/architecture/components/plugins.md)
- Plugin Sandbox Concept (docs/concepts/plugin-sandbox.md - to be created)
- [F020: Plugin Sandbox Runtime](../../docs/features/) (coming soon)
