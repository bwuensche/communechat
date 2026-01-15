# Component Interfaces

Public interfaces for each component. Implementation MUST match these contracts.

## Gateway (apps/gateway) {#gateway}

### REST API

```typescript
// Base URL: /api/v1

// Auth
// SECURITY NOTE: Password fields must be SHA-256 hash (64 hex chars), NOT plaintext.
// Client hashes password with SHA-256 before transmission. See ADR-006.
POST   /auth/register             → { message: string }
       // Body: { email: string, username: string, password: string (SHA-256 hash) }
POST   /auth/login                → { user: User, tokens: TokenPair }
       // Body: { email: string, password: string (SHA-256 hash) }
POST   /auth/refresh              → { tokens: TokenPair }
POST   /auth/logout               → { success: boolean }
POST   /auth/verify-email         → { user: User, tokens: TokenPair }
POST   /auth/resend-verification  → { message: string }

// Servers
GET    /servers                   → Server[]
POST   /servers                   → Server
GET    /servers/:id               → ServerDetails
PATCH  /servers/:id               → Server
DELETE /servers/:id               → { success: boolean }

// Invites
POST   /servers/:id/invites       → Invite
GET    /invites/:code             → InviteInfo
POST   /invites/:code/join        → Member

// Channels
GET    /servers/:id/channels       → Channel[]
POST   /servers/:id/channels       → Channel
PATCH  /channels/:id               → Channel
DELETE /channels/:id               → { success: boolean }

// Messages (F004)
GET    /channels/:id/messages      → { messages: Message[], cursor?: string }
POST   /channels/:id/messages      → Message
PATCH  /messages/:id               → Message
DELETE /messages/:id               → { success: boolean }

// Reactions (F012)
PUT    /messages/:id/reactions/:emoji    → { ok: boolean; value: Reaction }
DELETE /messages/:id/reactions/:emoji    → { ok: boolean }
GET    /messages/:id/reactions           → { ok: boolean; value: ReactionSummary[] }

// Pinned Messages (F016)
POST   /channels/:id/pins                → { messages: PinnedMessage[] }
POST   /messages/:id/pin                 → { success: boolean }
DELETE /messages/:id/pin                 → { success: boolean }

// Search (F010)
GET    /servers/:id/search         → { total: number, results: SearchResult[] }
  // Query params: q (required), channelId?, authorId?, before?, after?, hasFile?, hasLink?, limit?, offset?

// Files (F009)
POST   /channels/:id/files         → File
GET    /files/:id                  → File (download)
DELETE /files/:id                  → { success: boolean }

// Roles (F005)
GET    /servers/:id/roles          → { roles: Role[] }
POST   /servers/:id/roles          → { role: Role }
PATCH  /roles/:id                  → { role: Role }
DELETE /roles/:id                  → { success: boolean }
PATCH  /servers/:id/roles/positions → { success: boolean }

// Members (F005)
GET    /servers/:id/members        → { members: MemberWithUser[], hasMore: boolean }
GET    /servers/:id/members/:uid   → { member: MemberWithUser }
PATCH  /servers/:id/members/:uid/roles → { member: MemberWithUser }
PATCH  /servers/:id/members/:uid/nickname → { member: MemberWithUser }

// Audit Logs (F017)
GET    /servers/:id/audit-logs     → { entries: AuditLogEntryWithActor[], hasMore: boolean }
       // Query: limit?, before? (cursor), actionType?, actorId?, targetType?, targetId?
GET    /audit-logs/:id             → { entry: AuditLogEntryWithActor }

// Channel Permission Overrides (F005)
GET    /channels/:channelId/overrides           → ChannelOverride[]
PUT    /channels/:channelId/overrides/:roleId   → ChannelOverride
DELETE /channels/:channelId/overrides/:roleId   → { success: boolean }

// Voice
POST   /voice/:channelId/join      → { token: string }
POST   /voice/:channelId/leave     → { success: boolean }

// Direct Messages (F013)
GET    /dm/conversations                        → { conversations: DMConversationPreview[] }
POST   /dm/conversations                        → { conversation: DMConversation }
POST   /dm/conversations/find-or-create         → { conversation: DMConversation }
       // Body: { targetUserId: string } - finds or creates 1:1 DM
GET    /dm/conversations/:id                    → { conversation: DMConversation }
PATCH  /dm/conversations/:id                    → { conversation: DMConversation }
       // Body: { name?: string } - update group name
GET    /dm/conversations/:id/messages           → { messages: DMMessageWithAuthor[], hasMore: boolean }
POST   /dm/conversations/:id/messages           → { message: DMMessageWithAuthor }
PATCH  /dm/messages/:id                         → { message: DMMessageWithAuthor }
DELETE /dm/messages/:id                         → { ok: true }
PUT    /dm/messages/:id/reactions/:emoji        → { ok: true }
DELETE /dm/messages/:id/reactions/:emoji        → { ok: true }
POST   /dm/conversations/:id/participants       → { ok: true }
       // Body: { userId: string } - add participant to group DM
DELETE /dm/conversations/:id/participants/:uid  → { ok: true }

// User Search (F013)
GET    /users/search                            → { users: UserSearchResult[] }
       // Query: q (min 3 chars), limit? (default 10)
```

### WebSocket Events

```typescript
// Client → Server
interface ClientToServerEvents {
  'message:send': (payload: { channelId: string; content: string }) => void;
  'message:edit': (payload: { messageId: string; content: string }) => void;
  'message:delete': (payload: { messageId: string }) => void;
  'typing:start': (payload: { channelId: string }) => void;
  'typing:stop': (payload: { channelId: string }) => void;
  'presence:update': (payload: { status: PresenceStatus }) => void;
  // Reactions (F012)
  'reaction:add': (payload: { messageId: string; emoji: string }) => void;
  'reaction:remove': (payload: { messageId: string; emoji: string }) => void;
  // Pinned Messages (F016)
  'message:pin': (payload: { messageId: string }) => void;
  'message:unpin': (payload: { messageId: string }) => void;
  // Direct Messages (F013)
  'dm:send': (payload: { conversationId: string; content: string; nonce?: string; fileIds?: string[] }) => void;
  'dm:edit': (payload: { messageId: string; content: string }) => void;
  'dm:delete': (payload: { messageId: string }) => void;
  'dm:typing': (payload: { conversationId: string }) => void;
  'dm:reaction:add': (payload: { messageId: string; emoji: string }) => void;
  'dm:reaction:remove': (payload: { messageId: string; emoji: string }) => void;
}

// Server → Client
interface ServerToClientEvents {
  // Messages (F004)
  'message:new': (message: Message) => void;
  'message:updated': (message: Message) => void;
  'message:deleted': (payload: { messageId: string; channelId: string }) => void;
  'typing:update': (payload: { channelId: string; users: string[] }) => void;

  // Reactions (F012)
  'reaction:added': (payload: { messageId: string; emoji: string; userId: string; username: string }) => void;
  'reaction:removed': (payload: { messageId: string; emoji: string; userId: string }) => void;

  // Pinned Messages (F016)
  'message:pinned': (payload: { messageId: string; channelId: string; pinnedBy: { id: string; username: string }; pinnedAt: string }) => void;
  'message:unpinned': (payload: { messageId: string; channelId: string }) => void;

  // Roles (F005)
  'role:created': (payload: { serverId: string; role: Role }) => void;
  'role:updated': (payload: { serverId: string; role: Role }) => void;
  'role:deleted': (payload: { serverId: string; roleId: string }) => void;
  'roles:reordered': (payload: { serverId: string; positions: Array<{ id: string; position: number }> }) => void;
  'member:roles_updated': (payload: { serverId: string; member: Member }) => void;
  'channel:override_updated': (payload: { channelId: string; roleId: string; override: ChannelOverride }) => void;
  'channel:override_deleted': (payload: { channelId: string; roleId: string }) => void;

  // Audit Logs (F017)
  'audit:log_entry': (payload: { serverId: string; entry: AuditLogEntryWithActor }) => void;

  // Presence & Voice
  'presence:update': (payload: { userId: string; status: PresenceStatus }) => void;
  'voice:state': (payload: VoiceState) => void;
  'member:join': (member: Member) => void;
  'member:leave': (payload: { serverId: string; userId: string }) => void;

  // Direct Messages (F013)
  'dm:message:new': (payload: { message: DMMessageWithAuthor; nonce?: string }) => void;
  'dm:message:updated': (payload: { message: DMMessageWithAuthor }) => void;
  'dm:message:deleted': (payload: { conversationId: string; messageId: string }) => void;
  'dm:typing:update': (payload: { conversationId: string; users: { userId: string; username: string }[] }) => void;
  'dm:reaction:added': (payload: { conversationId: string; messageId: string; emoji: string; userId: string; username: string }) => void;
  'dm:reaction:removed': (payload: { conversationId: string; messageId: string; emoji: string; userId: string }) => void;
  'dm:conversation:new': (payload: { conversation: DMConversationPreview }) => void;
}
```

### Internal API (Service-to-Service)

```typescript
// Base URL: /api/v1/internal
// REQUIRES: X-Internal-Api-Key header with INTERNAL_API_KEY env var value
// Called by Chat Service via HTTP (services/chat/src/lib/file-client.ts)

// File Operations
POST   /files/link                → { ok: boolean; value?: Attachment[]; error?: Error }
       // Body: { fileIds: string[]; messageId: string }
       // Links uploaded files to a message after message creation

GET    /files/batch               → { ok: boolean; value?: Record<string, Attachment[]> }
       // Query: ids=messageId1,messageId2,...
       // Batch fetch attachments for multiple messages (N+1 prevention)
```

**Security Note**: Internal endpoints require the `X-Internal-Api-Key` header. Set `INTERNAL_API_KEY` env var in production.

### Security Headers & Authentication

The gateway applies these security measures:

**HTTP Security Headers** (via `security-middleware.ts`):
- `X-Frame-Options: DENY` - Prevents clickjacking
- `X-Content-Type-Options: nosniff` - Prevents MIME sniffing
- `Content-Security-Policy` - Restrictive CSP for API responses
- `Strict-Transport-Security` - HTTPS enforcement (production only)
- `Referrer-Policy: no-referrer` - No referrer leakage

**CORS Configuration**:
- Origins controlled via `ALLOWED_ORIGINS` env var (comma-separated)
- Credentials allowed for cookie-based auth
- Default: `http://localhost:5173` (development)

**Token Authentication** (supports both methods):
1. **httpOnly Cookies** (preferred): Tokens set as secure cookies on login
2. **Authorization Header** (backward compatible): `Bearer <token>`

**WebSocket Authentication**:
1. **Cookies** (preferred): Reads `access_token` cookie
2. **Query Parameter** (backward compatible): `?token=<token>`

**Rate Limiting**:
- Login: 5 attempts per 15 minutes
- Registration: 3 per hour
- Verification resend: 3 per 15 minutes

---

## Web App (apps/web) {#web}

### Frontend Routes

```typescript
// Public routes
/login              → LoginPage
/register           → RegisterPage
/verify-email       → VerifyEmailPage (accepts ?token=... query param)

// Protected routes (require authentication)
/                   → Main app (server list, channels, messages)
/invite/:code       → Join server via invite link
```

### State Stores (Zustand)

```typescript
// src/stores/auth.ts
interface AuthStore {
  user: User | null;
  isAuthenticated: boolean;
  register: (email: string, username: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

// src/stores/servers.ts
interface ServersStore {
  servers: Server[];
  activeServer: Server | null;
  setActiveServer: (id: string) => void;
  fetchServers: () => Promise<void>;
  createServer: (name: string) => Promise<Server>;
}

// src/stores/channels.ts
interface ChannelsStore {
  channels: Map<string, Channel[]>; // serverId → channels
  activeChannel: Channel | null;
  setActiveChannel: (id: string) => void;
  fetchChannels: (serverId: string) => Promise<void>;
}

// src/stores/messages.ts
interface MessagesStore {
  messages: Map<string, Message[]>; // channelId → messages
  sendMessage: (channelId: string, content: string) => Promise<void>;
  fetchMessages: (channelId: string, cursor?: string) => Promise<void>;
}

// src/stores/search.ts (F010)
interface SearchStore {
  isOpen: boolean;
  query: string;
  results: SearchResult[];
  total: number;
  loading: boolean;
  error: string | null;
  filters: SearchFilters;
  open: () => void;
  close: () => void;
  setQuery: (query: string) => void;
  setFilters: (filters: Partial<SearchFilters>) => void;
  search: () => Promise<void>;
  loadMore: () => Promise<void>;
}
```

---

## Chat Service (services/chat) {#chat}

Handles all text communication: messages, channels, categories, and search.
Gateway proxies all chat-related requests to this service via HTTP.

### Internal API

```typescript
// Called by Gateway via HTTP client (apps/gateway/src/lib/chat-client.ts)
// No auth - Gateway already authenticated the request

// Messages
POST   /messages
  body: { channelId: string; authorId: string; content: string; fileIds?: string[]; nonce?: string }
  → Message

GET    /messages/:messageId
  query: { userId: string }
  → Message

GET    /messages/channel/:channelId
  query: { userId: string; limit?: number; before?: string; after?: string }
  → { messages: Message[]; cursor?: string }

PATCH  /messages/:messageId
  body: { userId: string; content: string }
  → Message

DELETE /messages/:messageId
  body: { userId: string }
  → { success: boolean }

// Channels
GET    /channels/server/:serverId
  query: { userId: string }
  → Channel[]

GET    /channels/:channelId
  query: { userId: string }
  → Channel

GET    /channels/:channelId/info
  → { id: string; serverId: string } (no auth, for pub/sub)

POST   /channels
  body: { serverId: string; userId: string; name: string; type: string; categoryId?: string }
  → Channel

PATCH  /channels/:channelId
  body: { userId: string; name?: string; topic?: string; categoryId?: string }
  → Channel

DELETE /channels/:channelId
  body: { userId: string }
  → { success: boolean }

// Categories
POST   /channels/categories
  body: { serverId: string; userId: string; name: string }
  → Category

PATCH  /channels/categories/:categoryId
  body: { userId: string; name?: string; position?: number }
  → Category

DELETE /channels/categories/:categoryId
  body: { userId: string }
  → { success: boolean }

// Search
GET    /search
  query: { userId: string; serverId: string; q: string; channelId?: string; authorId?: string; before?: string; after?: string; hasFile?: boolean; hasLink?: boolean; limit?: number; offset?: number }
  → { total: number; results: SearchResult[] }
```

### Events Published (Redis)

```typescript
// Channel: server:{serverId}:messages
type MessageEvent =
  | { type: 'message:new'; message: Message }
  | { type: 'message:updated'; message: Message }
  | { type: 'message:deleted'; messageId: string; channelId: string };
```

---

## Media Service (services/media) {#media}

### Internal API

```typescript
// Called by Gateway

POST   /rooms/:channelId/join
  body: { userId: string; serverId: string }
  → { token: string; url: string }

POST   /rooms/:channelId/leave
  body: { userId: string }
  → { success: boolean }

GET    /rooms/:channelId/participants
  → { participants: Participant[] }

POST   /rooms/:channelId/screen-share/start
  body: { userId: string }
  → { success: boolean }

POST   /rooms/:channelId/screen-share/stop
  body: { userId: string }
  → { success: boolean }
```

### Events Published (Redis)

```typescript
// Channel: server:{serverId}:voice
type VoiceEvent =
  | { type: 'voice:join'; userId: string; channelId: string }
  | { type: 'voice:leave'; userId: string; channelId: string }
  | { type: 'voice:mute'; userId: string; muted: boolean }
  | { type: 'voice:screen'; userId: string; sharing: boolean };
```

---

## Plugin Runtime (services/plugins) {#plugins} 🚧 Planned

### Internal API (🚧 Planned)

```typescript
// Plugin lifecycle
POST   /plugins/install
  body: { serverId: string; pluginId: string; version: string }
  → Plugin

DELETE /plugins/:pluginId/servers/:serverId
  → { success: boolean }

GET    /plugins/servers/:serverId
  → Plugin[]

// Plugin execution
POST   /plugins/:pluginId/execute
  body: { event: PluginEvent; context: PluginContext }
  → { result: unknown }
```

### Plugin API (available to plugins)

```typescript
interface PluginAPI {
  // Messaging
  sendMessage(channelId: string, content: string): Promise<void>;

  // Storage
  storage: {
    get<T>(key: string): Promise<T | null>;
    set<T>(key: string, value: T): Promise<void>;
    delete(key: string): Promise<void>;
  };

  // Events
  on(event: string, handler: (data: unknown) => void): void;

  // UI
  registerCommand(name: string, handler: CommandHandler): void;
  registerPanel(config: PanelConfig): void;
}
```

---

## Bot Framework (services/bots) {#bots} 🚧 Planned

### Internal API (🚧 Planned)

```typescript
// Bot lifecycle
POST   /bots
  body: { serverId: string; name: string; config: BotConfig }
  → Bot

GET    /bots/servers/:serverId
  → Bot[]

PATCH  /bots/:botId
  body: Partial<BotConfig>
  → Bot

DELETE /bots/:botId
  → { success: boolean }

// Bot execution
POST   /bots/:botId/message
  body: { message: Message; context: BotContext }
  → { response?: string; actions?: BotAction[] }
```

### LLM Connector Interface

```typescript
interface LLMConnector {
  readonly provider: 'openai' | 'anthropic' | 'custom';

  chat(params: {
    messages: ChatMessage[];
    tools?: Tool[];
    maxTokens?: number;
  }): Promise<ChatResponse>;

  stream(params: {
    messages: ChatMessage[];
    onChunk: (chunk: string) => void;
  }): Promise<void>;
}
```

---

## Shared Types (packages/types)

### Core Entities

```typescript
// packages/types/src/entities/

interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  status: PresenceStatus;
  createdAt: Date;
}

interface Server {
  id: string;
  name: string;
  iconUrl?: string;
  ownerId: string;
  createdAt: Date;
}

interface Channel {
  id: string;
  serverId: string;
  categoryId?: string;
  name: string;
  type: 'text' | 'voice';
  position: number;
  createdAt: Date;
}

interface Message {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  editedAt?: Date;
  createdAt: Date;
}

interface Member {
  userId: string;
  serverId: string;
  nickname?: string;
  roleIds: string[];
  joinedAt: Date;
}

interface Role {
  id: string;
  serverId: string;
  name: string;
  color?: string;
  permissions: bigint;
  position: number;
}

type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';

// Search (F010)
interface SearchResult {
  message: { id: string; content: string; editedAt: string | null; createdAt: string };
  highlights: string[];  // Matched snippets with <mark> tags
  channel: { id: string; name: string };
  author: { id: string; username: string; displayName: string; avatarUrl: string | null };
}

interface SearchFilters {
  channelId?: string;
  authorId?: string;
  before?: string;
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
}

// Direct Messages (F013)
interface DMConversation {
  id: string;
  isGroup: boolean;
  name: string | null;        // Only for group DMs
  iconUrl: string | null;     // Only for group DMs
  creatorId: string;
  lastMessageAt: Date | null;
  lastMessagePreview: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DMConversationPreview extends DMConversation {
  participants: DMParticipantInfo[];
  unreadCount?: number;
}

interface DMParticipantInfo {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

interface DMMessage {
  id: string;
  conversationId: string;
  authorId: string;
  content: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

interface DMMessageWithAuthor extends DMMessage {
  author: { id: string; username: string; avatarUrl: string | null };
  attachments?: FileAttachment[];
  reactions?: ReactionSummary[];
}

interface UserSearchResult {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}
```
