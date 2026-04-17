# Gateway (apps/gateway) {#gateway}

### REST API

```typescript
// Base URL: /api/v1

// Auth (F048: credentials in `user_credentials` table, identity in `actors`)
// Login/register queries: actors JOIN user_credentials ON actor_id
// Agents have no user_credentials row and cannot authenticate via password.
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
       // Body: { content, fileIds?, artifactIds?, nonce?, components? }
       // F058: artifactIds — array of UUIDs (max 10), must exist in same server, requires VIEW_ARTIFACTS
PATCH  /messages/:id               → Message
       // Body: { content: string, components?: ComponentMessage, blockUpdates?: BlockUpdate[] }
       // blockUpdates: Array of { id: string, ...fields } — shallow-merges fields into
       //   blocks matched by id. Unknown IDs silently skipped. Max 20 updates.
       //   Each updated block is re-validated after merge.
       // Supported block types: text, section, actions, media-gallery, separator, code, table,
       //   card, list, progress, alert, badge-group, accordion, svg, stat-delta, comparison,
       //   timeline, stepper, approval, diff-viewer, sparkline-row, poll, checklist, heatmap-calendar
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

// Search (F010, F041)
GET    /servers/:id/search         → { total: number, results: SearchResult[] }
  // Query params: q (required), mode? (keyword|semantic|hybrid, default: hybrid), channelId?, authorId?, before?, after?, hasFile?, hasLink?, limit?, offset?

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
GET    /files/:id                  → File (metadata)
GET    /files/:id/content          → Stream (S3 content proxy, avoids CORS)
       // F061 stored-XSS defense: safe-to-inline MIME types (image/png, image/jpeg,
       // image/gif, image/webp, image/avif) are served with their real Content-Type.
       // Everything else (SVG, HTML, PDF, archives, …) is forced to:
       //   Content-Disposition: attachment; filename="<sanitized>"
       //   Content-Type: application/octet-stream
       //   X-Content-Type-Options: nosniff
       //   Content-Security-Policy: default-src 'none'
       // Filenames are sanitized against path-traversal and header-injection.
GET    /files/:id/thumbnail        → Stream (thumbnail proxy, always inline-safe JPEG/PNG)
       // X-Content-Type-Options: nosniff applied to thumbnails too (F061).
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

// Platform Settings (F053) - Protected by globalAdminMiddleware
GET    /admin/settings                          → { settings: PlatformSettings }
       // Returns current platform-wide defaults
PATCH  /admin/settings                          → { settings: PlatformSettings }
       // Body: Partial<PlatformSettings>
       // Updates platform-wide defaults (maxScreenShareQuality, fileUploadMaxSizeMb)

// Server Settings (F053)
GET    /servers/:id/settings                    → { settings: ServerSettings }
       // Requires server membership
PATCH  /servers/:id/settings                    → { settings: ServerSettings }
       // Server owner only
       // Body: Partial<ServerSettings>
       // Configurable: maxScreenShareQuality, fileUploadMaxSizeMb, screenShareEnabled, fileUploadEnabled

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
       // Requires server membership (403 if not member)
GET    /agents/:userId                       → AgentProfile
PATCH  /agents/:userId                       → AgentProfile
       // Owner only. Body: { displayName?, description?, capabilities? }
DELETE /agents/:userId                       → { deleted: true }
       // Owner only.
GET    /servers/:serverId/settings/agents    → AgentServerSettings
       // Requires server membership (403 if not member)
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
POST   /artifacts/upload                     → Artifact
       // F064: multipart/form-data. Fields: file (File), serverId, channelId?, title?, summary?.
       // Server infers artifactType from MIME/extension (markdown/html/json/text/image).
       // Title defaults to filename without extension. Reuses UPLOAD_ARTIFACTS + fileUpload rate-limit bucket.
GET    /artifacts                            → { artifacts: Artifact[], hasMore: boolean }
       // Query: serverId?, channelId?, authorId?, type?, limit?
GET    /artifacts/:id                        → Artifact
PUT    /artifacts/:id                        → Artifact
       // Author only. Body: { title?, summary?, content?, metadata?, pinned? }
DELETE /artifacts/:id                        → { deleted: true }
       // Author, agent owner, or server owner
GET    /artifacts/:id/render                 → HTML (sandboxed, no auth)

// Inbound Webhooks (F057) — Management (requires MANAGE_SERVER)
POST   /servers/:id/webhooks                → WebhookCreateResponse
       // Body: { name: string, channelId: string, webhookType?: "generic"|"alertmanager"|"grafana"|"github"|"gitlab", avatarUrl?: string }
       // Returns: { webhook: Webhook, token: string, url: string } — token shown once
GET    /servers/:id/webhooks                → WebhookWithChannel[]
GET    /servers/:id/webhooks/:webhookId     → Webhook
PATCH  /servers/:id/webhooks/:webhookId     → Webhook
       // Body: { name?: string, channelId?: string, webhookType?: string }
DELETE /servers/:id/webhooks/:webhookId     → { deleted: true }
       // Soft delete — stops accepting payloads immediately
POST   /servers/:id/webhooks/:wid/regenerate → { token: string, url: string }
       // Invalidates old token, returns new one (shown once)
POST   /servers/:id/webhooks/:wid/test      → { messageId: string }
       // Sends a test message via the webhook actor
GET    /servers/:id/webhooks/:wid/deliveries → WebhookDelivery[]
       // Query: limit? (1-100, default 50), offset? (default 0)

// Inbound Webhooks (F057) — Public ingest (token-in-URL auth, no cookies)
POST   /webhooks/ingest/:webhookId/:token   → { ok: true, messageId: string }
       // Body: JSON payload (format depends on webhook type)
       // Rate limit: 30/min per webhook
       // CSRF exempt, no user auth required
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
  // Keepalive
  ping: () => void;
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
//
// Publish durability (F061): fire-and-forget publish sites for non-ephemeral
// events route through `publishWithRetry` in `src/platform/pubsub.ts`, which
// retries a failed Redis publish up to 3 times with exponential backoff
// (50/100/200ms) before giving up. Ephemeral publishes (typing:*, presence:*)
// are intentionally not wrapped — losing those is cheaper than retrying.
//
// Idempotency (F062): channel, DM, and thread-reply POST paths dedupe by
// `(scope_type, scope_id, author_id, nonce)` via the `message_nonces` table
// (see docs/architecture/data-model/messaging.md). The shared helper lives at
// `src/platform/nonceDedup.ts` and exposes `lookupMessageNonce`,
// `insertMessageNonce`, and the transactional `assertNonceInsert` / the
// `NonceRaceError` class for wrapping message inserts and dedup inserts in a
// single `db.transaction(...)`. A daily cleanup job at
// `src/jobs/cleanup-old-message-nonces.ts` sweeps nonces older than 7 days
// and then drops orphans.
//
// Reconnect backfill (F061): when a client's WebSocket reconnects, the web
// store and the OpenClaw plugin both call GET /channels/:channelId/messages
// with ?after=<lastSeenMessageId> for each channel they were observing, and
// feed the returned rows through the same reducer used for live events.
// Capped at 500 messages / 1 hour of gap per channel.
//
// Per-connection rate limit (F061): `src/ws/rate-limiter.ts` applies a
// sliding-window limit — soft 20/s for typing/presence drops silently, hard
// 10/s for writes emits an error frame, and 5 hard-bucket violations within
// 30s close the connection with code 1008. State is held in a per-ws WeakMap.
//
// Origin policy (F061): WebSocket upgrade requests without an Origin header
// are rejected with 403. Commune is browser-client-only.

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
  // F063: `artifact:updated` is additively enriched — legacy listeners still
  // receive `{ serverId, artifact }` unchanged; F063 saves include `editorId`
  // (who saved) and optionally `versionNumber` (1-based sequential, omitted on
  // metadata-only saves that don't create a new version row).
  "artifact:updated": (payload: {
    serverId: string;
    artifact: Artifact;
    editorId?: string;
    versionNumber?: number;
  }) => void;
  "artifact:deleted": (payload: {
    serverId: string;
    artifactId: string;
  }) => void;

  // F063: Artifact editor soft-lock events. Broadcast to viewers of the
  // artifact (channel-scoped via `broadcastArtifactEvent` when `channelId` is
  // set). `lock_released` fires on explicit release only — TTL-expired locks
  // are discoverable via `GET /artifacts/:id` resync, not replay.
  "artifact:lock_acquired": (payload: {
    artifactId: string;
    editorId: string;
    expiresAt: string;
  }) => void;
  "artifact:lock_released": (payload: {
    artifactId: string;
    editorId: string;
  }) => void;
}
```

**F063 inbound WS message — `artifact:heartbeat`**: clients holding an edit lock send `{ type: "artifact:heartbeat", artifactId }` every ~20s to extend the Redis TTL. Validated server-side via Lua CAS against `ws.userId === lock.editorId`; non-holder heartbeats are silently dropped (security I-003). No response frame.

**F063 REST routes** (in addition to the existing F045d/F051 artifact routes):

```
POST   /api/v1/artifacts/:id/lock                        → acquire soft edit lock (EDIT_ARTIFACTS)
DELETE /api/v1/artifacts/:id/lock                        → release (holder-only, generic 403)
GET    /api/v1/artifacts/:id/versions                    → list all versions metadata (VIEW_ARTIFACTS)
GET    /api/v1/artifacts/:id/versions/:versionId         → single-version content (VIEW_ARTIFACTS)
POST   /api/v1/artifacts/:id/versions/:versionId/restore → copy-forward restore (EDIT_ARTIFACTS)
```

`PUT /api/v1/artifacts/:id` authorization broadened from `author-only` to `EDIT_ARTIFACTS OR author` with channel-scoped permission dispatch via `checkChannelEditArtifacts` when `artifact.channelId` is set (security H-001).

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
2. **Authorization Header**: `Bearer <jwt>` for programmatic JWT requests, or
   `Bearer cmc_...` for API token requests

**WebSocket Authentication**:

1. **API token**: `Authorization: Bearer cmc_...` with `ws:connect` scope
2. **Cookies**: Reads the `access_token` cookie

> **Security note**: WebSocket query-string tokens are not supported because
> tokens in URLs leak via browser history, logs, and referrer headers.

**Request Body Size Limits** (via `body-limit.ts`):

- Default: 1MB for JSON/text endpoints
- File uploads: 25MB (matches `MAX_FILE_SIZE`)
- Icon/avatar uploads: 8MB (matches `MAX_ICON_SIZE`)
- Returns 413 Payload Too Large when exceeded

**Auth Gate** (via `auth-gate.ts` from `@commune/gateway-shared`):

- Runtime safety net ensuring every route explicitly resolves authentication
- Routes must set `authResolved = true` via `authMiddleware` or `markPublic()`
- Defaults to `enforce` mode in production (blocks unresolved routes with 403)
- Defaults to `warn` mode in development (logs warnings only)
- Override with `AUTH_GATE_MODE` env var
- Skips: OPTIONS (CORS preflight), `/health`, `/metrics`, and routes that already returned 4xx/5xx

**Route Security Policy Manifest** (via `route-security.ts`):

- Build-time validation that every mounted route has an explicit security policy
- Each policy declares: method, path, visibility, auth mechanism, authorization type, required permissions/scopes, and rationale
- Validation script (`scripts/validate-route-security.ts`) runs as part of `pnpm lint`
- Checks: no orphaned policies, no missing policies, public routes have rationale, authenticated routes have middleware, mutating routes require permission/ownership, global-admin routes declare GLOBAL_ADMIN permission
- The admin gateway has its own equivalent manifest (`apps/admin-gateway/src/platform/route-security.ts`) validated by `scripts/validate-admin-route-security.ts`

**Rate Limiting**:

- Login: 5 attempts per 15 minutes
- Registration: 3 per hour
- Verification resend: 3 per 15 minutes

### Health Check Endpoints

The gateway provides three health check endpoints:

| Endpoint            | Auth   | Purpose                  | Checks                             |
| ------------------- | ------ | ------------------------ | ---------------------------------- |
| `GET /health/live`  | Public | Liveness probe           | Process running, not shutting down |
| `GET /health/ready` | Public | Readiness probe          | PostgreSQL, Redis, S3 connectivity |
| `GET /health`       | Public | Legacy (backward compat) | PostgreSQL, Redis                  |

**Response format** (`/health/ready`):

```json
{
  "status": "healthy | degraded | unhealthy",
  "checks": {
    "postgres": { "status": "up", "latencyMs": 2 },
    "redis": { "status": "up", "latencyMs": 1 },
    "s3": { "status": "up", "latencyMs": 5 }
  },
  "uptime": 12345
}
```

Returns 503 during graceful shutdown or when dependencies are unhealthy.

### Graceful Shutdown

The gateway handles `SIGTERM` and `SIGINT` signals for orderly shutdown:

1. Stops accepting new connections
2. Runs registered cleanup functions (in order)
3. Closes Redis pub/sub subscriber
4. Closes Redis client
5. Exits process

**Grace period**: 30 seconds before forced exit. Health endpoints return 503 during shutdown.

### Structured Logging

All gateway logging uses **LogTape** (`@logtape/logtape`) via `@commune/utils/logger`. LogTape is runtime-agnostic (native Bun support), zero-dependency, with hierarchical loggers and implicit context propagation.

```typescript
import { log, wsLog, jobLog } from "./platform/logger";

log.info("Gateway starting", { port });
wsLog.error("WebSocket error", { error, userId });
jobLog.info("Cleanup completed", { deleted, maxAgeDays: 90 });
```

**API**: Message first, properties second — `log.error("message", { key: value })`.

**Pre-built loggers**: `wsLog` (WebSocket), `authLog` (auth), `pubsubLog` (pub/sub), `jobLog` (background jobs), `s3Log` (storage), `backgroundLog` (fire-and-forget tasks).

**Module loggers**: Files outside the gateway wrapper use `getLogger` directly:

```typescript
import { getLogger } from "@commune/utils/logger";
const log = getLogger(["commune", "gateway", "my-module"]);
```

**Request correlation**: Every request gets a `requestId` (and `userId` after auth) via `withContext()` + `AsyncLocalStorage`. All loggers in the request scope automatically include these fields.

**Output**: Pretty-formatted in development, JSON Lines in production (for Grafana Loki ingestion). Controlled by `NODE_ENV` and `LOG_LEVEL` env vars.

### WebSocket Transport Keepalive

The WebSocket handler configures Bun's built-in ping/pong mechanism:

- **`idleTimeout: 60`** — Connections with no activity for 60 seconds are closed
- **`sendPings: true`** — Bun automatically sends ping frames to keep connections alive
- This prevents silent disconnects through NAT gateways and load balancers
