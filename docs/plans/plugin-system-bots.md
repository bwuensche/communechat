# Plugin System & Bots Feature Refinement

## Overview

This document refines the Plugin System (F021-F023) and Bot Framework (F023-F025) features from the Commune backlog into implementable subfeatures, each designed to be completed in a single session.

---

## Executive Summary

The current backlog has 6 large draft features. This refinement breaks them into **21 focused subfeatures** organized by implementation priority. Per user preference, the **Plugin System is implemented first** to establish the extensibility foundation, followed by the Bot Framework which builds on plugin patterns.

**Key Decisions**:

- Plugin System first (F021-F023) → Bot Framework second (F023-F025)
- Both OpenAI and Anthropic LLM support
- Full plugin UI extensibility (commands + sidebar/modal panels)
- Comprehensive bot tools (messaging, moderation, information)

---

## Part 1: Plugin System (F021-F023)

### Why Plugins First?

- **Foundation for extensibility**: Establishes patterns for sandboxed code execution
- **UI extensibility**: Commands + panels create rich extension points
- **Security model**: Permission system informs bot capabilities
- **Bot reuse**: Bots can leverage plugin infrastructure (storage, events)

### Plugin System Architecture

Plugins extend Commune with custom features:

- **Slash Commands**: `/poll`, `/remind`, `/ticket`
- **Sidebar Panels**: Task lists, analytics dashboards, integrations
- **Modal Panels**: Configuration wizards, rich forms
- **Channel Header Panels**: Quick actions, status displays
- **Automations**: Welcome messages, moderation rules, scheduled tasks

---

### F021: Plugin Sandbox Runtime (L → 6 subfeatures)

#### F021a: Plugin Database Schema & Migration

**Size**: S | **Dependencies**: F004 | **Session**: 1

**What**: Create database tables for plugin registry and installations.

**Technical Scope**:

- `plugins` table: id, name, description, version, author, iconUrl, permissions (JSONB), entryPoint, category, downloadCount, createdAt, updatedAt
- `installed_plugins` table: id, pluginId, serverId, enabled, config (JSONB), installedBy, timestamps
- `plugin_storage` table: id, installedPluginId, key, value (JSONB), timestamps
- Indexes for lookup patterns

**Acceptance Criteria**:

- [ ] Migration creates all tables with proper foreign keys
- [ ] Drizzle schema exports types
- [ ] Unique constraints prevent duplicate installs

---

#### F021b: Plugin Registry Backend

**Size**: M | **Dependencies**: F021a | **Session**: 1

**What**: REST API for managing plugins.

**Technical Scope**:

- Routes in `services/plugins`:
  - `GET /plugins` - list available plugins
  - `GET /plugins/:id` - get plugin details
  - `POST /servers/:id/plugins/:pluginId/install` - install plugin
  - `DELETE /servers/:id/plugins/:pluginId` - uninstall plugin
  - `PATCH /servers/:id/plugins/:pluginId` - update config
  - `POST /servers/:id/plugins/:pluginId/enable` - enable/disable
- Permission: ADMINISTRATOR required to install plugins
- Validate plugin exists before install

**Acceptance Criteria**:

- [ ] Install/uninstall works
- [ ] Config updates work
- [ ] Permission checks enforced

---

#### F021c: Plugin Storage System

**Size**: S | **Dependencies**: F021b | **Session**: 1

**What**: Key-value storage API for plugins.

**Technical Scope**:

- Storage scoped to (pluginId, serverId)
- API:
  - `GET /plugins/:id/storage?prefix=` - list keys
  - `GET /plugins/:id/storage/:key` - get value
  - `PUT /plugins/:id/storage/:key` - set value
  - `DELETE /plugins/:id/storage/:key` - delete
- Quota enforcement: max 1MB per plugin per server
- JSON values only

**Acceptance Criteria**:

- [ ] CRUD operations work
- [ ] Quota limits enforced
- [ ] Storage isolated per plugin per server

---

#### F021d: V8 Isolate Sandbox

**Size**: L | **Dependencies**: F021c | **Session**: 1-2

**What**: Execute plugin code in isolated V8 sandboxes.

**Technical Scope**:

- Use `isolated-vm` npm package
- Create isolate per plugin with limits:
  - Memory: 128MB
  - CPU time: 5 seconds per handler
- Expose PluginAPI to sandbox via reference
- Load plugin code from entryPoint URL
- Handle crashes gracefully (restart isolate)

**Security Considerations**:

- No access to Node.js APIs (fs, net, etc.)
- No access to global scope
- No external network requests from plugin code
- All capabilities go through PluginAPI

**Acceptance Criteria**:

- [ ] Plugin code runs in isolate
- [ ] Memory limits enforced
- [ ] CPU time limits enforced
- [ ] Crashes don't affect other plugins

---

#### F021e: Plugin Event Routing

**Size**: M | **Dependencies**: F021d | **Session**: 1

**What**: Route events to plugins based on permissions.

**Technical Scope**:

- Subscribe to `server:{serverId}:messages` in plugin service
- Filter events based on plugin's declared permissions:
  - `readMessages` → receives `message:new/updated/deleted`
  - `readMemberList` → receives `member:join/leave`
  - `joinVoice` → receives `voice:join/leave`
- Deliver events to plugin's registered handlers
- Queue events if plugin is processing

**Acceptance Criteria**:

- [ ] Events delivered based on permissions
- [ ] Unauthorized events not delivered
- [ ] Event handlers execute in isolate

---

#### F021f: Plugin UI Registration

**Size**: M | **Dependencies**: F021e | **Session**: 1

**What**: Allow plugins to register commands and UI panels.

**Technical Scope**:

- **Slash Commands**:
  - `registerCommand({ name, description, options, handler })`
  - Commands appear in autocomplete when user types `/`
  - Option types: string, number, boolean, user, channel
  - Command execution triggers handler in isolate

- **Panel Types**:
  - `sidebar`: Persistent panel in right sidebar (like ThreadPanel)
  - `modal`: Full modal dialog triggered by command or action
  - `channel-header`: Small panel in channel header area

- **Panel API**:

  ```typescript
  registerPanel({
    id: "task-list",
    title: "Tasks",
    icon: "check-square",
    position: "sidebar",
    render: () => "<div>Task list HTML</div>",
  });
  ```

- **Security**: HTML sanitization (DOMPurify), no script execution
- **Styling**: Panels must use CSS custom properties from design system

**UX Considerations**:

- Sidebar panels appear as icons in the right sidebar
- Clicking icon opens/closes the panel (like threads)
- Modal panels triggered by commands or panel actions
- Channel header panels show inline status/actions

**Acceptance Criteria**:

- [ ] Commands register and appear in autocomplete
- [ ] Sidebar panels render and toggle
- [ ] Modal panels open/close correctly
- [ ] HTML is sanitized
- [ ] Design system tokens respected

---

### F021: Plugin Permissions System (M → 2 subfeatures)

#### F021a: Permission Enforcement Backend

**Size**: M | **Dependencies**: F021f | **Session**: 1

**What**: Enforce plugin permissions on all API calls.

**Technical Scope**:

- Check permissions before each PluginAPI call:
  - `sendMessage` → requires `sendMessages`
  - `deleteMessage` → requires `manageMessages`
  - `getMembers` → requires `readMemberList`
  - etc.
- Return error if permission denied
- Log permission violations to audit log (F017)

**Acceptance Criteria**:

- [ ] All API calls check permissions
- [ ] Violations logged to audit log
- [ ] Clear error messages returned

---

#### F021b: Permission Grant UI

**Size**: S | **Dependencies**: F021a | **Session**: 1

**What**: UI to review and approve plugin permissions during install.

**Technical Scope**:

- `PluginPermissionsModal` shown during install
- Groups permissions by category:
  - **Messages**: read, send, manage
  - **Server**: roles, channels
  - **Users**: member list, presence
  - **Voice**: join channels
  - **Storage**: use plugin storage
- Clear descriptions for each permission
- "Install" button requires acknowledgment
- Permissions visible in plugin details after install

**UX Considerations**:

- Use warning color (`--color-warning-*`) for sensitive permissions
- Show plain-language description: "Can read all messages in channels"
- Cannot proceed without reviewing permissions

**Acceptance Criteria**:

- [ ] Modal shows all requested permissions
- [ ] Permissions categorized clearly
- [ ] Install requires acknowledgment
- [ ] Permissions shown post-install

---

### F022: Plugin Marketplace (L → 3 subfeatures)

#### F022a: Marketplace Backend

**Size**: M | **Dependencies**: F021a | **Session**: 1

**What**: Public plugin directory with search and versioning.

**Technical Scope**:

- Routes:
  - `GET /marketplace/plugins` - search/browse (public)
  - `GET /marketplace/plugins/:id` - plugin details
  - `GET /marketplace/plugins/:id/versions` - version history
- Search by name, description, category
- Sort by: popular, recent, rating
- Track install counts
- Categories: Moderation, Fun, Utilities, Integrations, Productivity

**Acceptance Criteria**:

- [ ] Search works with relevance ranking
- [ ] Sorting works (popular/recent/rating)
- [ ] Install counts tracked and displayed
- [ ] Categories filter correctly

---

#### F022b: Marketplace UI

**Size**: M | **Dependencies**: F022a | **Session**: 1

**What**: Browse and install plugins from marketplace.

**Technical Scope**:

- `MarketplaceModal` opened from Plugins tab
- Grid layout of plugin cards:
  - Icon, name, author
  - Short description
  - Install count, rating stars
  - Install button
- Search bar with filters
- Plugin detail view (full description, screenshots, permissions)
- Category tabs: All, Moderation, Fun, Utilities, Integrations

**UX Patterns**:

- Modal width: 800px (larger for browsing)
- Card grid: 3 columns, responsive
- Lazy load plugin cards with skeleton
- Smooth transitions between views

**Acceptance Criteria**:

- [ ] Can browse plugins by category
- [ ] Can search plugins
- [ ] Can view plugin details
- [ ] Can install from marketplace
- [ ] Uses design system tokens

---

#### F022c: Plugin Publishing (Future)

**Size**: L | **Dependencies**: F022a | **Session**: 2+

**What**: Developer workflow to submit plugins.

**Note**: Deferred to post-launch. For initial release, plugins added directly to database. Full publishing workflow includes:

- Developer registration
- Plugin submission form
- Code review process
- Version management
- Analytics dashboard

---

### F021g: Plugin Management UI

**Size**: M | **Dependencies**: F021b, F022b | **Session**: 1

**What**: ServerSettings tab for managing installed plugins.

**Technical Scope**:

- New `PluginsTab` component in ServerSettings
- Two views:
  - "Installed" - list of installed plugins with toggles
  - "Browse Marketplace" - button opens marketplace modal
- Plugin list item:
  - Icon, name, version
  - Enabled/disabled toggle
  - Settings button → opens `PluginConfigModal`
  - Remove button with confirmation
- `PluginConfigModal` - dynamic form based on plugin's config schema
- Zustand store: `usePluginStore`

**UX Patterns**:

- Follow RolesTab pattern for list layout
- Danger zone for uninstall at bottom
- Real-time enable/disable with optimistic updates
- Config changes save on blur or explicit save

**Acceptance Criteria**:

- [ ] Can view installed plugins
- [ ] Can enable/disable plugins
- [ ] Can configure plugins via dynamic form
- [ ] Can uninstall plugins with confirmation

---

## Part 2: Bot Framework (F023-F025)

### Why Bots After Plugins?

- **Shared infrastructure**: Bots can use plugin event routing
- **Permission patterns**: Bot permissions follow plugin permission model
- **UI patterns**: Bot management UI follows plugin UI patterns
- **Tool execution**: Bot tools similar to plugin commands

### Bot Framework Architecture

Bots are AI assistants that respond to messages:

- **Triggers**: @mention, keywords, direct messages
- **Context**: Multi-turn conversation memory per channel
- **Tools**: Actions bots can perform (send messages, search, moderate)
- **Providers**: OpenAI (GPT-4), Anthropic (Claude)

---

### F023: Bot Framework (L → 5 subfeatures)

#### F023a: Bot Database Schema & Migration

**Size**: S | **Dependencies**: F004 | **Session**: 1

**What**: Create database tables and Drizzle schema for bots.

**Technical Scope**:

- `bots` table: id, serverId, userId (owner), name, avatarUrl, provider, model, systemPrompt, config (JSONB), enabled, apiKeyEncrypted, timestamps
- `bot_conversations` table: botId, channelId/dmConversationId, userId, context (JSONB), messageCount, lastMessageAt
- `bot_invocations` table: botId, conversationId, triggerType, inputTokens, outputTokens, durationMs, error, createdAt
- Indexes for server lookup, conversation lookup, invocation history

**Acceptance Criteria**:

- [ ] Migration creates all tables with proper foreign keys
- [ ] Drizzle schema exports types
- [ ] Unique constraint on (serverId, name)

---

#### F023b: Bot CRUD Backend API

**Size**: M | **Dependencies**: F023a | **Session**: 1

**What**: REST API for creating, updating, and deleting bots.

**Technical Scope**:

- Routes in `services/bots`:
  - `POST /servers/:id/bots` - create bot (MANAGE_SERVER permission)
  - `GET /servers/:id/bots` - list server bots
  - `GET /bots/:id` - get bot details
  - `PATCH /bots/:id` - update bot config/prompt
  - `DELETE /bots/:id` - delete bot
  - `GET /bots/:id/stats` - invocation statistics
- Encrypt API keys before storage
- Validate provider/model combinations
- Supported models:
  - OpenAI: gpt-4o, gpt-4-turbo, gpt-3.5-turbo
  - Anthropic: claude-sonnet-4-20250514, claude-3-5-haiku, claude-3-opus

**Acceptance Criteria**:

- [ ] Full CRUD operations work
- [ ] Permission checks enforce MANAGE_SERVER
- [ ] API keys are encrypted at rest
- [ ] Validation rejects invalid provider/model combos

---

#### F023c: Bot Trigger Detection

**Size**: M | **Dependencies**: F023b | **Session**: 1

**What**: Listen for messages that should trigger bot responses.

**Technical Scope**:

- Subscribe to `server:{serverId}:messages` Redis channel
- Parse triggers from bot config:
  - `onMention`: detect @botname in message content
  - `keywords`: regex match against configured keywords (word boundaries)
  - `onDirectMessage`: detect DMs to bot's user account
- Queue matched messages for processing
- Rate limit: max 10 triggers per bot per minute
- Cooldown: 1 second between responses in same channel

**UX Considerations**:

- Bot should NOT respond to its own messages (prevent loops)
- Bot should NOT respond in threads unless explicitly mentioned
- Rate limited response: "I'm receiving too many requests, please wait..."
- Typing indicator while processing

**Acceptance Criteria**:

- [ ] @mention triggers work
- [ ] Keyword triggers work with word boundaries
- [ ] Rate limiting prevents spam
- [ ] Self-reply prevention works
- [ ] Typing indicator shown during processing

---

#### F023d: Context Window Management

**Size**: M | **Dependencies**: F023c | **Session**: 1

**What**: Build and manage conversation context for multi-turn interactions.

**Technical Scope**:

- Load last N messages from channel (configurable `maxContextMessages`: 5-50)
- Build context array with roles (user/assistant/system)
- Token counting:
  - OpenAI: use tiktoken library
  - Anthropic: character-based estimation (÷4)
- Trim oldest messages when exceeding `contextWindowTokens`
- Store context snapshots in `bot_conversations` table
- Context scoped per channel per bot (not global)

**UX Considerations**:

- Context is channel-scoped: bot "remembers" differently in each channel
- Admin can configure context length (5-50 messages)
- System prompt always included, not counted against limit
- Context cleared on bot restart or manual reset

**Acceptance Criteria**:

- [ ] Context includes recent conversation history
- [ ] Token limits respected
- [ ] Context persists across bot service restarts
- [ ] Different channels have independent context
- [ ] System prompt always present

---

#### F023e: Bot Management UI

**Size**: M | **Dependencies**: F023b | **Session**: 1

**What**: ServerSettings tab for managing bots.

**Technical Scope**:

- New `BotsTab` component in ServerSettings
- Bot list view with:
  - Avatar, name, status (enabled/disabled toggle)
  - Provider badge (OpenAI blue, Anthropic orange)
  - Quick stats (invocations today, tokens used)
- "Add Bot" button opens `CreateBotModal`
- Click bot opens `BotSettingsModal`:
  - **Basic Info**: name, avatar upload
  - **Provider**: dropdown (OpenAI/Anthropic), model selection
  - **System Prompt**: textarea with character count
  - **Triggers**: checkboxes (onMention, onDM), keywords input
  - **Context**: sliders (max messages, max tokens)
  - **Tools**: checkbox list of enabled tools
  - **API Key**: masked input with show/hide toggle
  - **Danger Zone**: delete with confirmation
- Zustand store: `useBotStore` with CRUD actions

**UX Patterns to Follow**:

- Modal width: 600px (like RoleEditor)
- Use design system tokens exclusively
- Danger zone for delete at bottom
- Real-time validation for required fields
- Provider-specific model options

**Acceptance Criteria**:

- [ ] Can create bot via UI
- [ ] Can edit bot settings
- [ ] Can enable/disable bots
- [ ] Can delete bots with confirmation
- [ ] Uses design system tokens

---

### F024: LLM Bot Connectors (M → 3 subfeatures)

#### F024a: LLM Connector Interface

**Size**: S | **Dependencies**: F023c | **Session**: 1

**What**: Abstract interface for LLM providers.

**Technical Scope**:

```typescript
interface LLMConnector {
  readonly provider: "openai" | "anthropic";

  chat(params: {
    messages: ChatMessage[];
    tools?: Tool[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<ChatResponse>;

  stream(params: {
    messages: ChatMessage[];
    onChunk: (chunk: string) => void;
  }): Promise<void>;

  countTokens(messages: ChatMessage[]): number;
}

interface ChatResponse {
  content: string;
  toolCalls?: ToolCall[];
  usage: { inputTokens: number; outputTokens: number };
  finishReason: "stop" | "tool_use" | "length";
}
```

- Factory function: `createConnector(provider, apiKey, model)`
- Standardized error handling (rate limits, auth errors, timeouts)
- Response normalization (both providers return same shape)

**Acceptance Criteria**:

- [ ] Interface defined with full typing
- [ ] Factory creates correct connector
- [ ] Errors are normalized

---

#### F024b: OpenAI Connector

**Size**: S | **Dependencies**: F024a | **Session**: 1

**What**: OpenAI GPT integration.

**Technical Scope**:

- Use `openai` npm package (already in dependencies)
- Support models: gpt-4o, gpt-4-turbo, gpt-3.5-turbo
- Implement `chat()` with full message history
- Implement `stream()` for real-time responses
- Token counting with tiktoken
- Handle rate limit errors with exponential backoff (1s, 2s, 4s)
- Max retries: 3

**Acceptance Criteria**:

- [ ] Chat completions work
- [ ] Streaming works
- [ ] Token counting accurate within 5%
- [ ] Rate limits trigger retry with backoff

---

#### F024c: Anthropic Connector

**Size**: S | **Dependencies**: F024a | **Session**: 1

**What**: Anthropic Claude integration.

**Technical Scope**:

- Use `@anthropic-ai/sdk` npm package (already in dependencies)
- Support models: claude-sonnet-4-20250514, claude-3-5-haiku, claude-3-opus
- Map message format to Anthropic's structure
- Implement `chat()` and `stream()`
- Token estimation (Anthropic doesn't expose tokenizer): characters ÷ 4
- Handle rate limit errors with exponential backoff

**Acceptance Criteria**:

- [ ] Chat completions work
- [ ] Streaming works
- [ ] Token estimation reasonable
- [ ] Rate limits trigger retry with backoff

---

### F025: Bot Tool Calling (M → 4 subfeatures)

#### F025a: Tool Definition System

**Size**: S | **Dependencies**: F024b, F024c | **Session**: 1

**What**: Define and manage available tools for bots.

**Technical Scope**:

- `bot_tools` table: id, name, description, category, parameters (JSON Schema), enabled, builtIn
- Tool registry pattern: register built-in tools at startup
- Tool validation: ensure parameters match JSON Schema
- Per-bot tool enabling via `enabledTools` config array
- Tool categories: messaging, moderation, information

**Acceptance Criteria**:

- [ ] Tools can be defined with JSON Schema
- [ ] Tools can be enabled/disabled per bot
- [ ] Invalid tool definitions rejected

---

#### F025b: Tool Execution Engine

**Size**: M | **Dependencies**: F025a | **Session**: 1

**What**: Execute tools and return results to LLM.

**Technical Scope**:

- Parse tool calls from LLM response:
  - OpenAI: `tool_calls` array in response
  - Anthropic: `tool_use` content blocks
- Execute tool handler with validated parameters
- Return tool results to LLM in next message
- Multi-turn tool loop (tool call → result → more tools or final response)
- Timeout: 10 seconds per tool execution
- Max tool calls per response: 5
- Error handling: return error message to LLM if tool fails

**Acceptance Criteria**:

- [ ] Tool calls parsed correctly from both providers
- [ ] Tools execute with proper parameters
- [ ] Results returned to LLM
- [ ] Multi-step tool chains work
- [ ] Timeouts prevent hanging

---

#### F025c: Messaging & Information Tools

**Size**: M | **Dependencies**: F025b | **Session**: 1

**What**: Tools for message operations and information retrieval.

**Messaging Tools**:

1. `send_message` - Send a message to a channel
   - params: channelId, content
   - permission: SEND_MESSAGES in target channel

2. `edit_message` - Edit an existing message (bot's own)
   - params: messageId, content

3. `delete_message` - Delete a message
   - params: messageId
   - permission: MANAGE_MESSAGES or own message

4. `create_thread` - Start a thread on a message
   - params: messageId, name
   - permission: CREATE_THREADS

5. `search_messages` - Search message history
   - params: query, channelId?, authorId?, limit?
   - permission: VIEW_CHANNELS in searched channels

**Information Tools**: 6. `get_channel_info` - Get channel details

- params: channelId
- returns: name, topic, type, memberCount

7. `get_member_info` - Get user information
   - params: userId
   - returns: username, displayName, roles, joinedAt

8. `get_server_stats` - Get server statistics
   - returns: memberCount, channelCount, messageCount (24h)

9. `get_pinned_messages` - Retrieve pinned messages
   - params: channelId
   - returns: array of pinned messages

**Acceptance Criteria**:

- [ ] All 9 tools implemented
- [ ] Permission checks enforced
- [ ] Tools documented with clear descriptions

---

#### F025d: Moderation Tools

**Size**: M | **Dependencies**: F025b | **Session**: 1

**What**: Tools for server moderation actions.

**Moderation Tools**:

1. `warn_user` - Issue a warning to a user
   - params: userId, reason
   - permission: MODERATE_MEMBERS
   - action: DM user with warning, log to audit

2. `timeout_user` - Temporarily mute a user
   - params: userId, durationMinutes, reason
   - permission: MODERATE_MEMBERS
   - max duration: 1440 minutes (24 hours)

3. `remove_timeout` - Remove a timeout from a user
   - params: userId
   - permission: MODERATE_MEMBERS

4. `kick_user` - Remove user from server
   - params: userId, reason
   - permission: KICK_MEMBERS
   - action: Remove membership, log to audit

5. `delete_messages_bulk` - Delete multiple messages
   - params: channelId, messageIds (max 100)
   - permission: MANAGE_MESSAGES

6. `slow_mode` - Set channel slow mode
   - params: channelId, intervalSeconds (0-21600)
   - permission: MANAGE_CHANNELS

**Security Considerations**:

- All moderation tools log to audit log (F017)
- Cannot moderate users with higher role hierarchy
- Cannot moderate server owner
- Rate limit: 10 moderation actions per minute per bot

**Acceptance Criteria**:

- [ ] All 6 moderation tools implemented
- [ ] Role hierarchy respected
- [ ] Actions logged to audit log
- [ ] Rate limiting enforced

---

## Implementation Order

### Phase 1: Plugin Foundation (Sessions 1-6)

1. F021a: Plugin Database Schema
2. F021b: Plugin Registry Backend
3. F021c: Plugin Storage System
4. F021d: V8 Isolate Sandbox
5. F021e: Plugin Event Routing
6. F021f: Plugin UI Registration

### Phase 2: Plugin Permissions & UI (Sessions 7-9)

7. F021a: Permission Enforcement
8. F021b: Permission Grant UI
9. F021g: Plugin Management UI

### Phase 3: Plugin Marketplace (Sessions 10-11)

10. F022a: Marketplace Backend
11. F022b: Marketplace UI

### Phase 4: Bot Foundation (Sessions 12-16)

12. F023a: Bot Database Schema
13. F023b: Bot CRUD Backend
14. F023c: Bot Trigger Detection
15. F023d: Context Window Management
16. F023e: Bot Management UI

### Phase 5: LLM Integration (Sessions 17-19)

17. F024a: LLM Connector Interface
18. F024b: OpenAI Connector
19. F024c: Anthropic Connector

### Phase 6: Bot Tools (Sessions 20-23)

20. F025a: Tool Definition System
21. F025b: Tool Execution Engine
22. F025c: Messaging & Information Tools
23. F025d: Moderation Tools

---

## Updated Backlog Entries

Replace the current P2 section in BACKLOG.md with:

```markdown
## P2 - Plugin System & Bots

### Plugin Runtime

| ID    | Feature                 | Status     | Size | Deps  |
| ----- | ----------------------- | ---------- | ---- | ----- |
| F021a | Plugin Database Schema  | 📋 Ready   | S    | F004  |
| F021b | Plugin Registry Backend | ⏸️ Blocked | M    | F021a |
| F021c | Plugin Storage System   | ⏸️ Blocked | S    | F021b |
| F021d | V8 Isolate Sandbox      | ⏸️ Blocked | L    | F021c |
| F021e | Plugin Event Routing    | ⏸️ Blocked | M    | F021d |
| F021f | Plugin UI Registration  | ⏸️ Blocked | M    | F021e |
| F021g | Plugin Management UI    | ⏸️ Blocked | M    | F021b |

### Plugin Permissions

| ID    | Feature                | Status     | Size | Deps  |
| ----- | ---------------------- | ---------- | ---- | ----- |
| F021a | Permission Enforcement | ⏸️ Blocked | M    | F021f |
| F021b | Permission Grant UI    | ⏸️ Blocked | S    | F021a |

### Plugin Marketplace

| ID    | Feature             | Status     | Size | Deps  |
| ----- | ------------------- | ---------- | ---- | ----- |
| F022a | Marketplace Backend | ⏸️ Blocked | M    | F021a |
| F022b | Marketplace UI      | ⏸️ Blocked | M    | F022a |
| F022c | Plugin Publishing   | 💡 Draft   | L    | F022a |

### Bot Framework

| ID    | Feature                   | Status     | Size | Deps  |
| ----- | ------------------------- | ---------- | ---- | ----- |
| F023a | Bot Database Schema       | ⏸️ Blocked | S    | F021a |
| F023b | Bot CRUD Backend          | ⏸️ Blocked | M    | F023a |
| F023c | Bot Trigger Detection     | ⏸️ Blocked | M    | F023b |
| F023d | Context Window Management | ⏸️ Blocked | M    | F023c |
| F023e | Bot Management UI         | ⏸️ Blocked | M    | F023b |

### LLM Connectors

| ID    | Feature                 | Status     | Size | Deps  |
| ----- | ----------------------- | ---------- | ---- | ----- |
| F024a | LLM Connector Interface | ⏸️ Blocked | S    | F023c |
| F024b | OpenAI Connector        | ⏸️ Blocked | S    | F024a |
| F024c | Anthropic Connector     | ⏸️ Blocked | S    | F024a |

### Bot Tools

| ID    | Feature                | Status     | Size | Deps    |
| ----- | ---------------------- | ---------- | ---- | ------- |
| F025a | Tool Definition System | ⏸️ Blocked | S    | F024b/c |
| F025b | Tool Execution Engine  | ⏸️ Blocked | M    | F025a   |
| F025c | Messaging & Info Tools | ⏸️ Blocked | M    | F025b   |
| F025d | Moderation Tools       | ⏸️ Blocked | M    | F025b   |
```

---

## Dependency Graph

```
F004 (Messages) ─┬─→ F021a (Plugin Schema) ─→ F021b ─→ F021c ─→ F021d ─→ F021e ─→ F021f
                 │                               │                              │
                 │                               └──────────→ F021g ←──────────┘
                 │                                              │
                 │                               F021a ←────────┘
                 │                                 │
                 │                               F021b
                 │                                 │
                 │                               F022a ─→ F022b
                 │
                 └─→ F023a ─→ F023b ─┬→ F023c ─→ F023d
                                     │     │
                                     │     └─→ F024a ─┬→ F024b
                                     │                └→ F024c
                                     │                      │
                                     └─→ F023e         F025a ─→ F025b ─┬→ F025c
                                                                       └→ F025d
```

---

## Verification

After implementing all features:

### Plugin E2E Test

1. Install a test plugin from marketplace
2. Verify plugin appears in installed list
3. Test slash command execution
4. Test sidebar panel rendering
5. Test plugin storage persistence
6. Test permission enforcement (block unauthorized action)
7. Uninstall and verify cleanup

### Bot E2E Test

1. Create a bot with OpenAI provider
2. Configure @mention trigger
3. Add system prompt and tools
4. Send message mentioning bot
5. Verify bot responds with LLM content
6. Test tool calling (search messages, send message)
7. Test moderation tool (timeout user)
8. Verify audit log entries

### Permission & Security Test

1. Install plugin with limited permissions
2. Verify unauthorized API calls are blocked
3. Verify audit log entries created
4. Test plugin memory/CPU limits (should not crash service)
5. Test bot rate limiting (should throttle)
6. Test moderation hierarchy (can't moderate higher roles)

---

## Files to Create/Modify

### New Files

- `packages/db/src/schema/plugins.ts` - Plugin schema
- `packages/db/src/schema/bots.ts` - Bot schema
- `services/plugins/src/services/plugin.service.ts`
- `services/plugins/src/services/storage.service.ts`
- `services/plugins/src/lib/sandbox.ts` - V8 isolate manager
- `services/bots/src/services/bot.service.ts`
- `services/bots/src/services/trigger.service.ts`
- `services/bots/src/services/context.service.ts`
- `services/bots/src/connectors/openai.ts`
- `services/bots/src/connectors/anthropic.ts`
- `services/bots/src/tools/*.ts` - Individual tool implementations
- `apps/web/src/stores/plugins.ts`
- `apps/web/src/stores/bots.ts`
- `apps/web/src/components/PluginsTab.tsx`
- `apps/web/src/components/BotsTab.tsx`
- `apps/web/src/components/MarketplaceModal.tsx`
- `apps/web/src/components/CreateBotModal.tsx`

### Modified Files

- `packages/db/src/schema.ts` - Export new schemas
- `packages/types/src/index.ts` - Export plugin/bot types
- `apps/web/src/components/ServerSettings.tsx` - Add Plugins/Bots tabs
- `apps/gateway/src/index.ts` - Route to plugin/bot services
- `docker-compose.yml` - Add plugin/bot service containers
