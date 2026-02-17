# Plugin Runtime (services/plugins) {#plugins}

**Status**: Partial (F021a-f complete, F021g pending)
**Port**: 3003
**Runtime**: Bun
**Dependencies**: PostgreSQL (plugin registry, installations, storage), QuickJS WASM (sandbox execution), Redis (event pub/sub)

### Features Implemented

- **F021a**: Plugin Database Schema - Registry, installations, key-value storage
- **F021b**: Plugin Registry Backend - Install/uninstall, config management
- **F021c**: Plugin Storage System - 1MB quota per plugin per server
- **F021d**: V8 Isolate Sandbox - QuickJS WebAssembly sandbox with resource limits
- **F021e**: Plugin Event Routing - Route server events to plugins based on permissions
- **F021f**: Plugin UI Registration - Slash commands, UI panels, interactive panel actions

### Internal API

**Plugin Registry Routes**:

```typescript
// Public endpoints (no auth)
GET    /plugins
  query: { category?, search?, limit?, offset? }
  → { ok: boolean; value: { plugins: Plugin[]; total: number } }

GET    /plugins/:pluginId
  → { ok: boolean; value: Plugin }

// Admin endpoints (require ADMINISTRATOR permission)
POST   /plugins/:pluginId/install
  body: { serverId: string; userId: string; config?: Record<string, unknown> }
  → { ok: boolean; value: InstalledPlugin }

DELETE /plugins/:pluginId/servers/:serverId
  body: { userId: string }
  → { ok: boolean; value: { pluginId: string; serverId: string } }

PATCH  /plugins/:pluginId/servers/:serverId
  body: { userId: string; enabled?: boolean; config?: Record<string, unknown> }
  → { ok: boolean; value: InstalledPlugin }

// List endpoints (require server membership)
GET    /plugins/servers/:serverId
  query: { userId: string }
  → { ok: boolean; value: InstalledPlugin[] }

GET    /plugins/servers/:serverId/plugins/:pluginId
  query: { userId: string }
  → { ok: boolean; value: InstalledPlugin }
```

**Plugin Storage Routes**:

```typescript
// All endpoints require server membership
// Write ops require plugin to have 'useStorage' permission

GET    /installed/:installedPluginId/storage
  query: { userId: string; prefix?: string }
  → { ok: boolean; value: string[] }

GET    /installed/:installedPluginId/storage/usage
  → { ok: boolean; value: { usedBytes: number; quotaBytes: number; percentUsed: number } }

GET    /installed/:installedPluginId/storage/all
  query: { userId: string }
  → { ok: boolean; value: StorageEntry[] }

GET    /installed/:installedPluginId/storage/:key
  query: { userId: string }
  → { ok: boolean; value: StorageEntry }

PUT    /installed/:installedPluginId/storage/:key
  body: { userId: string; value: unknown }
  → { ok: boolean; value: StorageEntry }

DELETE /installed/:installedPluginId/storage/:key
  body: { userId: string }
  → { ok: boolean; value: { key: string } }
```

**UI Routes** (internal, F021f):

```typescript
GET    /ui/commands/:serverId
  → { ok: boolean; data: { serverId: string; commands: PluginCommand[] } }

GET    /ui/panels/:serverId
  → { ok: boolean; data: { serverId: string; panels: PluginPanel[] } }

POST   /ui/commands/:installedPluginId/:commandName/execute
  body: { args: Record<string, unknown> }
  → { ok: boolean; data: { commandName: string; result: unknown; executionTimeMs: number } }

POST   /ui/panels/:installedPluginId/:panelId/render
  body: { data?: Record<string, unknown> }
  → { ok: boolean; data: { panelId: string; html: string; executionTimeMs: number } }

POST   /ui/panels/:installedPluginId/:panelId/action
  body: { action: string; data?: Record<string, string> }
  → { ok: boolean; data: { panelId: string; html: string; executionTimeMs: number } }

POST   /ui/panels/:installedPluginId/:panelId/show
  body: { data?: Record<string, unknown> }
  → { ok: boolean; data: { panelId: string; broadcast: boolean } }
  // Publishes plugin:show_panel event to Redis. Rate limited: 30/60s per plugin.
```

**Sandbox Control Routes** (internal):

```typescript
POST   /sandbox/:installedPluginId/init
  → { ok: boolean; value: IsolateInstance }

POST   /sandbox/:installedPluginId/execute
  body: { handlerName: string; args: unknown[] }
  → { ok: boolean; value: ExecutionResult }

POST   /sandbox/:installedPluginId/eval
  body: { code: string }
  → { ok: boolean; value: ExecutionResult }

POST   /sandbox/:installedPluginId/shutdown
  → { ok: boolean; value: { installedPluginId: string } }

POST   /sandbox/:installedPluginId/restart
  → { ok: boolean; value: IsolateInstance }

GET    /sandbox/:installedPluginId/status
  → { ok: boolean; value: IsolateInstance }

GET    /sandbox/all
  → { ok: boolean; value: { sandboxes: IsolateInstance[]; count: number } }
```

**Event Routing Routes** (internal, F021e):

```typescript
GET    /events/stats
  → { ok: boolean; data: { serverCount: number; pluginCount: number; servers: Array<{ serverId: string; pluginCount: number }> } }

GET    /events/handlers/:installedPluginId
  → { ok: boolean; data: { installedPluginId: string; handlers: Record<EventType, string[]> } }

POST   /events/test/:installedPluginId
  body: { eventType: string; eventData: unknown }
  → { ok: boolean; data: { eventType: string; handlerCount: number; results: Array<{ handler: string; ok: boolean; error?: string }> } }
```

### PluginAPI (exposed to sandboxed plugins)

Plugins execute in isolated QuickJS WebAssembly sandboxes with the `Commune` global API:

```typescript
// Available inside plugin sandbox via globalThis.Commune
interface Commune {
  // Storage (requires 'useStorage' permission)
  storage: {
    get(key: string): Promise<unknown | null>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    listKeys(prefix?: string): Promise<string[]>;
  };

  // Safe console replacement (always available)
  log: {
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
    debug(...args: unknown[]): void;
  };

  // Read-only context (always available)
  context: {
    readonly pluginId: string;
    readonly serverId: string;
    readonly installedPluginId: string;
  };

  // Event handlers (F021e) - permission-based
  on(
    eventType: PluginEventType,
    handler: (event: unknown) => void | Promise<void>,
  ): void;
  off(
    eventType: PluginEventType,
    handler: (event: unknown) => void | Promise<void>,
  ): void;

  // UI Registration (F021f)
  registerCommand(command: {
    name: string;
    description: string;
    options?: CommandOption[];
    handler: (args: Record<string, unknown>) => unknown | Promise<unknown>;
  }): void;
  unregisterCommand(name: string): void;
  registerPanel(panel: {
    id: string;
    title: string;
    icon?: string;
    position: "sidebar" | "modal" | "channel-header";
    render: () => string | Promise<string>;
    onAction?: (
      action: string,
      data: Record<string, string>,
    ) => string | void | Promise<string | void>;
  }): void;
  unregisterPanel(id: string): void;
}

// Event types and required permissions
type PluginEventType =
  | "message:new" // requires 'readMessages'
  | "message:updated" // requires 'readMessages'
  | "message:deleted" // requires 'readMessages'
  | "member:join" // requires 'readMemberList'
  | "member:leave" // requires 'readMemberList'
  | "voice:join" // requires 'joinVoice'
  | "voice:leave"; // requires 'joinVoice'
```

**Example Plugin**:

```javascript
// Plugin code loaded from plugins.entryPoint URL

// Register event handler (F021e)
Commune.on("message:new", async (event) => {
  Commune.log.info("New message received:", event.message.content);

  // Store message count (requires 'useStorage' permission)
  const count = (await Commune.storage.get("messageCount")) || 0;
  await Commune.storage.set("messageCount", count + 1);
});

// Track member joins (requires 'readMemberList' permission)
Commune.on("member:join", (event) => {
  Commune.log.info("Member joined:", event.member.username);
});
```

### Resource Limits

| Resource       | Limit                 | Enforcement     |
| -------------- | --------------------- | --------------- |
| Memory         | 128MB per isolate     | QuickJS runtime |
| CPU time       | 5s per handler        | QuickJS timeout |
| Code size      | 1MB max               | Plugin loader   |
| Storage        | 1MB per plugin/server | Storage service |
| Crash recovery | 3 attempts            | Isolate manager |

### Security Model

**Sandboxed plugins CANNOT access**:

- Node.js/Bun APIs (fs, net, http, child_process)
- Global scope (process, require, \_\_dirname)
- Environment variables
- Other plugins' memory
- External network requests

**Sandboxed plugins CAN access**:

- `Commune.storage.*` (if `useStorage` permission granted)
- `Commune.log.*` (safe console with plugin prefix)
- `Commune.context` (read-only plugin info)
- `Commune.on/off` (event handlers, permission-based - F021e)
- `Commune.registerCommand/registerPanel` (slash commands, UI panels - F021f)
- Panel `onAction` handler (interactive `data-action` elements - F021f)

### Sandbox Lifecycle

1. **Initialize**: On plugin install (if enabled) or enable toggle
2. **Execute**: Run handlers with CPU/memory limits
3. **Crash Recovery**: Auto-restart up to 3 times
4. **Disable**: After 3 crashes or admin action
5. **Shutdown**: On plugin uninstall, disable, or service shutdown

### Event Routing (F021e)

Plugin service subscribes to Redis pub/sub channels for servers with active plugins:

- Channel format: `server:{serverId}:messages`
- Only subscribes when server has enabled plugins (efficient)
- Events filtered by plugin permissions before delivery

**Permission-to-Event Mapping**:
| Permission | Events Received |
|------------|-----------------|
| `readMessages` | `message:new`, `message:updated`, `message:deleted` |
| `readMemberList` | `member:join`, `member:leave` |
| `joinVoice` | `voice:join`, `voice:leave` |

**Event Queuing**: When a plugin is busy processing, events are queued (max 100, 10s TTL)

### Implementation Notes

- Uses QuickJS (not V8 `isolated-vm`) due to Bun using JavaScriptCore
- Storage operations from plugins use special `__PLUGIN_SYSTEM__` user to bypass membership checks
- Plugin code fetched from `plugins.entryPoint` URL with 10s timeout
- Sandboxes auto-initialize on service startup for enabled plugins
- Graceful shutdown disposes all sandboxes on SIGTERM/SIGINT
