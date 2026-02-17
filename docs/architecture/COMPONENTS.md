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

// Read State (F035)
GET    /channels/:id/read-state          → { ok: boolean; value: ChannelReadStateInfo | null }
PUT    /channels/:id/read-state          → { ok: boolean; value: ChannelReadStateInfo }
       // Body: { upToMessageId?: string }
GET    /servers/:id/unread-counts        → { ok: boolean; value: UnreadCount[] }
       // UnreadCount: { channelId, unreadCount, hasUnread, mentionCount (F036), hasMention (F036) }

// Threads (F011)
POST   /messages/:id/thread              → { thread: ThreadWithPreview, firstReply: Message }
       // Body: { content: string, name?: string, nonce?: string }
GET    /threads/:id                      → { thread: ThreadWithPreview }
GET    /threads/:id/messages             → { messages: ThreadMessage[], hasMore: boolean }
POST   /threads/:id/messages             → { message: ThreadMessage, replyCount: number }
       // Body: { content: string, fileIds?: string[], nonce?: string }
GET    /channels/:id/threads             → { threads: ThreadWithPreview[] }
POST   /threads/:id/archive              → { threadId: string, channelId: string }
POST   /threads/summaries                → { summaries: Record<string, ThreadSummary> }
       // Body: { messageIds: string[] } - batch load thread summaries for messages

// Search (F010)
GET    /servers/:id/search         → { total: number, results: SearchResult[] }
  // Query params: q (required), channelId?, authorId?, before?, after?, hasFile?, hasLink?, limit?, offset?

// Message Streaming (F037)
POST   /channels/:channelId/messages/stream      → { streamId: string, messageId: string }
       // Auth: JWT cookie. Creates message in DB, stores stream state in Redis.
       // Enforces: one active stream per user per channel (409 STREAM_CONFLICT)
POST   /messages/stream/:streamId                → { totalLength: number }
       // Body: { content: string }
       // Appends content to stream. Throttled pub/sub (150ms). Max 16K chars, 5 min duration.
POST   /messages/stream/:streamId/end            → { messageId: string }
       // Finalizes message in DB, publishes streaming:end, cleans up Redis.
       // Body: { components?: ComponentMessage } — optional GenUI blocks (F044)

// Component Interactions (F044 — GenUI)
// Note: message create/update bodies also accept optional `components` field
POST   /messages/component-interaction          → { ok: true; published: true }
       // Body: { messageId, channelId, userId, username, action, kind, values?, fields? }
       // Internal route — proxied from Gateway WS handler, not called directly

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
GET    /servers/:id/members/search → { members: MemberSearchResult[] }  // F036: @mention autocomplete
       // Query: q (search term), limit? (default 8, max 20)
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

// User Account
GET    /users/@me                               → { data: User }
       // Returns current authenticated user with latest isGlobalAdmin status
       // Used during token refresh to detect real-time admin role changes
PATCH  /users/@me                               → { data: User }
       // Body: { displayName?: string (1-64 chars), customStatus?: string|null (0-128 chars) }
       // Updates user profile fields (F034)
POST   /users/@me/avatar                        → { data: { avatarUrl: string } }
       // Body: multipart/form-data with 'avatar' field (PNG/JPEG/GIF, max 8MB)
       // Resizes to 256x256 square JPEG (F034)
DELETE /users/@me/avatar                        → { data: { avatarUrl: null } }
       // Removes user avatar (F034)
POST   /users/me/password                       → { success: boolean }
       // Body: { currentPassword: string (SHA-256 hash), newPassword: string (SHA-256 hash) }
       // Rate limiting: 5 attempts per hour

// Global Admin System (F020) - Protected by globalAdminMiddleware
// Rate limiting: User list (20/min), User actions (10/min), Grant/Revoke (5/5min), Stats (30/min)
GET    /admin/users                             → { users: UserWithActivity[], total: number, hasMore: boolean }
       // Query: search?, verified?, suspended?, admin?, limit? (default 20), offset? (default 0)
       // UserWithActivity: { user: User, isGlobalAdmin: boolean, suspendedAt: Date|null, suspendedUntil: Date|null, lastLoginAt: Date|null, loginCount: number, serverCount: number }
POST   /admin/users                             → { user: AdminUserInfo }
       // Body: { email: string, username: string, password: string, grantGlobalAdmin?: boolean }
GET    /admin/users/:id                         → { user: AdminUserInfo, activity: UserActivity[], serverCount: number }
PATCH  /admin/users/:id/suspend                 → { suspension: UserSuspension }
       // Body: { reason: string, expiresAt?: string (ISO8601) }
PATCH  /admin/users/:id/unsuspend               → { success: boolean }
POST   /admin/users/:id/force-reset             → { success: boolean }
POST   /admin/users/:id/grant-admin             → { globalAdmin: GlobalAdmin }
DELETE /admin/users/:id/revoke-admin            → { success: boolean }

GET    /admin/servers                           → { servers: ServerSummary[], total: number, hasMore: boolean }
       // Query: search?, limit? (default 20), offset? (default 0)

GET    /admin/stats                             → { stats: PlatformStats }
GET    /admin/activity                          → { logs: GlobalActivityLog[], total: number, hasMore: boolean }
       // Query: actionType?, limit? (default 50), offset? (default 0)

// Plugin UI (F021f)
GET    /servers/:id/plugins/commands              → { serverId: string, commands: PluginCommand[] }
GET    /servers/:id/plugins/panels                → { serverId: string, panels: PluginPanel[] }
POST   /servers/:id/plugins/commands/:name/execute → { commandName, pluginId, result, executionTimeMs }
       // Body: { args?: Record<string, unknown> }
POST   /servers/:id/plugins/panels/:panelId/render → { panelId, pluginId, title, position, html, executionTimeMs }
       // Body: { data?: Record<string, unknown> }
POST   /servers/:id/plugins/panels/:panelId/action → { panelId, pluginId, html, executionTimeMs }
       // Body: { action: string, data?: Record<string, string> }
POST   /servers/:id/plugins/panels/:panelId/show  → { panelId, pluginId, broadcast: true }
       // Body: { data?: Record<string, unknown> }
       // Broadcasts plugin:show_panel event via Redis to all connected users
       // Rate limited: 30 calls per 60s per installed plugin (shared with sandbox)

// Soundboard (F027)
POST   /servers/:id/sounds                       → { sound: ServerSoundWithUrl }
       // Body: FormData with file (audio, max 5MB/30s), name
       // Permission: MANAGE_SOUNDBOARD
GET    /servers/:id/sounds                       → { sounds: ServerSoundWithUrl[] }
       // Permission: USE_SOUNDBOARD
GET    /sounds/:id                               → { sound: ServerSoundWithUrl }
       // Permission: USE_SOUNDBOARD
PATCH  /sounds/:id                               → { sound: ServerSoundWithUrl }
       // Body: { name?: string, volume?: number }
       // Permission: MANAGE_SOUNDBOARD or owner
DELETE /sounds/:id                               → { success: boolean }
       // Permission: MANAGE_SOUNDBOARD or owner
POST   /sounds/:id/play                          → { success: boolean }
       // Records playback, increments playCount
POST   /sounds/:id/favorite                      → { success: boolean }
       // Permission: USE_SOUNDBOARD
DELETE /sounds/:id/favorite                      → { success: boolean }
       // Permission: USE_SOUNDBOARD
GET    /servers/:id/sounds/favorites             → { favoriteIds: string[] }
       // Permission: USE_SOUNDBOARD

// Agent Profile Management (F045)
POST   /servers/:serverId/agents             → AgentProfile
       // Body: { username, displayName?, description?, capabilities? }
GET    /servers/:serverId/agents             → AgentProfile[]
GET    /agents/:userId                       → AgentProfile
PATCH  /agents/:userId                       → AgentProfile
       // Owner only. Body: { displayName?, description?, capabilities? }
DELETE /agents/:userId                       → { deleted: true }
       // Owner only.
GET    /servers/:serverId/settings/agents    → AgentServerSettings
PATCH  /servers/:serverId/settings/agents    → AgentServerSettings
       // Server owner only. Body: { agentsEnabled?, maxAgentsPerUser? }

// API Token Management (F045)
POST   /tokens                               → { token: string, ...ApiTokenInfo }
       // Body: { name, scopes, expiresAt? }. Full token returned ONCE.
GET    /tokens                               → ApiToken[]
       // Lists user's tokens (prefix only, no full token)
DELETE /tokens/:tokenId                      → { ok: true }
       // Revokes token (soft delete)

// Agent Status (F045)
PUT    /agents/:userId/status                → { ok: true }
       // Token auth, scope: agent:status. Body: { text, color? }
GET    /agents/activity                      → { events: ActivityEvent[], hasMore: boolean }
GET    /agents/:userId/activity              → { events: ActivityEvent[], hasMore: boolean }

// Artifacts (F045)
POST   /artifacts                            → Artifact
       // Token auth, scope: agent:artifacts. Body: { serverId, channelId?, type, title, summary?, content, metadata? }
GET    /artifacts                            → { artifacts: Artifact[], hasMore: boolean }
       // Query: serverId?, channelId?, authorId?, type?, limit?
GET    /artifacts/:id                        → Artifact
PUT    /artifacts/:id                        → Artifact
       // Author only. Body: { title?, summary?, content?, metadata?, pinned? }
DELETE /artifacts/:id                        → { deleted: true }
GET    /artifacts/:id/render                 → HTML (sandboxed, no auth)
```

### WebSocket Events

```typescript
// Client → Server
interface ClientToServerEvents {
  "message:send": (payload: { channelId: string; content: string }) => void;
  "message:edit": (payload: { messageId: string; content: string }) => void;
  "message:delete": (payload: { messageId: string }) => void;
  "typing:start": (payload: { channelId: string }) => void;
  "typing:stop": (payload: { channelId: string }) => void;
  "presence:update": (payload: { status: PresenceStatus }) => void;
  // Reactions (F012)
  "reaction:add": (payload: { messageId: string; emoji: string }) => void;
  "reaction:remove": (payload: { messageId: string; emoji: string }) => void;
  // Pinned Messages (F016)
  "message:pin": (payload: { messageId: string }) => void;
  "message:unpin": (payload: { messageId: string }) => void;
  // Threads (F011)
  "thread:create": (payload: {
    messageId: string;
    content: string;
    name?: string;
    nonce: string;
  }) => void;
  "thread:reply": (payload: {
    threadId: string;
    content: string;
    nonce: string;
  }) => void;
  // Direct Messages (F013)
  "dm:send": (payload: {
    conversationId: string;
    content: string;
    nonce?: string;
    fileIds?: string[];
  }) => void;
  "dm:edit": (payload: { messageId: string; content: string }) => void;
  "dm:delete": (payload: { messageId: string }) => void;
  "dm:typing": (payload: { conversationId: string }) => void;
  "dm:reaction:add": (payload: { messageId: string; emoji: string }) => void;
  "dm:reaction:remove": (payload: { messageId: string; emoji: string }) => void;
  // Visual Effects (F028)
  "effect:trigger": (payload: {
    channelId: string;
    effectType: VisualEffectType;
  }) => void;
  // Soundboard (F027)
  "sound:play": (payload: { channelId: string; soundId: string }) => void;
  // Component Interactions (F044 — GenUI)
  "component:interaction": (payload: {
    messageId: string;
    channelId: string;
    action: string;
    kind: "button" | "select" | "modal-submit";
    values?: string[]; // for select
    fields?: Record<string, string>; // for modal-submit
  }) => void;
}

// Event Delivery Model:
// Events with Redis pub/sub broadcast (message:send/edit/delete, reaction:add/remove,
// message:pin/unpin, thread:create/reply, dm:send) only send direct ws.send() for
// errors. Success events arrive solely via Redis pub/sub to avoid duplicate delivery.
// All other events (voice, presence, stream, game, etc.) still use direct ws.send().

// Server → Client
interface ServerToClientEvents {
  // Messages (F004)
  "message:new": (message: Message & { streaming?: boolean }) => void;
  "message:updated": (message: Message) => void;
  "message:deleted": (payload: {
    messageId: string;
    channelId: string;
  }) => void;
  "typing:update": (payload: { channelId: string; users: string[] }) => void;

  // Message Streaming (F037)
  "message:streaming:update": (payload: {
    channelId: string;
    messageId: string;
    content: string; // accumulated content (not delta)
  }) => void;
  "message:streaming:end": (payload: {
    channelId: string;
    messageId: string;
    finalContent: string;
    components?: ComponentMessage; // F044: optional GenUI blocks on finalization
  }) => void;

  // Component Interactions (F044 — GenUI)
  "component:interaction": (payload: {
    messageId: string;
    channelId: string;
    userId: string;
    username: string;
    action: string;
    kind: "button" | "select" | "modal-submit";
    values?: string[];
    fields?: Record<string, string>;
  }) => void;

  // Agent Status Updates (F042)
  "agent:status:update": (payload: {
    channelId: string;
    userId: string;
    username: string;
    text: string; // "" = clear
    color: string; // "primary"|"success"|"warning"|"info"|"error"
  }) => void;

  // Reactions (F012)
  "reaction:added": (payload: {
    messageId: string;
    emoji: string;
    userId: string;
    username: string;
  }) => void;
  "reaction:removed": (payload: {
    messageId: string;
    emoji: string;
    userId: string;
  }) => void;

  // Pinned Messages (F016)
  "message:pinned": (payload: {
    messageId: string;
    channelId: string;
    pinnedBy: { id: string; username: string };
    pinnedAt: string;
  }) => void;
  "message:unpinned": (payload: {
    messageId: string;
    channelId: string;
  }) => void;

  // Threads (F011)
  "thread:created": (payload: {
    thread: ThreadWithPreview;
    firstReply: Message;
  }) => void;
  "thread:reply": (payload: {
    threadId: string;
    channelId: string;
    parentMessageId: string;
    message: ThreadMessage;
    replyCount: number;
    nonce?: string;
  }) => void;
  "thread:updated": (payload: {
    threadId: string;
    channelId: string;
    parentMessageId: string;
    replyCount: number;
    lastReplyAt: string;
    lastReplyAuthorId: string;
  }) => void;
  "thread:archived": (payload: {
    threadId: string;
    channelId: string;
    parentMessageId: string;
  }) => void;

  // Roles (F005)
  "role:created": (payload: { serverId: string; role: Role }) => void;
  "role:updated": (payload: { serverId: string; role: Role }) => void;
  "role:deleted": (payload: { serverId: string; roleId: string }) => void;
  "roles:reordered": (payload: {
    serverId: string;
    positions: Array<{ id: string; position: number }>;
  }) => void;
  "member:roles_updated": (payload: {
    serverId: string;
    member: Member;
  }) => void;
  "channel:override_updated": (payload: {
    channelId: string;
    roleId: string;
    override: ChannelOverride;
  }) => void;
  "channel:override_deleted": (payload: {
    channelId: string;
    roleId: string;
  }) => void;

  // Channel/Category CRUD (real-time sync)
  "channel:create": (payload: {
    serverId: string;
    channelId: string;
    name: string;
    channelType: "text" | "voice";
    categoryId: string | null;
    topic: string | null;
    position: number;
    createdAt: string; // ISO 8601
  }) => void;
  "channel:update": (payload: {
    serverId: string;
    channelId: string;
    name: string;
    channelType: "text" | "voice";
    categoryId: string | null;
    topic: string | null;
    position: number;
  }) => void;
  "channel:delete": (payload: { serverId: string; channelId: string }) => void;
  "channels:reorder": (payload: {
    serverId: string;
    positions: Array<{
      id: string;
      position: number;
      categoryId?: string | null;
    }>;
  }) => void;
  "category:create": (payload: {
    serverId: string;
    categoryId: string;
    name: string;
    position: number;
    createdAt: string; // ISO 8601
  }) => void;
  "category:update": (payload: {
    serverId: string;
    categoryId: string;
    name: string;
    position: number;
  }) => void;
  "category:delete": (payload: {
    serverId: string;
    categoryId: string;
  }) => void;

  // Audit Logs (F017)
  "audit:log_entry": (payload: {
    serverId: string;
    entry: AuditLogEntryWithActor;
  }) => void;

  // Presence & Voice
  "presence:update": (payload: {
    userId: string;
    status: PresenceStatus;
  }) => void;
  "voice:state": (payload: VoiceState) => void;
  "member:join": (member: Member) => void;
  "member:leave": (payload: { serverId: string; userId: string }) => void;

  // Direct Messages (F013)
  "dm:message:new": (payload: {
    message: DMMessageWithAuthor;
    nonce?: string;
  }) => void;
  "dm:message:updated": (payload: { message: DMMessageWithAuthor }) => void;
  "dm:message:deleted": (payload: {
    conversationId: string;
    messageId: string;
  }) => void;
  "dm:typing:update": (payload: {
    conversationId: string;
    users: { userId: string; username: string }[];
  }) => void;
  "dm:reaction:added": (payload: {
    conversationId: string;
    messageId: string;
    emoji: string;
    userId: string;
    username: string;
  }) => void;
  "dm:reaction:removed": (payload: {
    conversationId: string;
    messageId: string;
    emoji: string;
    userId: string;
  }) => void;
  "dm:conversation:new": (payload: {
    conversation: DMConversationPreview;
  }) => void;

  // Visual Effects (F028)
  "effect:triggered": (payload: { effect: VisualEffect }) => void;
  // Soundboard (F027)
  "sound:played": (payload: {
    channelId: string;
    serverId: string;
    sound: {
      id: string;
      name: string;
      url: string;
      volume: number;
      duration: number;
    };
    playedBy: { userId: string; username: string };
  }) => void;

  // Native Agent Integration (F045)
  "agent:activity": (payload: {
    serverId: string;
    event: ActivityEvent;
  }) => void;
  "artifact:created": (payload: {
    serverId: string;
    artifact: Artifact;
  }) => void;
  "artifact:updated": (payload: {
    serverId: string;
    artifact: Artifact;
  }) => void;
  "artifact:deleted": (payload: {
    serverId: string;
    artifactId: string;
  }) => void;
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

**Token Authentication** (supports multiple methods):

1. **httpOnly Cookies** (preferred): Tokens set as secure cookies on login
2. **X-Auth-Token Header** (recommended for API calls): Raw JWT token without prefix
3. **Authorization Header** (fallback): `Bearer <token>` - Note: stripped by Traefik basic-auth in staging

**WebSocket Authentication**:

1. **Cookies** (preferred): Reads `access_token` cookie
2. **Query Parameter** (required when basic-auth enabled): `?token=<token>`

> **Note**: In staging environments with Traefik basic-auth, use `X-Auth-Token` header instead of
> `Authorization: Bearer`. The basic-auth middleware strips the Authorization header after validation.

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
  register: (
    email: string,
    username: string,
    password: string,
  ) => Promise<void>;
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
  | { type: "message:new"; message: Message; streaming?: boolean }
  | { type: "message:updated"; message: Message }
  | { type: "message:deleted"; messageId: string; channelId: string }
  | {
      type: "message:streaming:update";
      channelId: string;
      messageId: string;
      content: string;
    }
  | {
      type: "message:streaming:end";
      channelId: string;
      messageId: string;
      finalContent: string;
    };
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
  | { type: "voice:join"; userId: string; channelId: string }
  | { type: "voice:leave"; userId: string; channelId: string }
  | { type: "voice:mute"; userId: string; muted: boolean }
  | { type: "voice:screen"; userId: string; sharing: boolean };
```

---

## Bomberman Service (services/bomberman) {#bomberman}

**Status**: ✅ Implemented (F029)
**Port**: 3005
**Runtime**: Bun
**Dependencies**: PostgreSQL (game maps, sessions, stats), Redis (pub/sub for real-time events), Gateway (WebSocket relay)

### Purpose

Real-time multiplayer Bomberman game for Commune with support for up to 8 concurrent players. Runs a dedicated 60 tick/second game loop to overcome plugin sandbox CPU limitations.

### Internal REST API

Called by Gateway WebSocket handlers. Not exposed publicly.

```typescript
// Base URL: http://localhost:3005

// Health check
GET    /health                                   → { status: 'ok', service: 'bomberman', activeGames: number }

// Game management (called by Gateway via WebSocket)
POST   /internal/create                          → { ok: boolean, game?: GameLobby, error?: string }
       // Body: { channelId, serverId, hostId, hostUsername, hostAvatarUrl, mapId?, settings? }
POST   /internal/join                            → { ok: boolean, player?: LobbyPlayer, error?: string }
       // Body: { gameId, playerId, username, avatarUrl }
POST   /internal/leave                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/ready                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, ready: boolean }
POST   /internal/start                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/input                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, type: 'move'|'stop_move'|'bomb', direction?, sequence }

// Game queries
GET    /internal/game/:id                        → { ok: boolean, lobby?: GameLobby, state?: GameState }
GET    /internal/channel/:channelId/games        → { ok: boolean, games: GameInfo[] }
GET    /internal/player/:playerId/game           → { ok: boolean, game?: GameInfo }

// Public APIs (leaderboards, maps)
GET    /stats/:serverId                          → { ok: boolean, leaderboard: LeaderboardEntry[] }
       // Query: gameType?, limit?
GET    /stats/:serverId/:userId                  → { ok: boolean, stats: PlayerStats }
GET    /maps/:serverId                           → { ok: boolean, maps: MapInfo[] }
```

### Redis Pub/Sub Events (Published by Bomberman Service)

```typescript
// Channel: game:{serverId}:events
type GameEvent =
  | { type: "game:created"; game: GameLobby }
  | { type: "game:player_joined"; gameId: string; player: LobbyPlayer }
  | { type: "game:player_left"; gameId: string; playerId: string }
  | {
      type: "game:player_ready";
      gameId: string;
      playerId: string;
      ready: boolean;
    }
  | { type: "game:started"; gameId: string; state: GameState }
  | { type: "game:state"; gameId: string; tick: number; delta: GameStateDelta }
  | { type: "game:bomb_placed"; gameId: string; bomb: Bomb }
  | {
      type: "game:explosion";
      gameId: string;
      explosion: Explosion;
      destroyedBlocks: SpawnPoint[];
      killedPlayers: string[];
      spawnedPowerUps: PowerUp[];
    }
  | {
      type: "game:player_died";
      gameId: string;
      playerId: string;
      killedBy: string;
    }
  | {
      type: "game:powerup_collected";
      gameId: string;
      playerId: string;
      powerUp: PowerUp;
    }
  | {
      type: "game:ended";
      gameId: string;
      winnerId: string | null;
      stats: GameEndStats;
    };
```

### Architecture Notes

- **Game Loop**: Runs at 60 ticks/second, broadcasts state updates at 20/second for bandwidth efficiency
- **Client Prediction**: Frontend predicts movement locally, reconciles with server state using input sequences
- **Physics**: Grid-based collision detection with smooth fractional positioning for movement interpolation
- **Bomb System**: 180-tick (3 second) fuse, cross-pattern explosion with destructible block clearing
- **Power-up System**: 25% spawn chance on block destruction, collected on player collision

### Implementation Files

- `src/index.ts` - Hono server entry point
- `src/engine/game-loop.ts` - 60 tick/sec game loop, state broadcasting
- `src/engine/physics.ts` - Collision detection, movement validation
- `src/engine/bomb-system.ts` - Bomb placement, explosion logic
- `src/engine/powerup-system.ts` - Power-up spawning and collection
- `src/sessions/session-manager.ts` - Active game instance tracking
- `src/maps/map-loader.ts` - Map loading with caching
- `src/routes/internal-routes.ts` - Gateway API endpoints
- `src/routes/stats-routes.ts` - Leaderboard endpoints
- `src/routes/map-routes.ts` - Map list endpoints
- `src/lib/pubsub.ts` - Redis publishing helpers

---

## Settlers Service (services/settlers) {#settlers}

**Status**: ✅ Implemented (F033)
**Port**: 3006
**Runtime**: Bun
**Dependencies**: Redis (pub/sub for real-time events), Gateway (WebSocket relay)

### Purpose

Turn-based multiplayer Settlers of Catan-style game themed for Mars colonization. Supports 3-6 players with hex-based board, resource collection, trading, and terraforming mechanics.

### Internal REST API

Called by Gateway WebSocket handlers. Not exposed publicly.

```typescript
// Base URL: http://localhost:3006

// Health check
GET    /health                                   → { status: 'ok', service: 'settlers', activeGames: number }

// Game management (called by Gateway via WebSocket)
POST   /internal/create                          → { ok: boolean, game?: SettlersGameLobby, error?: string }
       // Body: { channelId, serverId, hostId, hostUsername, hostAvatarUrl, mapId?, settings? }
POST   /internal/join                            → { ok: boolean, player?: SettlersLobbyPlayer, error?: string }
       // Body: { gameId, playerId, username, avatarUrl }
POST   /internal/leave                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/ready                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, ready: boolean }
POST   /internal/start                           → { ok: boolean, state?: SettlersGameState, error?: string }
       // Body: { gameId, playerId }
POST   /internal/roll-dice                       → { ok: boolean, error?: string }
       // Body: { gameId, playerId }
POST   /internal/build                           → { ok: boolean, error?: string }
       // Body: { gameId, playerId, structureType, location }
POST   /internal/move-dust-storm                 → { ok: boolean, error?: string }
       // Body: { gameId, playerId, targetHex, stealFromPlayerId? }
POST   /internal/discard                         → { ok: boolean, error?: string }
       // Body: { gameId, playerId, resources }
POST   /internal/end-turn                        → { ok: boolean, error?: string }
       // Body: { gameId, playerId }

// Trading endpoints
POST   /internal/trade/propose                   → { ok: boolean, error?: string }
POST   /internal/trade/respond                   → { ok: boolean, error?: string }
POST   /internal/trade/complete                  → { ok: boolean, error?: string }
POST   /internal/trade/cancel                    → { ok: boolean, error?: string }
POST   /internal/bank-trade                      → { ok: boolean, error?: string }

// Tech card endpoints
POST   /internal/buy-tech-card                   → { ok: boolean, error?: string }
POST   /internal/play-tech-card                  → { ok: boolean, error?: string }

// Reconnection support
GET    /internal/player/:playerId/can-reconnect  → { canReconnect: boolean, gameId?: string, timeRemaining?: number }
POST   /internal/reconnect                       → { ok: boolean, instance?: SettlersGameInstance, reconnected: boolean }
       // Body: { playerId, username, avatarUrl }
POST   /internal/disconnect                      → { ok: boolean, error?: string }
       // Body: { gameId, playerId }

// Game queries
GET    /internal/game/:id                        → { ok: boolean, lobby?: SettlersGameLobby, state?: SettlersGameState }
GET    /internal/player/:playerId/game           → { ok: boolean, game?: { id: string } | null }
```

### Redis Pub/Sub Events (Published by Settlers Service)

```typescript
// Channel: settlers:{serverId}:events
type SettlersEvent =
  | { type: "settlers:lobby_update"; game: SettlersGameLobby }
  | {
      type: "settlers:player_joined";
      gameId: string;
      player: SettlersLobbyPlayer;
    }
  | { type: "settlers:player_left"; gameId: string; playerId: string }
  | {
      type: "settlers:player_ready";
      gameId: string;
      playerId: string;
      ready: boolean;
    }
  | { type: "settlers:game_started"; gameId: string; state: SettlersGameState }
  | { type: "settlers:state_update"; gameId: string; state: SettlersGameState }
  | {
      type: "settlers:dice_rolled";
      gameId: string;
      dice1: number;
      dice2: number;
      playerId: string;
    }
  | {
      type: "settlers:resources_collected";
      gameId: string;
      distributions: ResourceDistribution[];
    }
  | {
      type: "settlers:structure_built";
      gameId: string;
      structure: Structure;
      playerId: string;
    }
  | {
      type: "settlers:dust_storm_moved";
      gameId: string;
      hex: HexCoord;
      stolenResource?: { from: string; to: string; resource: ResourceType };
    }
  | { type: "settlers:trade_proposed"; gameId: string; trade: TradeOffer }
  | { type: "settlers:trade_completed"; gameId: string; tradeId: string }
  | { type: "settlers:turn_ended"; gameId: string; nextPlayerId: string }
  | {
      type: "settlers:game_over";
      gameId: string;
      winnerId: string;
      finalScores: PlayerScore[];
    };
```

### Architecture Notes

- **State Machine**: Turn-based phases (setup → roll → dust storm → trade/build → end turn)
- **Hex Coordinates**: Axial coordinate system (q, r) for hex math
- **Board Generation**: Randomized terrain and number placement following Catan rules
- **Placement Validation**: Distance rule, connection requirements, upgrade eligibility
- **Victory Conditions**: 10 VP (3-4 players) or 12 VP (5-6 players)

### Implementation Files

- `src/index.ts` - Hono server entry point
- `src/engine/game-engine.ts` - Main game orchestration
- `src/engine/state-machine.ts` - Phase transitions
- `src/engine/board-generator.ts` - Random board setup
- `src/engine/hex-math.ts` - Axial coordinate utilities
- `src/engine/dice.ts` - Rolling & resource distribution
- `src/engine/placement-validator.ts` - Build rules validation
- `src/engine/terraforming.ts` - Terraforming track system
- `src/engine/technology-deck.ts` - Tech cards management
- `src/engine/trade-manager.ts` - Player-to-player trading
- `src/engine/trading-post.ts` - Bank/port trades
- `src/engine/victory-checker.ts` - VP calculation
- `src/engine/helpers.ts` - Player lookup utilities
- `src/engine/tech-deck-storage.ts` - Tech deck memory management
- `src/sessions/session-manager.ts` - Game instance tracking with reconnection
- `src/routes/internal-routes.ts` - Gateway API endpoints
- `src/lib/pubsub.ts` - Redis publishing helpers
- `src/lib/event-emitter.ts` - Pub/sub abstraction layer
- `src/lib/validation.ts` - Zod request validation schemas

---

## Plugin Runtime (services/plugins) {#plugins}

**Status**: ✅ Partial (F021a-f complete, F021g pending)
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

---

## Bot Framework (services/bots) {#bots} ✅ F024a

Webhook-based bot framework. External bots register a webhook URL and receive message events via HTTP POST.

### Gateway API (auth required)

```typescript
// Bot CRUD
POST   /api/v1/servers/:serverId/bots
  body: { name: string; webhookUrl: string; description?: string; config?: BotConfig }
  → Bot

GET    /api/v1/servers/:serverId/bots
  → BotPublic[]

GET    /api/v1/bots/:botId
  → Bot

PATCH  /api/v1/bots/:botId
  body: { name?: string; webhookUrl?: string; enabled?: boolean; config?: BotConfig }
  → Bot

DELETE /api/v1/bots/:botId
  → { ok: true }

GET    /api/v1/bots/:botId/invocations
  → BotInvocation[]
```

### Internal API (Bots Service on :3004)

Same routes without `/api/v1` prefix. Gateway proxies with userId from auth.

### Webhook Protocol

```typescript
// POST to bot's webhookUrl
// Headers: X-Commune-Bot-Id, X-Commune-Signature (HMAC-SHA256)
interface BotWebhookPayload {
  type: "message";
  bot: { id: string; userId: string; username: string };
  message: {
    id: string;
    channelId: string;
    serverId: string;
    content: string;
    author: { id: string; username: string; displayName: string | null };
    mentionsUserIds?: string[];
    createdAt: string;
  };
  trigger: "mention" | "keyword";
}

// Bot response
interface BotWebhookResponse {
  content: string | null; // null or HTTP 204 = no response
}
```

### Trigger Types

| Trigger   | Detection                                                 |
| --------- | --------------------------------------------------------- |
| `mention` | Bot's userId in `message.mentionsUserIds`                 |
| `keyword` | Word-boundary regex match on `config.triggers.keywords[]` |

---

## Agent-Tailored APIs (F038)

Dedicated REST endpoints optimized for AI agents/bots. Returns compact, LLM-friendly response formats. All routes use `authMiddleware` (JWT).

### Gateway API (auth required)

```typescript
// Agent Context — channel catch-up for session startup
GET    /api/v1/channels/:channelId/context
  query: { limit?: number; include?: string; since?: string }
  // include: comma-separated list of "pins", "files", "participants", "threads"
  → AgentContextResponse

// Channel Activity — REST polling for activity since timestamp
GET    /api/v1/channels/:channelId/activity
  query: { since: string }  // ISO 8601
  → ChannelActivityResponse

// Cross-Channel Search — multi-channel FTS with agent-optimized results
GET    /api/v1/servers/:serverId/search/agent
  query: { q: string; channelIds?: string; channelNames?: string;
           from?: string; before?: string; after?: string;
           hasFile?: boolean; hasLink?: boolean;
           limit?: number; offset?: number; includeFacets?: boolean }
  → AgentSearchResponse

// Agent Memory — persistent key-value storage per agent user (isBot=true)
GET    /api/v1/agents/memory
  query: { prefix?: string }
  → { keys: string[] }

GET    /api/v1/agents/memory/:key
  → AgentMemoryEntry

PUT    /api/v1/agents/memory/:key
  body: { value: any }
  → AgentMemoryEntry

DELETE /api/v1/agents/memory/:key
  → { ok: true }

// Agent Status Updates (F042)
PUT    /api/v1/channels/:channelId/status
  body: { text: string; color?: "primary"|"success"|"warning"|"info"|"error" }
  → { ok: true }
  // text="" clears the status. Max 200 chars.

DELETE /api/v1/channels/:channelId/status
  → { ok: true }

// Agent Thread API (F043)
GET    /api/v1/agents/threads
  query: { since?: string; cursor?: string; limit?: number;
           status?: "active"|"archived"|"all"; channelId?: string }
  → AgentThreadListResponse

GET    /api/v1/agents/threads/:threadId/context
  query: { limit?: number; since?: string; include?: string }
  // include: comma-separated list of "reactions", "attachments", "participants"
  → AgentThreadContext

GET    /api/v1/agents/threads/activity
  query: { since: string; channelId?: string; limit?: number }
  → AgentThreadActivityResponse

POST   /api/v1/agents/messages/batch
  body: { messageIds: string[] }  // max 50
  → BatchMessageResponse

// Search within thread (F043 extension)
GET    /api/v1/servers/:serverId/search/agent
  query: { ...existing params, inThread?: string }
  // inThread: UUID — restricts search to messages in that thread
```

### Rate Limits

| Endpoint              | Limit           |
| --------------------- | --------------- |
| Agent search          | 20 requests/min |
| Memory writes (PUT)   | 60 requests/min |
| Agent status (PUT)    | 30 requests/min |
| Agent thread list     | 30 requests/min |
| Agent thread context  | 60 requests/min |
| Agent thread activity | 30 requests/min |
| Batch messages        | 30 requests/min |

### Validation

All inputs validated via Zod schemas (`packages/utils/src/validation.ts`). Memory values capped at 64KB serialized.

### Internal API (Chat Service on :3001)

Agent routes mounted at `/agent/` and `/agent-threads/` on the Chat Service. Gateway proxies with `userId` from auth.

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
  type: "text" | "voice";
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

type PresenceStatus = "online" | "idle" | "dnd" | "offline";

// Search (F010)
interface SearchResult {
  message: {
    id: string;
    content: string;
    editedAt: string | null;
    createdAt: string;
  };
  highlights: string[]; // Matched snippets with <mark> tags
  channel: { id: string; name: string };
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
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
  name: string | null; // Only for group DMs
  iconUrl: string | null; // Only for group DMs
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
