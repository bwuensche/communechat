# Guide: Developing Plugins for Commune

Comprehensive guide for building secure, sandboxed plugins that extend Commune servers.

## Overview

Plugins are JavaScript modules that run in isolated sandboxes within Commune servers. They can:

- Respond to server events (messages, member joins, voice activity)
- Register slash commands (`/remind`, `/poll`, `/task`)
- Add UI panels (sidebars, modals, channel headers)
- Store persistent data per server

### Security Model

Plugins run in a **QuickJS WebAssembly sandbox** with:

- No access to Node.js APIs, filesystem, or network
- Memory limited to 128MB per plugin
- CPU time limited to 5 seconds per handler
- Permission-based access to platform features
- Automatic crash recovery (up to 3 restarts)

### When to Build a Plugin

| Use Case                   | Solution              |
| -------------------------- | --------------------- |
| Add commands to a server   | Plugin                |
| React to server events     | Plugin                |
| Add custom UI panels       | Plugin                |
| Server-specific automation | Plugin                |
| Cross-server functionality | Agent API integration |
| Platform-wide features     | Core service          |

## Quick Start

### Minimal Plugin

```javascript
// hello-plugin.js
// A minimal plugin that responds to a slash command

Commune.registerCommand({
  name: "hello",
  description: "Say hello",
  handler: async (args) => {
    Commune.log.info("Hello command executed!");
    return { message: "Hello from the plugin!" };
  },
});

Commune.log.info("Hello plugin loaded");
```

### Plugin with Event Handler

```javascript
// greeter-plugin.js
// Logs when members join the server

Commune.on("member:join", async (event) => {
  Commune.log.info(`Welcome ${event.member.username} to ${event.server.name}!`);
});

Commune.log.info("Greeter plugin loaded");
```

## Plugin API Reference

All plugin APIs are accessed through the global `Commune` object.

### Commune.context

Read-only information about the current plugin instance.

```javascript
// Access context information
const { pluginId, serverId, installedPluginId } = Commune.context;

Commune.log.info(`Plugin ${pluginId} running on server ${serverId}`);
```

| Property            | Type     | Description                      |
| ------------------- | -------- | -------------------------------- |
| `pluginId`          | `string` | Unique plugin identifier         |
| `serverId`          | `string` | Server where plugin is installed |
| `installedPluginId` | `string` | This specific installation's ID  |

### Commune.log

Safe logging that outputs to server logs.

```javascript
Commune.log.info("Informational message");
Commune.log.warn("Warning message");
Commune.log.error("Error message");
Commune.log.debug("Debug message");
```

Logs appear as `[Plugin:pluginId] message` in server logs.

### Commune.storage

Persistent key-value storage scoped to this plugin installation.

**Requires permission:** `useStorage`

```javascript
// Store data
await Commune.storage.set("user_prefs", { theme: "dark", notifications: true });

// Retrieve data
const prefs = await Commune.storage.get("user_prefs");
// { theme: 'dark', notifications: true }

// List keys with prefix
const keys = await Commune.storage.listKeys("user_");
// ['user_prefs', 'user_stats', ...]

// Delete data
await Commune.storage.delete("user_prefs");
```

| Method              | Parameters                | Returns              | Description                     |
| ------------------- | ------------------------- | -------------------- | ------------------------------- |
| `get(key)`          | `key: string`             | `Promise<T \| null>` | Get value by key                |
| `set(key, value)`   | `key: string, value: any` | `Promise<void>`      | Store value (JSON-serializable) |
| `delete(key)`       | `key: string`             | `Promise<void>`      | Delete key                      |
| `listKeys(prefix?)` | `prefix?: string`         | `Promise<string[]>`  | List keys matching prefix       |

**Storage Quota:** 20MB per plugin per server (20,971,520 bytes)

### Commune.on / Commune.off

Subscribe to server events.

```javascript
// Register handler
Commune.on("message:new", async (event) => {
  const { message, channel, server } = event;

  if (message.content.includes("hello")) {
    Commune.log.info(`Greeting detected in #${channel.name}`);
  }
});

// Unregister handler (pass the same function reference)
const handler = (event) => {
  /* ... */
};
Commune.on("message:new", handler);
Commune.off("message:new", handler);
```

### Commune.registerCommand

Register slash commands users can invoke with `/commandname`.

```javascript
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

### Commune.registerPanel

Register UI panels that appear in the interface.

```javascript
Commune.registerPanel({
  id: "tasks",
  title: "Task List",
  icon: "check-square",
  position: "sidebar", // 'sidebar' | 'modal' | 'channel-header'
  render: async () => {
    const tasks = (await Commune.storage.get("tasks")) || [];
    return `
      <div class="task-list">
        <h3>Tasks</h3>
        ${tasks.map((t) => `<div class="task">${t.title}</div>`).join("")}
      </div>
    `;
  },
});
```

### Commune.showPanel

Broadcast a registered panel to all connected users in the server.

```javascript
// Show a panel to everyone (e.g., from a command handler)
Commune.registerPanel({
  id: "game-board",
  title: "Game Board",
  position: "modal",
  render: async () => {
    const state = await Commune.storage.get("game_state");
    return `<div>Game board HTML here...</div>`;
  },
});

Commune.registerCommand({
  name: "start-game",
  description: "Start the game and show board to all players",
  handler: async () => {
    await Commune.storage.set("game_state", { started: true });
    await Commune.showPanel("game-board"); // Opens modal for ALL users
    return { message: "Game started!" };
  },
});
```

| Method               | Parameters        | Returns         | Description                                  |
| -------------------- | ----------------- | --------------- | -------------------------------------------- |
| `showPanel(panelId)` | `panelId: string` | `Promise<void>` | Open a registered panel for all server users |

**Rate limit:** Max 3 calls per 60 seconds per plugin installation. Exceeding the limit silently fails (returns `false`).

**Requirements:**

- Panel must be registered via `registerPanel()` before calling `showPanel()`
- Modal panels open as a modal dialog; sidebar panels are toggled visible; channel-header panels open their dropdown

## Permissions

Plugins declare required permissions in their manifest. Users see these before installation.

### Permission Types

| Permission       | Description                | Enables                                 |
| ---------------- | -------------------------- | --------------------------------------- |
| `readMessages`   | Read channel messages      | `message:new/updated/deleted` events    |
| `sendMessages`   | Send messages to channels  | `sendMessage()` API                     |
| `manageMessages` | Edit/delete any message    | `editMessage()`, `deleteMessage()` APIs |
| `manageRoles`    | Create/modify server roles | Role management APIs                    |
| `manageChannels` | Create/modify channels     | Channel management APIs                 |
| `readMemberList` | Access member information  | `member:join/leave` events              |
| `readPresence`   | See user online status     | Presence update events                  |
| `joinVoice`      | Access voice channel info  | `voice:join/leave` events               |
| `useStorage`     | Read/write plugin storage  | `Commune.storage.*` APIs                |

### Permission-to-Event Mapping

Events are only delivered to plugins with the required permission:

| Permission       | Events Received                                     |
| ---------------- | --------------------------------------------------- |
| `readMessages`   | `message:new`, `message:updated`, `message:deleted` |
| `readMemberList` | `member:join`, `member:leave`                       |
| `joinVoice`      | `voice:join`, `voice:leave`                         |

## Events

### Available Event Types

| Event             | Description        | Permission Required |
| ----------------- | ------------------ | ------------------- |
| `message:new`     | New message posted | `readMessages`      |
| `message:updated` | Message edited     | `readMessages`      |
| `message:deleted` | Message deleted    | `readMessages`      |
| `member:join`     | User joined server | `readMemberList`    |
| `member:leave`    | User left server   | `readMemberList`    |
| `voice:join`      | User joined voice  | `joinVoice`         |
| `voice:leave`     | User left voice    | `joinVoice`         |

### Event Payloads

**Message Events**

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
```

**Member Events**

```typescript
interface MemberEvent {
  type: "member:join" | "member:leave";
  member: { id: string; username: string };
  server: { id: string; name: string };
}
```

**Voice Events**

```typescript
interface VoiceEvent {
  type: "voice:join" | "voice:leave";
  user: { id: string; username: string };
  channel: { id: string; name: string };
}
```

### Event Handler Example

```javascript
// Listen for new messages and respond to keywords
Commune.on("message:new", async (event) => {
  const { message, channel, server } = event;

  // Log all messages (for debugging)
  Commune.log.debug(`[${channel.name}] ${message.content}`);

  // React to specific content
  if (message.content.toLowerCase().includes("!help")) {
    Commune.log.info("Help requested");
    // Note: sending messages requires sendMessages permission
    // and the sendMessage API (future feature)
  }
});

// Track member activity
Commune.on("member:join", async (event) => {
  await Commune.storage.set(`member_${event.member.id}`, {
    joinedAt: new Date().toISOString(),
    username: event.member.username,
  });
});
```

## Slash Commands

### Command Structure

```typescript
interface PluginCommand {
  name: string; // Command name (lowercase, 1-32 chars, a-z0-9_-)
  description: string; // Description (1-100 chars)
  options?: PluginCommandOption[];
  handler: (args: Record<string, unknown>) => void | Promise<void>;
}

interface PluginCommandOption {
  name: string; // Option name
  description: string; // Option description
  type: "string" | "number" | "boolean" | "user" | "channel";
  required: boolean;
}
```

### Option Types

| Type      | Description     | Example Value     |
| --------- | --------------- | ----------------- |
| `string`  | Text input      | `"hello world"`   |
| `number`  | Numeric input   | `42`              |
| `boolean` | Checkbox/toggle | `true`            |
| `user`    | User picker     | User ID string    |
| `channel` | Channel picker  | Channel ID string |

### Command Examples

**Simple command with no options:**

```javascript
Commune.registerCommand({
  name: "ping",
  description: "Check if the plugin is responding",
  handler: async () => {
    return { message: "Pong!" };
  },
});
```

**Command with options:**

```javascript
Commune.registerCommand({
  name: "poll",
  description: "Create a quick poll",
  options: [
    {
      name: "question",
      type: "string",
      required: true,
      description: "Poll question",
    },
    {
      name: "option1",
      type: "string",
      required: true,
      description: "First option",
    },
    {
      name: "option2",
      type: "string",
      required: true,
      description: "Second option",
    },
    {
      name: "anonymous",
      type: "boolean",
      required: false,
      description: "Hide voter names",
    },
  ],
  handler: async (args) => {
    const pollId = `poll_${Date.now()}`;
    await Commune.storage.set(pollId, {
      question: args.question,
      options: [args.option1, args.option2],
      anonymous: args.anonymous || false,
      votes: {},
      createdAt: new Date().toISOString(),
    });
    return { success: true, pollId };
  },
});
```

**Unregistering a command:**

```javascript
Commune.unregisterCommand("poll");
```

## UI Panels

### Panel Positions

| Position         | Behavior                                                                       |
| ---------------- | ------------------------------------------------------------------------------ |
| `sidebar`        | 320px slide-in panel on right side                                             |
| `modal`          | 80vw × 70vh dialog with maximize button; iframe content fills container height |
| `channel-header` | Button in channel header bar with 360×480px dropdown panel                     |

### Panel Structure

```typescript
interface PluginPanel {
  id: string; // Panel ID (lowercase, 1-32 chars, a-z0-9_-)
  title: string; // Display title (1-50 chars)
  icon?: string; // Icon name (default: 'puzzle-piece')
  position: "sidebar" | "modal" | "channel-header";
  render: () => string | Promise<string>; // Returns HTML
}
```

### HTML Rendering

Panel content is rendered in one of two modes:

**Mode 1: Full HTML documents** — If your `render()` returns a string starting with `<!DOCTYPE html>`, `<html>`, or `<html ...>`, it renders inside a sandboxed `<iframe>`. JavaScript in your HTML **will execute** but is fully isolated (no access to the parent page, cookies, or localStorage). This is ideal for plugins that embed third-party libraries like map SDKs (e.g., Leaflet).

```javascript
render: async () => {
  return `<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="https://unpkg.com/leaflet/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet/dist/leaflet.js"><\/script>
</head>
<body>
  <div id="map" style="width:100%;height:400px;"></div>
  <script>
    var map = L.map('map').setView([51.505, -0.09], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);
  <\/script>
</body>
</html>`;
};
```

The iframe auto-sizes to fit content (up to 10000px). `data-action` clicks inside the iframe are forwarded to your `onAction` handler via a postMessage bridge — no extra code needed from the plugin author.

**Mode 2: HTML fragments** (default) — All other HTML is **sanitized** with DOMPurify before rendering:

- Script tags are removed
- Event handlers (onclick, etc.) are stripped
- Only a safe subset of HTML is allowed

**Allowed elements:** div, span, h1-h6, p, ul, ol, li, table, tr, td, th, input, button, form, label, select, option, textarea, img, a

**Safe styling:** Use inline styles or class names. External stylesheets are not loaded.

### Panel Example

```javascript
Commune.registerPanel({
  id: "server-stats",
  title: "Server Statistics",
  icon: "chart-bar",
  position: "sidebar",
  render: async () => {
    const stats = (await Commune.storage.get("stats")) || {
      messages: 0,
      members: 0,
    };

    return `
      <div style="padding: 16px; font-family: sans-serif;">
        <h2 style="margin: 0 0 16px 0;">Server Stats</h2>
        <div style="display: grid; gap: 12px;">
          <div style="background: #f0f0f0; padding: 12px; border-radius: 8px;">
            <div style="font-size: 24px; font-weight: bold;">${stats.messages}</div>
            <div style="color: #666;">Messages Today</div>
          </div>
          <div style="background: #f0f0f0; padding: 12px; border-radius: 8px;">
            <div style="font-size: 24px; font-weight: bold;">${stats.members}</div>
            <div style="color: #666;">Active Members</div>
          </div>
        </div>
      </div>
    `;
  },
});
```

### Channel Header Panels

Channel header panels render as **buttons in the channel header bar**, next to system buttons like Members and Soundboard. Clicking a button opens a **dropdown panel** (360px wide, up to 480px tall) anchored below it.

This position is ideal for quick-access dashboards, status indicators, or compact tools that users check frequently without leaving the chat view.

#### Basic Example

```javascript
// Register a server status dashboard in the channel header
Commune.registerPanel({
  id: "server-status",
  title: "Server Status",
  icon: "chart", // Shows 📊 in the header button
  position: "channel-header",
  render: async () => {
    const stats = (await Commune.storage.get("stats")) || {
      uptime: "99.9%",
      activeUsers: 0,
    };
    return `
      <div style="padding: 12px;">
        <h3 style="margin: 0 0 8px 0;">Server Status</h3>
        <div style="display: grid; gap: 8px;">
          <div style="background: #1a3a1a; padding: 8px; border-radius: 6px;">
            <div style="font-size: 20px; font-weight: bold;">${stats.uptime}</div>
            <div style="font-size: 12px; color: #aaa;">Uptime</div>
          </div>
          <div style="background: #1a2a3a; padding: 8px; border-radius: 6px;">
            <div style="font-size: 20px; font-weight: bold;">${stats.activeUsers}</div>
            <div style="font-size: 12px; color: #aaa;">Active Users</div>
          </div>
        </div>
      </div>
    `;
  },
});
```

#### Interactive Example with Actions

```javascript
// Quick-action panel with data-action buttons
Commune.registerPanel({
  id: "quick-actions",
  title: "Quick Actions",
  icon: "settings", // Shows ⚙️ in the header button
  position: "channel-header",
  render: async () => {
    const config = (await Commune.storage.get("config")) || {
      slowMode: false,
      welcomeEnabled: true,
    };
    return `
      <div style="padding: 12px;">
        <h3 style="margin: 0 0 12px 0;">Quick Actions</h3>
        <button data-action="toggle-slow-mode" style="width: 100%; padding: 8px; margin-bottom: 8px; border-radius: 6px; cursor: pointer;">
          ${config.slowMode ? "🔴 Disable" : "🟢 Enable"} Slow Mode
        </button>
        <button data-action="toggle-welcome" style="width: 100%; padding: 8px; border-radius: 6px; cursor: pointer;">
          ${config.welcomeEnabled ? "🔴 Disable" : "🟢 Enable"} Welcome Messages
        </button>
      </div>
    `;
  },
  onAction: async (action, data) => {
    const config = (await Commune.storage.get("config")) || {
      slowMode: false,
      welcomeEnabled: true,
    };
    if (action === "toggle-slow-mode") {
      config.slowMode = !config.slowMode;
    } else if (action === "toggle-welcome") {
      config.welcomeEnabled = !config.welcomeEnabled;
    }
    await Commune.storage.set("config", config);
    // Returning undefined triggers automatic re-render with updated state
  },
});
```

#### Opening via showPanel

You can programmatically open a channel-header dropdown for all users:

```javascript
Commune.registerPanel({
  id: "alert-panel",
  title: "Alert",
  icon: "bell",
  position: "channel-header",
  render: (data) => {
    const message = data?.message || "No alerts";
    return `<div style="padding: 16px; text-align: center;"><strong>${message}</strong></div>`;
  },
});

// Open the dropdown for everyone with contextual data
Commune.registerCommand({
  name: "alert",
  description: "Send an alert to all users",
  options: [
    {
      name: "message",
      type: "string",
      required: true,
      description: "Alert text",
    },
  ],
  handler: async (args) => {
    await Commune.showPanel("alert-panel", { message: args.message });
    return { message: "Alert sent!" };
  },
});
```

#### Design Behavior

- **Visual style**: Plugin buttons appear after system buttons, separated by a vertical line. They use a blue (info) color with a dashed border to distinguish them from built-in buttons.
- **Icons**: Set via the `icon` field — mapped to emoji (e.g., `"chart"` → 📊, `"settings"` → ⚙️, `"bell"` → 🔔). Unknown names fall back to 🧩.
- **Dropdown**: Opens on click, closes on click-outside, Escape, or clicking the same button again. Only one dropdown can be open at a time.
- **Overflow**: If a server has more than 5 channel-header plugin buttons, the first 4 are shown directly and the rest are accessible via a "more" (···) menu.

#### Limits

| Limit                            | Value |
| -------------------------------- | ----- |
| Max channel-header panels/plugin | 3     |
| Max visible buttons              | 5     |
| Dropdown max width               | 360px |
| Dropdown max height              | 480px |

## Resource Limits

### Limits Table

| Resource               | Limit             | Consequence of Exceeding |
| ---------------------- | ----------------- | ------------------------ |
| Memory                 | 128 MB            | Plugin terminated        |
| CPU Time (per handler) | 5,000 ms          | Handler timeout error    |
| Max Execution Time     | 30,000 ms         | Plugin terminated        |
| Code Size              | 5 MB              | Load rejected            |
| Storage                | 20 MB per server  | `QUOTA_EXCEEDED` error   |
| Max Restarts           | 3                 | Plugin disabled          |
| `showPanel` calls      | 30 per 60 seconds | Silently rejected        |

### Crash Recovery

When a plugin crashes:

1. Error is logged
2. Plugin attempts restart (up to 3 times)
3. Restart delay: 1 second between attempts
4. After 3 crashes: plugin is disabled and requires manual restart

### Staying Within Limits

```javascript
// GOOD: Process data in chunks
Commune.on("message:new", async (event) => {
  // Only process if needed
  if (!event.message.content.startsWith("!")) return;

  // Keep processing minimal
  const command = event.message.content.split(" ")[0];
  Commune.log.info(`Command: ${command}`);
});

// BAD: Heavy processing in every event
Commune.on("message:new", async (event) => {
  // Don't do expensive operations on every message
  const allMessages = await fetchAllHistory(); // Avoid!
  const analyzed = analyzeWithAI(allMessages); // Avoid!
});
```

## Security Considerations

### Blocked Patterns

The following are blocked and will cause plugin rejection:

| Pattern                                     | Reason                 |
| ------------------------------------------- | ---------------------- |
| `eval(`                                     | Dynamic code execution |
| `new Function(`                             | Function constructor   |
| `require(`                                  | CommonJS imports       |
| `import(`                                   | Dynamic imports        |
| `WebAssembly`                               | WASM access            |
| `process`                                   | Node.js process object |
| `setTimeout`/`setInterval` with string code | Dynamic execution      |

### What's Allowed

| Feature                       | Status  |
| ----------------------------- | ------- |
| ES6+ syntax                   | Allowed |
| `async`/`await`               | Allowed |
| `Promise`                     | Allowed |
| `JSON.parse/stringify`        | Allowed |
| `Date`                        | Allowed |
| `Math`                        | Allowed |
| `Array/Object/String methods` | Allowed |
| `Map/Set/WeakMap/WeakSet`     | Allowed |

### SSRF Protection

Plugin code cannot make HTTP requests. Network access is not available in the sandbox.

If network access is needed, it must go through approved platform APIs (future feature).

### Input Validation

Always validate data from storage or events:

```javascript
Commune.on("message:new", async (event) => {
  // Validate event structure
  if (!event?.message?.content) {
    Commune.log.warn("Invalid message event");
    return;
  }

  // Sanitize user input
  const content = String(event.message.content).slice(0, 2000);

  // Process safely
  // ...
});
```

## Testing & Debugging

### Local Development

1. Write your plugin code as a JavaScript file
2. Host it on a local server or use a URL
3. Install to a test server via Admin UI or API
4. Check logs for `[Plugin:yourPluginId]` entries

### Debug Endpoints

The plugin service exposes debug endpoints (internal only):

| Endpoint                     | Method | Description              |
| ---------------------------- | ------ | ------------------------ |
| `/sandbox/:id/status`        | GET    | Get sandbox status       |
| `/sandbox/:id/execute`       | POST   | Execute handler (debug)  |
| `/events/:serverId/commands` | GET    | List registered commands |

### Logging Best Practices

```javascript
// Use appropriate log levels
Commune.log.debug("Detailed info for debugging");
Commune.log.info("Normal operation info");
Commune.log.warn("Something unusual happened");
Commune.log.error("Something went wrong");

// Include context in logs
Commune.log.info(`Processing command: ${commandName} from user: ${userId}`);

// Log errors with details
try {
  await riskyOperation();
} catch (error) {
  Commune.log.error(`Operation failed: ${error.message}`);
}
```

## Plugin Manifest

When publishing a plugin, provide this metadata:

```typescript
interface PluginManifest {
  name: string; // Display name (unique, 1-64 chars)
  description: string; // What the plugin does
  version: string; // Semantic version (e.g., "1.0.0")
  author: string; // Author name or organization
  iconUrl?: string; // URL to plugin icon (optional)
  permissions: PluginPermissionKey[]; // Required permissions
  entryPoint: string; // URL to plugin JavaScript bundle
  category:
    | "moderation"
    | "fun"
    | "utilities"
    | "integrations"
    | "productivity";
}
```

### Categories

| Category       | Use For                                 |
| -------------- | --------------------------------------- |
| `moderation`   | Auto-moderation, spam filters, warnings |
| `fun`          | Games, memes, entertainment             |
| `utilities`    | Tools, converters, helpers              |
| `integrations` | Third-party service connections         |
| `productivity` | Tasks, reminders, organization          |

## Complete Examples

### Task Tracker Plugin

```javascript
// task-tracker.js
// A complete plugin for tracking tasks in a server

// Initialize task list if not exists
async function initTasks() {
  const tasks = await Commune.storage.get("tasks");
  if (!tasks) {
    await Commune.storage.set("tasks", []);
  }
}

// Register /task add command
Commune.registerCommand({
  name: "task-add",
  description: "Add a new task",
  options: [
    {
      name: "title",
      type: "string",
      required: true,
      description: "Task title",
    },
    {
      name: "assignee",
      type: "user",
      required: false,
      description: "Assign to user",
    },
  ],
  handler: async (args) => {
    const tasks = (await Commune.storage.get("tasks")) || [];
    const newTask = {
      id: Date.now().toString(),
      title: args.title,
      assignee: args.assignee || null,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    tasks.push(newTask);
    await Commune.storage.set("tasks", tasks);
    Commune.log.info(`Task added: ${args.title}`);
    return { success: true, task: newTask };
  },
});

// Register /task list command
Commune.registerCommand({
  name: "task-list",
  description: "List all tasks",
  options: [
    {
      name: "show-completed",
      type: "boolean",
      required: false,
      description: "Include completed tasks",
    },
  ],
  handler: async (args) => {
    const tasks = (await Commune.storage.get("tasks")) || [];
    const filtered = args["show-completed"]
      ? tasks
      : tasks.filter((t) => !t.completed);
    return { tasks: filtered, total: filtered.length };
  },
});

// Register /task complete command
Commune.registerCommand({
  name: "task-complete",
  description: "Mark a task as complete",
  options: [
    { name: "id", type: "string", required: true, description: "Task ID" },
  ],
  handler: async (args) => {
    const tasks = (await Commune.storage.get("tasks")) || [];
    const task = tasks.find((t) => t.id === args.id);
    if (!task) {
      return { success: false, error: "Task not found" };
    }
    task.completed = true;
    task.completedAt = new Date().toISOString();
    await Commune.storage.set("tasks", tasks);
    Commune.log.info(`Task completed: ${task.title}`);
    return { success: true, task };
  },
});

// Register task panel
Commune.registerPanel({
  id: "task-panel",
  title: "Tasks",
  icon: "check-square",
  position: "sidebar",
  render: async () => {
    const tasks = (await Commune.storage.get("tasks")) || [];
    const pending = tasks.filter((t) => !t.completed);
    const completed = tasks.filter((t) => t.completed);

    return `
      <div style="padding: 16px;">
        <h3 style="margin: 0 0 12px 0;">Pending (${pending.length})</h3>
        ${pending
          .map(
            (t) => `
          <div style="padding: 8px; margin-bottom: 8px; background: #f5f5f5; border-radius: 4px;">
            <div style="font-weight: bold;">${t.title}</div>
            <div style="font-size: 12px; color: #666;">${t.createdAt}</div>
          </div>
        `,
          )
          .join("")}

        <h3 style="margin: 16px 0 12px 0;">Completed (${completed.length})</h3>
        ${completed
          .map(
            (t) => `
          <div style="padding: 8px; margin-bottom: 8px; background: #e8f5e9; border-radius: 4px; text-decoration: line-through;">
            ${t.title}
          </div>
        `,
          )
          .join("")}
      </div>
    `;
  },
});

// Initialize on load
initTasks();
Commune.log.info("Task Tracker plugin loaded");
```

### Welcome Assistant Plugin

```javascript
// welcome-assistant.js
// Welcomes new members and tracks join statistics

// Track member joins
Commune.on("member:join", async (event) => {
  const { member, server } = event;

  // Log the join
  Commune.log.info(`${member.username} joined ${server.name}`);

  // Update stats
  const stats = (await Commune.storage.get("stats")) || {
    totalJoins: 0,
    recentJoins: [],
  };
  stats.totalJoins++;
  stats.recentJoins.unshift({
    username: member.username,
    joinedAt: new Date().toISOString(),
  });
  // Keep only last 50 joins
  stats.recentJoins = stats.recentJoins.slice(0, 50);
  await Commune.storage.set("stats", stats);

  // Store welcome config for this member (can be used for follow-up)
  await Commune.storage.set(`welcome_${member.id}`, {
    welcomed: true,
    joinedAt: new Date().toISOString(),
  });
});

// Track member leaves
Commune.on("member:leave", async (event) => {
  const { member, server } = event;
  Commune.log.info(`${member.username} left ${server.name}`);

  // Clean up member data
  await Commune.storage.delete(`welcome_${member.id}`);
});

// Stats command
Commune.registerCommand({
  name: "welcome-stats",
  description: "Show welcome statistics",
  handler: async () => {
    const stats = (await Commune.storage.get("stats")) || {
      totalJoins: 0,
      recentJoins: [],
    };
    return {
      totalJoins: stats.totalJoins,
      recentJoinCount: stats.recentJoins.length,
      lastJoin: stats.recentJoins[0] || null,
    };
  },
});

// Stats panel
Commune.registerPanel({
  id: "welcome-stats",
  title: "Member Activity",
  icon: "users",
  position: "sidebar",
  render: async () => {
    const stats = (await Commune.storage.get("stats")) || {
      totalJoins: 0,
      recentJoins: [],
    };

    return `
      <div style="padding: 16px;">
        <div style="font-size: 32px; font-weight: bold; text-align: center;">
          ${stats.totalJoins}
        </div>
        <div style="text-align: center; color: #666; margin-bottom: 16px;">
          Total Members Joined
        </div>

        <h4>Recent Joins</h4>
        ${stats.recentJoins
          .slice(0, 10)
          .map(
            (j) => `
          <div style="padding: 4px 0; border-bottom: 1px solid #eee;">
            <strong>${j.username}</strong>
            <span style="color: #999; font-size: 12px;">${new Date(j.joinedAt).toLocaleDateString()}</span>
          </div>
        `,
          )
          .join("")}
      </div>
    `;
  },
});

Commune.log.info("Welcome assistant plugin loaded");
```

### Moderation Plugin

```javascript
// moderation.js
// Basic auto-moderation plugin

// Configurable banned words (would come from config in production)
const BANNED_PATTERNS = [
  /\bspam\b/i,
  /\badvertisement\b/i,
  // Add more patterns as needed
];

// Track warnings per user
async function addWarning(userId, reason) {
  const key = `warnings_${userId}`;
  const warnings = (await Commune.storage.get(key)) || [];
  warnings.push({
    reason,
    timestamp: new Date().toISOString(),
  });
  await Commune.storage.set(key, warnings);
  return warnings.length;
}

// Check messages for violations
Commune.on("message:new", async (event) => {
  const { message, channel, server } = event;

  // Check against banned patterns
  for (const pattern of BANNED_PATTERNS) {
    if (pattern.test(message.content)) {
      Commune.log.warn(
        `Potential violation in #${channel.name} by user ${message.authorId}: ` +
          `matched pattern ${pattern}`,
      );

      const warningCount = await addWarning(
        message.authorId,
        "Banned word detected",
      );

      // Log action taken
      await Commune.storage.set(`action_${Date.now()}`, {
        type: "warning",
        userId: message.authorId,
        channelId: channel.id,
        reason: "Banned word detected",
        warningCount,
        timestamp: new Date().toISOString(),
      });

      break; // Only one warning per message
    }
  }
});

// Check user warnings
Commune.registerCommand({
  name: "mod-warnings",
  description: "Check warnings for a user",
  options: [
    {
      name: "user",
      type: "user",
      required: true,
      description: "User to check",
    },
  ],
  handler: async (args) => {
    const warnings = (await Commune.storage.get(`warnings_${args.user}`)) || [];
    return {
      userId: args.user,
      warningCount: warnings.length,
      warnings: warnings.slice(-5), // Last 5 warnings
    };
  },
});

// Clear warnings
Commune.registerCommand({
  name: "mod-clear",
  description: "Clear warnings for a user",
  options: [
    {
      name: "user",
      type: "user",
      required: true,
      description: "User to clear",
    },
  ],
  handler: async (args) => {
    await Commune.storage.delete(`warnings_${args.user}`);
    Commune.log.info(`Cleared warnings for user ${args.user}`);
    return { success: true, message: "Warnings cleared" };
  },
});

// Moderation log panel
Commune.registerPanel({
  id: "mod-log",
  title: "Mod Log",
  icon: "shield",
  position: "sidebar",
  render: async () => {
    // Get recent actions (this is a simplified approach)
    const keys = await Commune.storage.listKeys("action_");
    const actions = [];

    // Get last 10 actions
    for (const key of keys.slice(-10)) {
      const action = await Commune.storage.get(key);
      if (action) actions.push(action);
    }

    return `
      <div style="padding: 16px;">
        <h3 style="margin: 0 0 12px 0;">Recent Actions</h3>
        ${actions
          .reverse()
          .map(
            (a) => `
          <div style="padding: 8px; margin-bottom: 8px; background: #fff3e0; border-radius: 4px; font-size: 13px;">
            <div><strong>${a.type}</strong>: ${a.reason}</div>
            <div style="color: #666; font-size: 11px;">
              ${new Date(a.timestamp).toLocaleString()}
            </div>
          </div>
        `,
          )
          .join("")}
        ${actions.length === 0 ? '<p style="color: #666;">No recent actions</p>' : ""}
      </div>
    `;
  },
});

Commune.log.info("Moderation plugin loaded");
```

## Checklist

Before considering your plugin complete:

- [ ] All required permissions declared
- [ ] Commands have clear names and descriptions
- [ ] Command options have descriptions
- [ ] Error handling for all storage operations
- [ ] Logging at appropriate levels
- [ ] Panel HTML is clean and readable
- [ ] Tested with real events
- [ ] Storage usage stays within 20MB quota
- [ ] No blocked patterns in code
- [ ] Plugin loads without errors

## Related Documentation

- [F021: Plugin System Feature Spec](../features/f021-plugin-system.md)
- [Plugin Service MODULE.md](../../services/plugins/MODULE.md)
- [Plugin Types](../../packages/types/src/plugins/index.ts)
- [Architecture Overview](../architecture/OVERVIEW.md)
