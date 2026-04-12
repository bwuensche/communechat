# OpenClaw Plugin Architecture Reference

> Based on OpenClaw v2026.4.11 (latest stable as of April 2026)

## Table of Contents

1. [Plugin Fundamentals](#plugin-fundamentals)
2. [Plugin Manifest](#plugin-manifest)
3. [Plugin SDK Subpath Imports](#plugin-sdk-subpath-imports)
4. [Plugin API Surface](#plugin-api-surface)
5. [Channel Plugin Interface](#channel-plugin-interface)
6. [Agent Tools](#agent-tools)
7. [Plugin Hooks](#plugin-hooks)
8. [Gateway HTTP Handlers](#gateway-http-handlers)
9. [CLI Commands](#cli-commands)
10. [Background Services](#background-services)
11. [Auto-Reply Commands](#auto-reply-commands)
12. [Provider Plugins](#provider-plugins)
13. [Config & Validation](#config--validation)
14. [Plugin Slots](#plugin-slots)
15. [Discovery & Precedence](#discovery--precedence)
16. [Distribution & Publishing](#distribution--publishing)
17. [Security](#security)
18. [Testing](#testing)

---

## Plugin Fundamentals

Plugins are TypeScript modules loaded at runtime via `jiti` by the OpenClaw Gateway.
They run **in-process** with the Gateway (not sandboxed). Config validation uses
the plugin manifest (JSON Schema) without executing plugin code.

A plugin exports either:

- A function: `export default function(api) { ... }`
- An object: `export default { id, name, configSchema, register(api) { ... } }`

Plugins can register:

- Gateway RPC methods and HTTP handlers
- Agent tools (JSON-schema functions for the LLM)
- CLI commands
- Background services
- Config validation
- Skills (SKILL.md files in `skills/` directories)
- Auto-reply commands (no LLM invocation)
- Messaging channels
- Provider auth flows

---

## Plugin Manifest

Every plugin needs `openclaw.plugin.json` in its root:

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "description": "What the plugin does",
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "apiKey": { "type": "string" },
      "region": { "type": "string" }
    }
  },
  "uiHints": {
    "apiKey": { "label": "API Key", "sensitive": true },
    "region": { "label": "Region", "placeholder": "us-east-1" }
  }
}
```

The manifest is the **control-plane** source of truth. OpenClaw uses it to:

- Validate config before loading plugin code
- Generate UI forms (Control UI schema + labels)
- Resolve plugin identity and slot assignment
- List capabilities without executing code

---

## Plugin SDK Subpath Imports

**Critical**: Use subpath imports. Monolithic `openclaw/plugin-sdk` is forbidden by lint.

| Subpath                        | Use Case                                                 |
| ------------------------------ | -------------------------------------------------------- |
| `openclaw/plugin-sdk/core`     | Generic plugin APIs, provider auth types, shared helpers |
| `openclaw/plugin-sdk/compat`   | Broader shared runtime helpers (bundled/internal only)   |
| `openclaw/plugin-sdk/discord`  | Discord channel plugin types and helpers                 |
| `openclaw/plugin-sdk/telegram` | Telegram channel plugin types and helpers                |
| `openclaw/plugin-sdk/slack`    | Slack channel plugin types and helpers                   |
| `openclaw/plugin-sdk/signal`   | Signal channel plugin types and helpers                  |
| `openclaw/plugin-sdk/whatsapp` | WhatsApp channel plugin types and helpers                |
| `openclaw/plugin-sdk/imessage` | iMessage channel plugin types and helpers                |
| `openclaw/plugin-sdk/line`     | LINE channel plugin types and helpers                    |
| `openclaw/plugin-sdk/msteams`  | Microsoft Teams plugin surface                           |

For a **new** channel plugin like Commune, use `openclaw/plugin-sdk/core`.

---

## Plugin API Surface

The `api` object passed to `register(api)` provides:

```typescript
interface PluginAPI {
  // Identity
  id: string;
  config: Record<string, unknown>; // Validated plugin config
  logger: Logger;

  // Registration methods
  registerChannel(opts: { plugin: ChannelPlugin }): void;
  registerTool(tool: ToolDefinition): void;
  registerGatewayMethod(name: string, handler: Function): void;
  registerGatewayRoute(route: RouteDefinition): void;
  registerCli(builder: Function, opts: { commands: string[] }): void;
  registerCommand(cmd: CommandDefinition): void;
  registerService(svc: ServiceDefinition): void;
  registerProvider(provider: ProviderDefinition): void;

  // Runtime helpers
  runtime: {
    tts: { textToSpeechTelephony(opts): Promise<AudioResult> };
  };

  // Hook registration
  on(event: string, handler: Function, opts?: { priority?: number }): void;
}
```

---

## Channel Plugin Interface

The full channel plugin interface (for messaging platforms like Commune):

```typescript
interface ChannelPlugin {
  id: string;

  meta: {
    id: string;
    label: string;
    selectionLabel: string;
    docsPath: string;
    docsLabel?: string;
    blurb: string;
    aliases?: string[];
    order?: number;
    preferOver?: string[];
    detailLabel?: string;
    systemImage?: string;
  };

  capabilities: {
    chatTypes: ("direct" | "group")[];
    media?: { send: boolean; receive: boolean };
    threads?: boolean;
    streaming?: boolean;
    reactions?: boolean;
    attachments?: boolean;
    // Custom capabilities can be added
  };

  config: {
    listAccountIds(cfg: Config): string[];
    resolveAccount(cfg: Config, accountId?: string): AccountConfig;
    inspectAccount?(cfg: Config, accountId: string): AccountInspection;
  };

  outbound: {
    deliveryMode: "direct" | "queued";
    sendText(opts: SendTextOpts): Promise<SendResult>;
    sendMedia?(opts: SendMediaOpts): Promise<SendResult>;
  };

  gateway?: {
    start(opts: { cfg: Config; accountId: string }): Promise<void>;
    stop(opts: { accountId: string }): Promise<void>;
    login?(opts): Promise<void>;
  };

  setup?: {
    // Onboarding wizard support
  };

  security?: {
    // DM policy, allowlists
  };

  status?: {
    // Health/diagnostics
  };

  threading?: {
    createThread(opts): Promise<ThreadResult>;
  };

  streaming?: {
    startStream(opts): Promise<StreamHandle>;
    pushChunk(opts): Promise<void>;
    endStream(opts): Promise<void>;
  };

  directory?: {
    self(): Promise<SelfInfo | null>;
    listPeers(params): Promise<Peer[]>;
    listGroups(params): Promise<Group[]>;
    listPeersLive?(params): Promise<Peer[]>;
    listGroupsLive?(params): Promise<Group[]>;
  };

  messaging?: {
    normalizeTarget(target: string): string;
    targetResolver: {
      looksLikeId(input: string): boolean;
      hint: string;
    };
  };

  mentions?: {
    // Mention detection and resolution
  };

  actions?: {
    // Message actions (react, pin, delete, etc.)
  };

  commands?: {
    // Native command behavior
  };

  resolver?: {
    resolveTargets(opts): Promise<ResolvedTarget[]>;
  };
}
```

### Config Adapter Best Practices

- `resolveAccount()` is the **runtime path** — can fail fast on missing secrets
- `inspectAccount()` is the **read-only path** — used by `openclaw status`, doctor, etc.
  Should return descriptive state without materializing credentials
- Put channel config under `channels.<id>` (not `plugins.entries`)
- Prefer `channels.<id>.accounts.<accountId>` for multi-account support

---

## Agent Tools

Register tools the LLM can call during agent runs:

```typescript
import { Type } from "@sinclair/typebox";

api.registerTool({
  name: "my_tool", // snake_case required
  description: "What it does",
  parameters: Type.Object({
    input: Type.String(),
  }),
  async execute(_id, params) {
    return {
      content: [{ type: "text", text: params.input }],
    };
  },
});
```

Tools are `required` (always available) by default. For optional tools:

```typescript
api.registerTool(
  {
    ...toolDef,
    optional: true,
  },
  { optional: true },
);
```

Optional tools need explicit allowlisting per agent:

```json
{
  "agents": { "list": [{ "id": "main", "tools": { "allow": ["my_tool"] } }] }
}
```

**Naming**: Tool names must be `snake_case` and must not clash with core tools.

---

## Plugin Hooks

Typed runtime lifecycle hooks via `api.on(...)`:

```typescript
api.on(
  "before_prompt_build",
  (event, ctx) => {
    return {
      prependSystemContext: "Follow company style guide.",
    };
  },
  { priority: 10 },
);
```

Available hooks:

- `before_model_resolve` — before session load (no messages available)
- `before_prompt_build` — after session load (messages available)
- `before_agent_start` — legacy compatibility

Operators can disable prompt mutation hooks per plugin:
`plugins.entries.<id>.hooks.allowPromptInjection: false`

Plugins can also ship hook directories:

```typescript
import { registerPluginHooksFromDir } from "openclaw/plugin-sdk";
registerPluginHooksFromDir(api, "./hooks");
```

---

## Gateway HTTP Handlers

```typescript
api.registerGatewayRoute({
  method: "POST",
  path: "/commune/webhook",
  auth: "token", // or "none", "password"
  handler: async (req, res) => {
    // Handle incoming webhook
    res.json({ ok: true });
  },
});
```

Rules:

- Exact path + method conflicts rejected unless `replaceExisting: true`
- One plugin cannot replace another plugin's route
- Overlapping routes with different auth levels are rejected

---

## CLI Commands

```typescript
api.registerCli(
  ({ program }) => {
    program
      .command("commune")
      .description("Commune channel management")
      .action(() => {
        console.log("Commune status");
      });
  },
  { commands: ["commune"] },
);
```

---

## Background Services

```typescript
api.registerService({
  id: "commune-ws",
  start: () => {
    /* connect WebSocket */
  },
  stop: () => {
    /* disconnect */
  },
});
```

---

## Auto-Reply Commands

Execute without LLM:

```typescript
api.registerCommand({
  name: "communestatus",
  description: "Show Commune plugin status",
  acceptsArgs: false,
  requireAuth: true,
  handler: (ctx) => ({
    text: `Commune connected to ${ctx.config.channels?.commune?.accounts?.default?.baseUrl}`,
  }),
});
```

---

## Config & Validation

Plugin config lives in two places:

1. `plugins.entries.<id>.config` — plugin-specific settings
2. `channels.<id>` — channel-specific config (for channel plugins)

Validation rules (strict):

- Unknown plugin ids in entries/allow/deny/slots are **errors**
- Unknown `channels.<id>` keys are **errors** unless a plugin manifest declares the channel id
- Plugin config validated against JSON Schema from `openclaw.plugin.json`
- Config changes **require a gateway restart**

---

## Plugin Slots

Exclusive categories (only one active):

```json
{ "plugins": { "slots": { "memory": "memory-core" } } }
```

Channel plugins do NOT use slots — multiple channels can be active simultaneously.

---

## Discovery & Precedence

OpenClaw scans in order:

1. `plugins.load.paths` (config paths)
2. `<workspace>/.openclaw/extensions/*`
3. `~/.openclaw/extensions/*`
4. `<openclaw>/extensions/*` (bundled, disabled by default)

First match by id wins. Lower-precedence copies are ignored.

---

## Distribution & Publishing

For npm:

- `package.json` must include `openclaw.extensions` with entry files
- Entry files can be `.js` or `.ts` (jiti loads TS at runtime)
- `openclaw plugins install <npm-spec>` uses `npm pack` + extract
- Plugin deps installed with `npm install --ignore-scripts`

For local development:

- Place in `~/.openclaw/extensions/commune/`
- Or use `plugins.load.paths` in config

---

## Security

- Plugins run in-process — treat as trusted code
- Use `plugins.allow` allowlists
- `openclaw plugins install` uses `--ignore-scripts` (no lifecycle scripts)
- Keep dependency trees "pure JS/TS" (no postinstall builds)
- Workspace plugins disabled by default unless explicitly enabled
- Safety checks block: path escapes, world-writable paths, suspicious ownership

---

## Testing

- Use Vitest for tests
- In-repo: `vitest.extensions.config.ts` pattern
- Validate `openclaw.extensions` points at built entrypoint
- Test config validation separately from runtime behavior
