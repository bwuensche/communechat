# F021: Plugin Sandbox Runtime

> Secure extensibility framework enabling third-party plugins to run in isolated sandboxes with permission-based access to platform features.

**Status**: ✅ Done (F021a-F021f) | 📋 Ready (F021g)
**Size**: L (Large - 7 subfeatures)
**Dependencies**: F004 (Real-time Messaging)
**Priority**: P2

---

## Overview

The Plugin System provides a secure, extensible architecture for running third-party code within Commune servers. Plugins can register slash commands, UI panels, and respond to server events—all within a sandboxed V8 isolate with resource limits and permission controls.

### Feature Hierarchy

| ID    | Name                    | Status   | Size | Description                                         |
| ----- | ----------------------- | -------- | ---- | --------------------------------------------------- |
| F021a | Plugin Database Schema  | ✅ Done  | S    | Database tables for plugins, installations, storage |
| F021b | Plugin Registry Backend | ✅ Done  | M    | REST API for plugin management                      |
| F021c | Plugin Storage System   | ✅ Done  | S    | Key-value storage with 1MB quota                    |
| F021d | V8 Isolate Sandbox      | ✅ Done  | L    | QuickJS WebAssembly sandbox runtime                 |
| F021e | Plugin Event Routing    | ✅ Done  | M    | Permission-based event delivery                     |
| F021f | Plugin UI Registration  | ✅ Done  | M    | Slash commands and UI panels                        |
| F021g | Plugin Management UI    | 📋 Ready | M    | Server Settings plugin tab                          |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      Gateway (Port 3000)                    │
│  Auth middleware, public API routing                        │
└──────┬─────────────────────────────────────────────────────┘
       │
       ├── /api/v1/plugins/*           → Plugin Registry (F021b)
       ├── /api/v1/servers/:id/plugins → Installed Plugins
       ├── /api/v1/.../storage/*       → Plugin Storage (F021c)
       └── /api/v1/.../commands/*      → UI Commands (F021f)
               │
               ▼
┌─────────────────────────────────────────────────────────────┐
│               Plugin Service (Port 3003)                    │
│  services/plugins/                                          │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │ Registry    │  │ Storage     │  │ Event       │         │
│  │ Service     │  │ Service     │  │ Router      │         │
│  │ (F021b)     │  │ (F021c)     │  │ (F021e)     │         │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘         │
│         │                │                │                 │
│         └────────────────┼────────────────┘                 │
│                          │                                  │
│                ┌─────────▼─────────┐                       │
│                │  Sandbox Service  │                       │
│                │  (F021d)          │                       │
│                └─────────┬─────────┘                       │
│                          │                                  │
│                ┌─────────▼─────────┐                       │
│                │  QuickJS Isolates │                       │
│                │  128MB / 5s limit │                       │
│                └───────────────────┘                       │
└─────────────────────────────────────────────────────────────┘
       │                          │
       ▼                          ▼
┌─────────────┐            ┌─────────────┐
│ PostgreSQL  │            │ Redis       │
│ - plugins   │            │ - Pub/Sub   │
│ - installed │            │ - Events    │
│ - storage   │            │             │
│ - commands  │            │             │
└─────────────┘            └─────────────┘
```

---

## F021a: Plugin Database Schema

### Tables

#### `plugins` - Marketplace Catalog

```sql
CREATE TABLE plugins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(64) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  version VARCHAR(32) NOT NULL,
  author VARCHAR(64) NOT NULL,
  icon_url TEXT,
  permissions JSONB NOT NULL,        -- ["readMessages", "useStorage", ...]
  entry_point TEXT NOT NULL UNIQUE,  -- URL to plugin JavaScript bundle
  category VARCHAR(32) NOT NULL,     -- moderation|fun|utilities|integrations|productivity
  download_count INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_plugins_name ON plugins(name);
CREATE INDEX idx_plugins_category ON plugins(category);
CREATE INDEX idx_plugins_download_count ON plugins(download_count DESC);
```

#### `installed_plugins` - Per-Server Installations

```sql
CREATE TABLE installed_plugins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plugin_id UUID REFERENCES plugins(id) ON DELETE CASCADE,
  server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
  enabled BOOLEAN DEFAULT true,
  config JSONB DEFAULT '{}',
  installed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  installed_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(plugin_id, server_id)
);

-- Indexes
CREATE INDEX idx_installed_plugins_server ON installed_plugins(server_id);
CREATE INDEX idx_installed_plugins_plugin ON installed_plugins(plugin_id);
CREATE INDEX idx_installed_plugins_enabled ON installed_plugins(server_id, enabled);
```

#### `plugin_storage` - Key-Value Storage

```sql
CREATE TABLE plugin_storage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installed_plugin_id UUID REFERENCES installed_plugins(id) ON DELETE CASCADE,
  key VARCHAR(255) NOT NULL,
  value JSONB NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(installed_plugin_id, key)
);

CREATE INDEX idx_plugin_storage_installed ON plugin_storage(installed_plugin_id);
```

#### `plugin_commands` - Persisted Slash Command Metadata

```sql
CREATE TABLE plugin_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installed_plugin_id UUID REFERENCES installed_plugins(id) ON DELETE CASCADE,
  server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
  name VARCHAR(32) NOT NULL,
  description VARCHAR(100) NOT NULL DEFAULT '',
  options JSONB NOT NULL DEFAULT '[]',   -- [{name, description, type, required}]
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(installed_plugin_id, name)
);

CREATE INDEX idx_plugin_commands_server ON plugin_commands(server_id);
CREATE INDEX idx_plugin_commands_installed ON plugin_commands(installed_plugin_id);
```

### Permission Types

```typescript
type PluginPermissionKey =
  | "readMessages" // Receive message:new/updated/deleted events
  | "sendMessages" // Call sendMessage API
  | "manageMessages" // Edit/delete any message
  | "manageRoles" // Create/update roles
  | "manageChannels" // Create/update channels
  | "readMemberList" // Receive member:join/leave events
  | "readPresence" // Receive presence updates
  | "joinVoice" // Receive voice:join/leave events
  | "useStorage"; // Read/write plugin_storage
```

### Files

- [packages/db/migrations/0007_add_plugins.sql](../../packages/db/migrations/0007_add_plugins.sql)
- [packages/db/src/schema.ts](../../packages/db/src/schema.ts) (lines 560-672)
- [packages/types/src/plugins/index.ts](../../packages/types/src/plugins/index.ts)

---

## F021b: Plugin Registry Backend

### API Endpoints

| Method | Path                                                  | Auth          | Description                          |
| ------ | ----------------------------------------------------- | ------------- | ------------------------------------ |
| GET    | `/api/v1/plugins`                                     | None          | List plugins (paginated, filterable) |
| GET    | `/api/v1/plugins/:id`                                 | None          | Get plugin details                   |
| POST   | `/api/v1/servers/:serverId/plugins/:pluginId/install` | ADMINISTRATOR | Install plugin                       |
| DELETE | `/api/v1/servers/:serverId/plugins/:pluginId`         | ADMINISTRATOR | Uninstall plugin                     |
| PATCH  | `/api/v1/servers/:serverId/plugins/:pluginId`         | ADMINISTRATOR | Update config/enabled                |
| GET    | `/api/v1/servers/:serverId/plugins`                   | Member        | List installed plugins               |

### Request/Response Examples

**List Plugins**

```http
GET /api/v1/plugins?category=utilities&limit=20&offset=0
```

```json
{
  "plugins": [
    {
      "id": "uuid",
      "name": "Task Tracker",
      "description": "Track tasks with /task commands",
      "version": "1.0.0",
      "author": "Commune Team",
      "iconUrl": "https://...",
      "permissions": ["readMessages", "useStorage"],
      "category": "productivity",
      "downloadCount": 1250,
      "createdAt": "2026-01-10T00:00:00Z"
    }
  ],
  "total": 45,
  "hasMore": true
}
```

**Install Plugin**

```http
POST /api/v1/servers/abc123/plugins/def456/install
Content-Type: application/json

{
  "config": {
    "welcomeMessage": "Welcome to the server!"
  }
}
```

```json
{
  "installation": {
    "id": "uuid",
    "pluginId": "def456",
    "serverId": "abc123",
    "enabled": true,
    "config": { "welcomeMessage": "Welcome to the server!" },
    "installedBy": "user-uuid",
    "installedAt": "2026-01-15T10:00:00Z"
  }
}
```

### Error Codes

| Code                       | HTTP | Description                        |
| -------------------------- | ---- | ---------------------------------- |
| `PLUGIN_NOT_FOUND`         | 404  | Plugin ID doesn't exist            |
| `SERVER_NOT_FOUND`         | 404  | Server ID doesn't exist            |
| `PLUGIN_ALREADY_INSTALLED` | 409  | Plugin already installed on server |
| `PLUGIN_NOT_INSTALLED`     | 404  | Plugin not installed on server     |
| `NOT_MEMBER`               | 403  | User not a server member           |
| `PERMISSION_DENIED`        | 403  | Requires ADMINISTRATOR role        |
| `INVALID_INPUT`            | 400  | Invalid request body               |

### Files

- [services/plugins/src/services/plugin-service.ts](../../services/plugins/src/services/plugin-service.ts)
- [services/plugins/src/routes/plugin-routes.ts](../../services/plugins/src/routes/plugin-routes.ts)
- [apps/gateway/src/routes/plugin-routes.ts](../../apps/gateway/src/routes/plugin-routes.ts)
- [apps/gateway/src/lib/plugin-client.ts](../../apps/gateway/src/lib/plugin-client.ts)

---

## F021c: Plugin Storage System

### Features

- **Scope**: Isolated per plugin installation (installedPluginId)
- **Quota**: 20MB (20,971,520 bytes) per plugin per server
- **Permission**: Requires `useStorage` permission for write/delete
- **Data Format**: JSON-serializable values (JSONB)

### API Endpoints

| Method | Path                        | Description        |
| ------ | --------------------------- | ------------------ |
| GET    | `/api/v1/.../storage`       | List storage keys  |
| GET    | `/api/v1/.../storage/:key`  | Get value          |
| PUT    | `/api/v1/.../storage/:key`  | Set value (upsert) |
| DELETE | `/api/v1/.../storage/:key`  | Delete value       |
| GET    | `/api/v1/.../storage/usage` | Get quota usage    |

Full path: `/api/v1/servers/:serverId/plugins/:pluginId/storage`

### Usage Example

```typescript
// From within plugin sandbox
await Commune.storage.set("user_preferences", {
  theme: "dark",
  notifications: true,
});
const prefs = await Commune.storage.get("user_preferences");
// { theme: 'dark', notifications: true }

const keys = await Commune.storage.listKeys("user_");
// ['user_preferences', 'user_stats', ...]

await Commune.storage.delete("user_preferences");
```

### Quota Response

```json
{
  "usedBytes": 524288,
  "quotaBytes": 20971520,
  "percentUsed": 50.0
}
```

### Error: Quota Exceeded

```json
{
  "ok": false,
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "Storage quota exceeded (20971520 bytes)"
  }
}
```

HTTP Status: 507 Insufficient Storage

### Files

- [services/plugins/src/services/storage-service.ts](../../services/plugins/src/services/storage-service.ts)
- [services/plugins/src/routes/storage-routes.ts](../../services/plugins/src/routes/storage-routes.ts)
- [apps/gateway/src/routes/plugin-storage-routes.ts](../../apps/gateway/src/routes/plugin-storage-routes.ts)

---

## F021d: V8 Isolate Sandbox

### Implementation

Uses **QuickJS WebAssembly** via `@sebastianwessel/quickjs` (not `isolated-vm` due to Bun incompatibility).

### Resource Limits

| Resource  | Limit            | Enforced By     |
| --------- | ---------------- | --------------- |
| Memory    | 128 MB           | QuickJS config  |
| CPU Time  | 5 seconds        | Handler timeout |
| Code Size | 5 MB             | Validation      |
| Storage   | 20 MB per server | Quota check     |
| Restarts  | 3 max            | Crash recovery  |

### Security Model

| Allowed                            | Blocked                         |
| ---------------------------------- | ------------------------------- |
| `Commune.storage.*`                | Node.js APIs (fs, net, http)    |
| `Commune.log.*`                    | Global scope (process, require) |
| `Commune.context` (read-only)      | Environment variables           |
| `Commune.on/off` (events)          | eval(), Function constructor    |
| `Commune.registerCommand/Panel`    | Dynamic imports                 |
| `Commune.showPanel` (rate-limited) | —                               |

### Plugin API (Exposed to Sandbox)

```typescript
// Storage (requires useStorage permission)
Commune.storage.get<T>(key: string): Promise<T | null>
Commune.storage.set<T>(key: string, value: T): Promise<void>
Commune.storage.delete(key: string): Promise<void>
Commune.storage.listKeys(prefix?: string): Promise<string[]>

// Logging (safe console replacement)
Commune.log.info(message: string): void
Commune.log.warn(message: string): void
Commune.log.error(message: string): void
Commune.log.debug(message: string): void

// Context (read-only)
Commune.context.pluginId: string
Commune.context.serverId: string
Commune.context.installedPluginId: string

// Events (F021e)
Commune.on(eventType: PluginEventType, handler: Function): void
Commune.off(eventType: PluginEventType, handler: Function): void

// UI Registration (F021f)
Commune.registerCommand(command: PluginCommand): void
Commune.registerPanel(panel: PluginPanel): void
Commune.showPanel(panelId: string, data?: Record<string, unknown>): Promise<void>  // Broadcast panel to all users
```

### Sandbox Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Initializing: Install Plugin
    Initializing --> Ready: Code Validated
    Initializing --> Failed: Validation Error
    Ready --> Executing: Handler Called
    Executing --> Ready: Handler Complete
    Executing --> Crashed: Error/Timeout
    Crashed --> Initializing: Restart (max 3)
    Crashed --> Disabled: Max Restarts
    Ready --> Disposed: Uninstall
    Disabled --> [*]
    Disposed --> [*]
```

### Code Validation

Blocked patterns (security):

- `eval(` - Dynamic code execution
- `new Function(` - Function constructor
- `require(` - CommonJS imports
- `import(` - Dynamic imports from URLs

### Files

- [services/plugins/src/lib/sandbox/isolate-manager.ts](../../services/plugins/src/lib/sandbox/isolate-manager.ts)
- [services/plugins/src/lib/sandbox/plugin-api-bridge.ts](../../services/plugins/src/lib/sandbox/plugin-api-bridge.ts)
- [services/plugins/src/lib/sandbox/plugin-loader.ts](../../services/plugins/src/lib/sandbox/plugin-loader.ts)
- [services/plugins/src/lib/sandbox/types.ts](../../services/plugins/src/lib/sandbox/types.ts)
- [services/plugins/src/services/sandbox-service.ts](../../services/plugins/src/services/sandbox-service.ts)

---

## F021e: Plugin Event Routing

### Permission-to-Event Mapping

| Permission       | Events Delivered                                    |
| ---------------- | --------------------------------------------------- |
| `readMessages`   | `message:new`, `message:updated`, `message:deleted` |
| `readMemberList` | `member:join`, `member:leave`                       |
| `joinVoice`      | `voice:join`, `voice:leave`                         |

### Event Flow

```mermaid
sequenceDiagram
    participant Chat as Chat Service
    participant Redis as Redis Pub/Sub
    participant Router as Event Router
    participant Sandbox as Plugin Sandbox

    Chat->>Redis: Publish message:new
    Redis->>Router: Deliver to subscribers
    Router->>Router: Check plugin permissions
    alt Has readMessages
        Router->>Sandbox: Execute handler
        Sandbox-->>Router: Handler result
    else No permission
        Router->>Router: Skip plugin
    end
```

### Plugin Event Handler

```typescript
// Register handler in plugin code
Commune.on("message:new", async (event) => {
  const { message, channel, server } = event;

  if (message.content.startsWith("!hello")) {
    Commune.log.info(`Greeting from ${message.author.username}`);
  }
});

// Unregister handler
Commune.off("message:new", handler);
```

### Event Payload Structure

```typescript
interface MessageEvent {
  type: "message:new" | "message:updated" | "message:deleted";
  message: {
    id: string;
    content: string;
    authorId: string;
    channelId: string;
    createdAt: string;
  };
  channel: { id: string; name: string };
  server: { id: string; name: string };
}

interface MemberEvent {
  type: "member:join" | "member:leave";
  member: { id: string; username: string };
  server: { id: string; name: string };
}

interface VoiceEvent {
  type: "voice:join" | "voice:leave";
  user: { id: string; username: string };
  channel: { id: string; name: string };
}
```

### Files

- [services/plugins/src/services/event-router.ts](../../services/plugins/src/services/event-router.ts)
- [services/plugins/src/routes/event-routes.ts](../../services/plugins/src/routes/event-routes.ts)
- [docs/plans/F021e-plugin-event-routing.md](../../docs/plans/F021e-plugin-event-routing.md)

---

## F021f: Plugin UI Registration

### Slash Commands

**Persistence**: Command metadata (name, description, options) is persisted to the `plugin_commands` DB table on sandbox init/restart and deleted on shutdown. Listing endpoints (`GET /ui/commands/...`) read from DB, so commands survive service restarts. Execution still goes through the in-memory sandbox.

**Registration**

```typescript
Commune.registerCommand({
  name: "remind",
  description: "Set a reminder",
  options: [
    {
      name: "time",
      type: "string",
      required: true,
      description: 'When (e.g., "5m", "1h")',
    },
    {
      name: "message",
      type: "string",
      required: true,
      description: "Reminder text",
    },
  ],
  handler: async (args) => {
    await Commune.storage.set(`reminder_${Date.now()}`, {
      time: args.time,
      message: args.message,
      createdAt: new Date().toISOString(),
    });
    return { success: true, message: `Reminder set for ${args.time}` };
  },
});
```

**Option Types**

- `string` - Text input
- `number` - Numeric input
- `boolean` - Checkbox
- `user` - User picker (future)
- `channel` - Channel picker (future)

**API Endpoints**
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/servers/:id/plugins/commands` | List all commands |
| POST | `/api/v1/servers/:id/plugins/commands/:name/execute` | Execute command |

### UI Panels

**Registration**

```typescript
Commune.registerPanel({
  id: "tasks",
  title: "Task List",
  icon: "check-square",
  position: "sidebar", // 'sidebar' | 'modal' | 'channel-header'
  render: async () => {
    const tab = (await Commune.storage.get("activeTab")) || "pending";
    const tasks = (await Commune.storage.get("tasks")) || [];
    const filtered = tasks.filter((t) => t.status === tab);
    return `
      <div>
        <button data-action="switch-tab" data-tab="pending">Pending</button>
        <button data-action="switch-tab" data-tab="done">Done</button>
        ${filtered.map((t) => `<div data-action="toggle" data-id="${t.id}">${t.title}</div>`).join("")}
      </div>
    `;
  },
  onAction: async (action, data) => {
    if (action === "switch-tab") {
      await Commune.storage.set("activeTab", data.tab);
    }
    if (action === "toggle") {
      // Toggle task status...
    }
    // Return HTML string to skip separate render() call,
    // or return undefined to trigger automatic re-render
  },
});
```

**Panel Positions**
| Position | Behavior |
|----------|----------|
| `sidebar` | 320px slide-in panel on right |
| `modal` | 80vw × 70vh modal with maximize/restore toggle (iframe content fills container) |
| `channel-header` | Button in channel header area with 360×480px dropdown panel |

**Channel-Header Panels**

Plugins can register panels with `position: "channel-header"` to add buttons to the channel header bar. Clicking a button opens a dropdown panel anchored below it.

- Max 3 channel-header panels per plugin (enforced in `isolate-manager.ts`)
- Max 5 plugin buttons visible; overflow panels go into a "more" dropdown
- Buttons use `--color-info-*` (blue) with dashed border to distinguish from system buttons
- A vertical separator divides system buttons from plugin buttons
- Only one dropdown can be open at a time; click-outside or Escape closes it
- Dropdown reuses `PluginPanelContent` for HTML rendering (DOMPurify / sandboxed iframe)
- `Commune.showPanel()` works for channel-header panels (toggles the dropdown open)

**Panel Actions (Interactive Elements)**

Plugin HTML can include `data-action` attributes to make elements interactive. When a user clicks an element with `data-action`, the frontend collects the action name and all other `data-*` attributes as a key-value payload, sends them to the backend, and re-renders with the returned HTML.

Flow: `<div data-action="openMap" data-id="abc" data-type="map">` → click → `onAction("openMap", { id: "abc", type: "map" })` → returns new HTML → panel re-renders.

- No JavaScript executes in the browser from plugin HTML (DOMPurify strips all `on*` handlers)
- Actions are string identifiers + string data — no code injection possible
- Action handlers execute in the existing QuickJS sandbox (memory-limited, CPU-limited)
- Elements with `data-action` automatically get `cursor: pointer` and a hover effect

**API Endpoints**
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/servers/:id/plugins/panels` | List all panels |
| POST | `/api/v1/servers/:id/plugins/panels/:panelId/render` | Render panel HTML |
| POST | `/api/v1/servers/:id/plugins/panels/:panelId/action` | Execute panel action |

**HTML Rendering Modes**

Panel content is rendered in one of two modes depending on whether it is a full HTML document or a fragment:

| Content Type       | Detection                                          | Rendering                                 | JS Execution                                              |
| ------------------ | -------------------------------------------------- | ----------------------------------------- | --------------------------------------------------------- |
| Full HTML document | Starts with `<!DOCTYPE`, `<html>`, or `<html ...>` | `<iframe srcdoc sandbox="allow-scripts">` | Yes (sandboxed — no parent DOM, cookies, or localStorage) |
| HTML fragment      | Everything else                                    | `dangerouslySetInnerHTML` with DOMPurify  | No                                                        |

**Full-document iframe rendering:**

- A bridge script is injected before `</body>` to handle `data-action` clicks via `postMessage` and auto-resize via `ResizeObserver`
- Iframe height auto-adjusts (fallback polling for 10s, capped at 10000px, default 200px)
- Useful for plugins that need JavaScript execution (e.g., map integrations with Leaflet)

**Fragment HTML sanitization (DOMPurify):**

- Script tags removed
- Event handlers stripped (onclick, etc.)
- Safe subset of HTML allowed; `data-*` attributes survive sanitization
- Inline `style` attributes allowed (CSS sanitized for dangerous patterns like `expression()`, `javascript:`, `-moz-binding`, `@import`, `data:` URIs)
- `<style>` blocks remain forbidden (only inline styles permitted)

**Real-Time Panel Refresh**

When plugin storage is written via the REST API, a `plugin:storage:updated` WebSocket event is broadcast to the server. The frontend plugin store debounces re-renders (500ms) for visible panels and invalidates cached content for non-visible panels.

**Broadcasting Panels to All Users (`showPanel`)**

Plugins can call `Commune.showPanel(panelId, data?)` to open a registered panel for **all** connected users in the server. This publishes a `plugin:show_panel` event via Redis pub/sub to the `server:{serverId}:messages` channel, which the gateway broadcasts to all WebSocket clients.

- Only works for panels already registered via `registerPanel()`
- Rate limited: max 30 calls per 60 seconds per installed plugin (silently rejected if exceeded; enforced in `isolate-manager.ts`)
- Modal panels are opened via `openModalPanel()`; sidebar panels are toggled visible if not already showing; channel-header panels toggle their dropdown open
- If the receiving client hasn't fetched the panel list yet, it fetches panels first then opens
- Optional `data` parameter is passed as the first argument to the panel's `render(data)` function

```typescript
// Example: show a panel to all users from a command handler
Commune.registerCommand({
  name: "show-dashboard",
  description: "Show the dashboard to everyone",
  handler: async () => {
    await Commune.showPanel("dashboard");
    return { message: "Dashboard shown to all users" };
  },
});

// Example: show a panel with contextual data
Commune.registerPanel({
  id: "game-board",
  title: "Game Board",
  position: "modal",
  render: (data) => {
    const gameId = data?.gameId || "default";
    return `<div>Game: ${gameId}</div>`;
  },
});
await Commune.showPanel("game-board", { gameId: "abc-123" });
```

### Frontend Components

| Component                                                                                                  | Purpose                                                |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [CommandAutocomplete](../../apps/web/src/components/CommandAutocomplete/CommandAutocomplete.tsx)           | `/command` dropdown in message composer                |
| [PluginSidebarPanel](../../apps/web/src/components/PluginSidebarPanel/PluginSidebarPanel.tsx)              | Sidebar panel renderer                                 |
| [PluginModalPanel](../../apps/web/src/components/PluginModalPanel/PluginModalPanel.tsx)                    | Modal panel renderer                                   |
| [ChannelHeaderPluginButtons](../../apps/web/src/components/ChannelHeader/ChannelHeaderPluginButtons.tsx)   | Channel-header button bar with overflow                |
| [ChannelHeaderPluginDropdown](../../apps/web/src/components/ChannelHeader/ChannelHeaderPluginDropdown.tsx) | Dropdown panel for channel-header buttons              |
| [PluginPanelContent](../../apps/web/src/components/PluginPanelContent/PluginPanelContent.tsx)              | Shared renderer (iframe for docs, DOMPurify for frags) |
| [usePluginActionHandler](../../apps/web/src/hooks/usePluginActionHandler.ts)                               | Click delegation for `data-action` elements            |
| [usePluginIframeHandler](../../apps/web/src/hooks/usePluginIframeHandler.ts)                               | postMessage bridge for iframe `data-action` + resize   |

### Files

- [services/plugins/src/routes/ui-routes.ts](../../services/plugins/src/routes/ui-routes.ts)
- [apps/gateway/src/routes/plugin-ui-routes.ts](../../apps/gateway/src/routes/plugin-ui-routes.ts)
- [apps/web/src/stores/plugins.ts](../../apps/web/src/stores/plugins.ts)
- [apps/web/src/hooks/usePluginActionHandler.ts](../../apps/web/src/hooks/usePluginActionHandler.ts)
- [apps/web/src/hooks/usePluginIframeHandler.ts](../../apps/web/src/hooks/usePluginIframeHandler.ts)
- [apps/web/src/lib/sanitize.ts](../../apps/web/src/lib/sanitize.ts)
- [apps/web/src/lib/plugin-html-detect.ts](../../apps/web/src/lib/plugin-html-detect.ts)
- [apps/web/src/lib/iframe-bridge.ts](../../apps/web/src/lib/iframe-bridge.ts)
- [apps/web/src/components/PluginPanelContent/PluginPanelContent.tsx](../../apps/web/src/components/PluginPanelContent/PluginPanelContent.tsx)

---

## F021g: Plugin Management UI

**Status**: 📋 Ready (implementation complete)

### Features

- List installed plugins with icon, name, version
- Toggle enable/disable with visual indicator
- Configure plugin via settings modal
- Uninstall with confirmation dialog
- Display permission descriptions
- Show installation details (who, when)

### Components

| Component         | Path                                                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| PluginsTab        | [apps/web/src/components/ServerSettings/PluginsTab.tsx](../../apps/web/src/components/ServerSettings/PluginsTab.tsx)                     |
| PluginConfigModal | [apps/web/src/components/PluginConfigModal/PluginConfigModal.tsx](../../apps/web/src/components/PluginConfigModal/PluginConfigModal.tsx) |

### User Flow

```mermaid
flowchart TD
    A[Server Settings] --> B[Plugins Tab]
    B --> C{View Installed}
    C --> D[Enable/Disable Toggle]
    C --> E[Settings Button]
    C --> F[Uninstall Button]
    E --> G[PluginConfigModal]
    G --> H[Edit Config JSON]
    H --> I[Save Changes]
    F --> J[Confirmation Dialog]
    J --> K[Confirm Uninstall]
```

---

## Test Coverage

### Backend Tests (75 cases total)

| File                                                                                   | Tests | Coverage                    |
| -------------------------------------------------------------------------------------- | ----- | --------------------------- |
| [plugin-service.test.ts](../../services/plugins/src/services/plugin-service.test.ts)   | 20    | Registry CRUD, permissions  |
| [storage-service.test.ts](../../services/plugins/src/services/storage-service.test.ts) | 14    | Storage ops, quota          |
| [sandbox-service.test.ts](../../services/plugins/src/services/sandbox-service.test.ts) | 18    | Validation, limits          |
| [event-router.test.ts](../../services/plugins/src/services/event-router.test.ts)       | 23    | Permission mapping, routing |

### Test Gaps

- Frontend component tests (React Testing Library)
- Integration tests (end-to-end flows)
- Sandbox execution tests (actual QuickJS)
- Event delivery tests (Redis pub/sub)

---

## Configuration

### Environment Variables

```env
# Plugin Service
PLUGINS_SERVICE_URL=http://localhost:3003

# Database (shared)
DATABASE_URL=postgresql://commune:commune@127.0.0.1:5433/commune

# Redis (for event routing)
REDIS_URL=redis://127.0.0.1:6379
```

### Resource Limits (Hardcoded)

| Limit                        | Value   | Location             |
| ---------------------------- | ------- | -------------------- |
| Memory                       | 128 MB  | `sandbox-service.ts` |
| CPU Time                     | 5000 ms | `sandbox-service.ts` |
| Code Size                    | 5 MB    | `plugin-loader.ts`   |
| Storage                      | 20 MB   | `storage-service.ts` |
| Max Restarts                 | 3       | `isolate-manager.ts` |
| Channel-header panels/plugin | 3       | `isolate-manager.ts` |

---

## Security Considerations

### Implemented

- V8 isolate sandboxing (no system access)
- Permission-based event filtering
- Storage quota enforcement
- Admin-only installation
- HTML sanitization (DOMPurify)
- Code validation (no eval/Function)

### Not Yet Implemented

- Network access control for plugins
- Plugin code signing/verification
- Per-plugin rate limiting (partially done: `showPanel` is rate-limited at 30/60s)
- Audit logging for plugin actions
- Content Security Policy for panels

---

## Related Documentation

- [Plugin Event Routing Plan](../../docs/plans/F021e-plugin-event-routing.md) - Event routing details
- [F021e Plan](../../docs/plans/F021e-plugin-event-routing.md) - Event routing details
- [Plugin Service MODULE.md](../../services/plugins/MODULE.md) - Service documentation
- [BACKLOG.md](../../BACKLOG.md) - Feature status tracking
