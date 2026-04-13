# Web App (apps/web) {#web}

React SPA with Zustand state management, WebSocket real-time events, and httpOnly cookie auth.

## Routes

Defined in `src/App.tsx` using React Router.

```
Public:
  /login                → LoginPage
  /register             → RegisterPage
  /verify-email         → VerifyEmailPage (?token= query param)

Protected (require auth):
  /                     → ServerList + ServerView | DMView
  /invite/:code         → JoinServerPage

Admin (require globalAdmin role):
  /admin                → AdminDashboard
  /admin/users          → AdminUsers
  /admin/servers        → AdminServers
  /admin/activity       → AdminActivity
  /admin/admins         → AdminAdmins
  /admin/reports        → AdminReports (F031)
```

`ProtectedRoute` reads `useAuthStore` and redirects to `/login` if unauthenticated. `requireGlobalAdmin` prop gates admin routes.

## Layout Structure

```
<App>
  <VisualEffectsOverlay />              ← F028: canvas particle layer
  <BombermanGame />                     ← F029: game modal
  <Routes>
    <ProtectedRoute>
      <div.layout>
        <ServerList />                  ← Left icon sidebar (servers + DM toggle)
        <ServerView /> | <DMView />     ← Main content area
        <DMSidebar />                   ← Right sidebar (conditional, DM mode)
      </div.layout>
      <Modals />                        ← Create server, invite, settings, etc.
    </ProtectedRoute>
  </Routes>
  <FeedbackModal />                     ← F031: global feedback
  <ToastContainer position="bottom-right" />
</App>
```

### ServerView Layout

```
┌─ serverHeader ───────────────────────────────────────────┐
│ Server Name  [Search] [Invite] [Agents] [Artifacts] [⚙] │
├─ serverContent ──────────────────────────────────────────┤
│ ChannelList │ ChannelHeader                  │ Panels:   │
│ (sidebar)   │ MessageList                    │ Thread    │
│             │ TypingIndicator                │ Pinned    │
│             │ MessageComposer                │ Members   │
│             │                                │ Agents    │
│ VoiceStatus │ ScreenShareViewer / StreamView │ Artifacts │
│ Bar         │                                │ Plugins   │
└─────────────┴────────────────────────────────┴───────────┘
```

Right-side panels are mutually independent — multiple can be open simultaneously:

| Panel                 | Toggle Source                    | Feature |
| --------------------- | -------------------------------- | ------- |
| ThreadPanel           | Click reply count on message     | F011    |
| PinnedMessagesPanel   | ChannelHeader pin icon           | F016    |
| SoundboardPanel       | ChannelHeader soundboard icon    | F027    |
| VisualEffectsPanel    | ChannelHeader effects icon       | F028    |
| MembersPanel          | ChannelHeader members icon       | F008    |
| AgentSidebar          | Server header "Agents" button    | F045e   |
| ArtifactBrowser       | Server header "Artifacts" button | F045e   |
| PluginSidebarPanel(s) | Plugin-registered buttons        | F021f   |

## State Stores (Zustand)

Each domain has a dedicated store in `src/stores/`. Stores with real-time updates export a `setup*Handlers()` function called on WebSocket connect.

### Core Stores

```typescript
// auth.ts — Authentication, profile, avatar
AuthState {
  user, isAuthenticated, tokenExpiresAt, loading, error
  login(), register(), logout(), refresh(), init()
  changePassword(), updateProfile(), uploadAvatar(), removeAvatar()
}

// servers.ts — Server CRUD, invites
ServerState {
  servers, currentServer, currentServerDetails, inviteDetails
  fetchServers(), createServer(), selectServer(), updateServer(), deleteServer()
  createInvite(), joinViaInvite(), getInviteDetails()
}

// channels.ts — Channels, categories, permission overrides
// WS: channel:create, channel:update, channel:delete, category:*, channels:reorder
ChannelState {
  categories, uncategorized, currentChannel, channelOverrides
  fetchChannels(), createCategory(), createChannel(), reorderChannels()
  fetchChannelOverrides(), setChannelOverride()
}

// messages.ts — Messages, reactions, pins, file uploads, typing, agent status
// WS: message:new/updated/deleted, reaction:added/removed, pinned/unpinned
MessagesState {
  messages (Map<channelId, Message[]>), hasMore, typingUsers
  editingMessageId, uploadingFiles, pinnedMessages, showPinnedPanel
  firstUnreadMessageId, agentStatuses
  fetchMessages(), sendMessage(), sendMessageWithFiles(), editMessage(), deleteMessage()
  addReaction(), removeReaction(), pinMessage(), unpinMessage()
  jumpToMessage(), markChannelAsRead()
}

// websocket.ts — WebSocket connection and event routing
WebSocketState {
  socket, connected, connecting, error
  lastSeenByChannel: Map<string, string>  // F061: per-channel cursor for reconnect backfill
  connect(), disconnect(), send(), addHandler(), removeHandler()
  updateLastSeen(channelId, messageId)    // called by message:new / message:updated handlers
}
// F061: on WS reconnect (not first connect), the websocket store runs registered
// backfill handlers which call GET /channels/:channelId/messages?after=<lastSeenId>
// for each known channel and feed returned messages through the same reducer used
// for live events (de-duped by id). Bailout with a single warning on > 500 messages.
```

### Feature Stores

```typescript
// roles.ts (F005) — Roles, members, permissions
// WS: role:created/updated/deleted, roles:reordered, member:roles_updated
RolesState {
  roles, members, showMembersPanel
  fetchRoles(), createRole(), updateRole(), deleteRole(), reorderRoles()
  fetchMembers(), updateMemberRoles(), toggleMembersPanel()
}

// presence.ts (F008) — User presence status
// WS: presence:update
PresenceState {
  myStatus, myCustomStatus, userPresence (Map<userId, PresenceData>)
  setStatus(), setCustomStatus(), fetchUsersPresence()
}

// search.ts (F010) — Message search with filters
SearchState {
  isOpen, query, results, total, filters, currentServerId
  open(), close(), search(), loadMore(), setFilters()
}

// threads.ts (F011) — Thread conversations
// WS: thread:created, thread:reply, thread:updated, thread:archived
ThreadsState {
  activeThreadId, activeThread, threadMessages, threadHasMore, threadSummaries
  openThread(), closeThread(), createThread(), replyToThread()
}

// dms.ts (F013) — Direct message conversations
// WS: dm:message:new/updated/deleted, dm:typing:update, dm:reaction:*, dm:conversation:new
DMState {
  conversations, currentConversationId, messages, typingUsers
  sidebarOpen, createModalOpen
  fetchConversations(), openConversation(), findOrCreateDM(), createGroupDM()
  sendMessage(), editMessage(), deleteMessage(), addReaction(), removeReaction()
}

// voice.ts (F006/F007) — Voice channels via LiveKit
// WS: voice:join, voice:leave, voice:state_update
VoiceState {
  currentChannelId, connected, participants, localMuted, localDeafened
  isScreenSharing, currentScreenSharer, memberVolumes
  joinChannel(), leaveChannel(), toggleMute(), toggleDeafen()
  startScreenShare(), stopScreenShare()
}

// plugins.ts (F021f/g) — Plugin commands, panels, storage
// WS: plugin:storage:updated, plugin:show_panel
PluginsState {
  commands, panels, panelVisibility, panelContent, activeModalPanelId
  installedPlugins
  fetchCommands(), executeCommand(), renderPanel(), panelAction()
  toggleSidebarPanel(), openModalPanel(), fetchInstalledPlugins()
}

// soundboard.ts (F027) — Sound effects
// WS: sound:played
SoundboardState {
  sounds, favorites, searchQuery, playingId
  fetchSounds(), uploadSound(), playSound(), toggleFavorite()
}

// visualEffects.ts (F028) — Particle effects
// WS: effect:triggered
VisualEffectsState {
  activeEffects, cooldownMs, effectsEnabled, soundEnabled
  triggerEffect(), playEffect(), removeEffect()
}


// unread.ts (F036) — Unread message tracking
// WS: message:new (for unread counting)
UnreadState {
  unreadCounts (Map<channelId, {count, mentionCount}>)
  fetchUnreadCounts(), clearChannelUnread(), incrementUnread()
}

// agents.ts (F045e) — Agent profiles and settings
// WS: agent:status
AgentState {
  agentsByServer (Map<serverId, AgentProfile[]>), settingsByServer
  fetchAgents(), createAgent(), updateAgent(), deleteAgent()
  fetchAgentSettings(), updateAgentSettings()
}

// artifacts.ts (F045e) — Agent-produced artifacts
// WS: artifact:created, artifact:updated, artifact:deleted
ArtifactState {
  artifacts, hasMore, filterType, filterAuthorId, currentServerId
  fetchArtifacts(), createArtifact(), updateArtifact(), deleteArtifact()
  setFilters()
}
```

### Settings & Admin Stores

```typescript
// settings.ts (F019) — Local user preferences (persisted to localStorage)
SettingsState {
  settings: { audio, voice, appearance, notifications, privacy }
  setTheme(), setFontSize(), setCompactMode(), setReducedMotion()
}

// audio.ts (F018) — Notification sound preferences
AudioState {
  preferences: { masterEnabled, masterVolume, sounds: {...} }
  playSound(), setSoundEnabled(), setSoundVolume()
}

// admin.ts (F020) — Global admin dashboard
AdminState {
  stats, users, servers, activityLogs
  fetchStats(), searchUsers(), suspendUser(), grantAdmin()
}

// adminFeedback.ts (F031) — Admin report management
AdminFeedbackState {
  reports, stats, typeFilter, statusFilter
  fetchReports(), updateReport(), deleteReport()
}

// feedback.ts (F031) — User feedback submission
FeedbackState {
  isModalOpen, modalType, stagedFiles, myReports
  submitBugReport(), submitFeatureRequest(), fetchMyReports()
}

// audit.ts (F017) — Audit log viewer
// WS: audit:log_entry
AuditState {
  entries, filters, hasMore
  fetchAuditLogs(), loadMore(), setFilters()
}

```

## WebSocket Event Flow

```
WebSocket connect (App.tsx, on auth)
  → setup*Handlers() for each domain store
  → handlers registered via useWebSocketStore.addHandler(eventType, fn)

Incoming message:
  JSON parse → event.type routing → handler Set lookup → forEach handler
  → Zustand setState() → React re-render

Disconnect:
  cleanup functions called in reverse → handlers removed
```

All 16 handler setups in `App.tsx` (lines ~790-825):

| Setup Function               | Events                                                             | Feature |
| ---------------------------- | ------------------------------------------------------------------ | ------- |
| `setupMessageHandlers`       | message:new/updated/deleted, reaction:_, typing:_, pinned/unpinned | F004c   |
| `setupVoiceHandlers`         | voice:join/leave/state_update                                      | F006    |
| `setupThreadHandlers`        | thread:created/reply/updated/archived                              | F011    |
| `setupDMHandlers`            | dm:message:_, dm:typing:_, dm:reaction:_, dm:conversation:_        | F013    |
| `setupAudioNotifications`    | message:new, dm:message:new, voice:join/leave, thread:reply        | F018    |
| `setupVisualEffectsHandlers` | effect:triggered                                                   | F028    |
| `setupSoundboardHandlers`    | sound:played                                                       | F027    |
| `setupBombermanHandlers`     | game:\*                                                            | F029    |
| `setupUnreadHandlers`        | message:new                                                        | F036    |
| `setupPresenceHandlers`      | presence:update                                                    | F008    |
| `setupPluginHandlers`        | plugin:storage:updated, plugin:show_panel                          | F021    |
| `setupRoleHandlers`          | role:\*, roles:reordered, member:roles_updated                     | F005    |
| `setupChannelHandlers`       | channel:_, category:_, channels:reorder                            | Core    |
| `setupAgentHandlers`         | agent:status                                                       | F045e   |
| `setupArtifactHandlers`      | artifact:created/updated/deleted                                   | F045e   |

## Hooks

Located in `src/hooks/`.

| Hook                      | Purpose                                                                          |
| ------------------------- | -------------------------------------------------------------------------------- |
| `useAuth`                 | Convenience wrapper for auth store                                               |
| `useToast`                | Toast API: success(), error(), warning(), info(), withUndo(), promise()          |
| `useFocusTrap`            | Modal focus trapping (Tab cycling, auto-focus, focus restore)                    |
| `useMediaDevices`         | Enumerate audio/video devices, request permissions (F019)                        |
| `useKeyboardShortcuts`    | Register global keyboard combos (Ctrl+K search, Shift+? help)                    |
| `useMentionSearch`        | Member search for @mention autocomplete with 150ms debounce                      |
| `usePluginActionHandler`  | Click delegation for `[data-action]` elements in plugin panels                   |
| `usePluginIframeHandler`  | postMessage bridge for sandboxed plugin iframes                                  |
| `useIntersectionObserver` | Reusable IntersectionObserver hook (used by SvgBlock for animation pause/resume) |
| `setupAudioNotifications` | WS-driven notification sound playback (F018)                                     |

## Services

Located in `src/services/`.

| Service            | Purpose                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `audio.ts`         | HTML5 Audio pool (5 elements), sound preloading, rate-limited playback (500ms cooldown per category)                                      |
| `notifications.ts` | Desktop notification API wrapper (permission, show, auto-close 5s)                                                                        |
| `livekit.ts`       | LiveKit SDK wrapper for voice rooms, audio/video tracks, screen share, speaking detection with 150ms debounce, noise gate with hysteresis |

## Utilities (lib)

Located in `src/lib/`.

| File                  | Purpose                                                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rpc.ts`              | **Primary API client** — Hono RPC client (`hc<AppType>`) with CSRF, credentials, rate-limit handling. All stores use this.                           |
| `api.ts`              | Utilities for RPC client: `getCsrfToken()`, `CSRF_HEADER_NAME`, `handleIfRateLimited()`, `RateLimitError`. Legacy `apiFetch()` functions deprecated. |
| `crypto.ts`           | Client-side SHA-256 password hashing (client SHA-256 → server Argon2id)                                                                              |
| `markdown.ts`         | `stripMarkdown()`, `hasMentions()`, `mentionsEveryone()`, `extractMentions()`                                                                        |
| `sanitize.ts`         | DOMPurify config for plugin HTML + `sanitizeSVG()` for SVG blocks (strips scripts, foreignObject, event handlers, unsafe URIs)                       |
| `slash-commands.ts`   | `/dice` roller (XdY+Z notation), `/countdown` timer (max 3600s)                                                                                      |
| `command-search.ts`   | Fuzzy search for plugin commands (prefix: 1.0, contains: 0.7, sequential: 0.3-0.6)                                                                   |
| `emoji-data.ts`       | Emoji database for reaction picker                                                                                                                   |
| `syntax-highlight.ts` | Code block syntax highlighting                                                                                                                       |
| `iframe-bridge.ts`    | Injected script for plugin iframes (action delegation + ResizeObserver height reporting)                                                             |

## Components by Feature

170+ components in `src/components/`. Grouped by feature area.

### Core Layout

- **ServerList** — Left icon sidebar with server tabs, DM toggle, user settings
- **ChannelList** — Channel/category tree with drag-reorder
- **ChannelHeader** — Channel name, topic, toggle buttons for panels (pins, soundboard, effects, members, plugins)

### Messaging (F004c)

- **MessageList** — Infinite-scroll message list with unread separator
- **MessageItem** — Message display with reactions, threads, attachments, hover actions
- **MessageComposer** — Rich input with file upload, emoji, mentions, slash commands
- **ChatMarkdown** — Chat-optimized markdown renderer with syntax highlighting
- **TypingIndicator** — "User is typing..." display
- **MentionAutocomplete** — @mention dropdown (F036)
- **CommandAutocomplete** — /command autocomplete with preview panel (F021f, F030)
- **EmojiAutocomplete** — :shortcode: autocomplete
- **UnreadSeparator** — "NEW" line between read/unread messages (F035)

### Direct Messages (F013)

- **DMView** — DM conversation container
- **DMHeader**, **DMSidebar**, **DMComposer**, **DMMessageList**, **DMMessageItem**
- **DMConversationItem** — Conversation list item with presence
- **CreateDMModal** — New DM/group DM creation
- **DMMentionAutocomplete** — Mention autocomplete for DMs

### Threads & Replies (F011)

- **ThreadPanel** — Slide-out thread conversation
- **ThreadIndicator** — Reply count badge on parent messages
- **ThreadStartModal** — Start new thread dialog

### Search (F010)

- **SearchModal** — Full-screen search with filters
- **SearchResultItem**, **FilterPanel**, **FilterPills**

### Voice & Media (F006, F007)

- **VoiceChannel** — Voice channel participant list
- **VoiceControls** — Mute, deafen, screen share buttons
- **VoiceParticipant** — Participant tile with audio/video
- **VoiceStatusBar** — Bottom-of-sidebar connection bar
- **ScreenShareViewer**, **ScreenShareModal** — Screen sharing

### Presence & Members (F008)

- **PresenceIndicator** — Status dot (online/idle/dnd/offline)
- **StatusPicker** — Status dropdown
- **MembersPanel** — Server members grouped by presence

### Reactions & Emoji (F012)

- **ReactionBar** — Emoji reaction display with animated counters
- **ReactionTooltip** — Who-reacted hover card
- **EmojiPicker** — Full emoji picker with categories and search

### Pinned Messages (F016)

- **PinnedMessagesPanel** — Pinned messages slide-out
- **PinnedMessageBanner** — Pinned message banner

### File Attachments (F009)

- **AttachmentPreview** — File preview/render
- **FileUploader** — Drag-drop and paste upload

### Link Previews (F015)

- **LinkPreviewCard** — Rich link preview with OG metadata

### Soundboard (F027)

- **SoundboardPanel** — Sound effects panel with search and favorites

### Visual Effects (F028)

- **VisualEffectsOverlay** — Canvas-based particle renderer
- **VisualEffectsPanel** — Effect selection panel
- **EffectButton** — Trigger button for individual effects

### Plugins (F021f/g)

- **PluginSidebarPanel** — Plugin-registered sidebar panel
- **PluginModalPanel** — Plugin modal container
- **PluginPanelContent** — Generic panel content renderer
- **PluginConfigModal** — Plugin configuration
- **ChannelHeaderPluginButtons** — Plugin-registered header buttons

### Agent System (F045e)

- **AgentSidebar** — Agent directory with live presence dots (260px panel)
- **AgentDetailPanel** — Agent profile slide-out (360px, z-index 100)
- **ArtifactBrowser** — Artifact card grid with type/author filters and cursor pagination (320px panel)
- **ArtifactViewer** — Artifact modal viewer for HTML/markdown/JSON/image/text (900px, z-index 200)

### Permissions & Roles (F005)

- **ChannelPermissions**, **ChannelPermissionGrid** — Per-channel role overrides
- **PermissionGrid** — Permission matrix editor
- **RoleEditor** — Role detail editor

### Server Management

- **CreateServerModal**, **InviteModal**, **ServerSettings**
- **CreateChannelModal**, **EditChannelModal**, **CreateCategoryModal**, **EditCategoryModal**

### Server Settings Tabs

- **RolesTab** (F005), **MembersTab** (F005/F008), **PluginsTab** (F021g), **AgentsTab** (F045e)

### User Settings (F019)

- **UserSettings** — Settings modal container
- **AccountTab**, **AudioTab** (F018), **DevicesTab**, **VoiceVideoTab**, **AppearanceTab**, **NotificationsTab**, **PrivacyTab**
- **AvatarUpload** — Avatar upload with preview (F034)

### Games

- **Bomberman** (F029): BombermanGame, BombermanLobby, BombermanCanvas, BombermanHUD, BombermanEndScreen
- **Settlers** (F030): SettlersGame, SettlersLobby, HexGrid, HexTile, ActionBar, DiceDisplay, PlayerList, ResourcePanel, TerraformingTrack, TradeModal, VictoryModal
- **GameJoinDialog** — Shared game join UI

### Feedback (F031)

- **FeedbackModal** — Bug report / feature request form
- **FeedbackTrigger** — Floating feedback button
- **FeedbackAttachmentUploader** — File attachments for feedback

### Admin (F020, F031)

- **AdminLayout** — Admin sidebar navigation
- **ExportReportsModal**, **ReportDetailSlideOver**
- **ActivityHeatmap**, **MiniActivityFeed**, **PlatformHealthIndicator**, **Sparkline**, **UserGrowthChart**

### Shared UI

- **UserAvatar** — Avatar with initials fallback and presence dot
- **UserHoverCard** — Profile card on hover
- **ConfirmationModal** — Confirm dialog (replaces browser confirm)
- **Toast**, **ToastContainer**, **ToastItem** — Notifications
- **Skeleton** — Loading shimmer states
- **ActivityTimeline** — Vertical event timeline
- **KeyboardShortcutsModal** — Keyboard shortcuts help
- **ComponentRenderer** — Dynamic block renderer (TextBlock, CodeBlock, TableBlock, MediaGallery, ActionsBlock, SvgBlock, etc.)
- **ProtectedRoute** — Auth + admin route guard

## Auth Flow

1. Login sends client-side SHA-256 hashed password → server Argon2id verifies
2. Server sets httpOnly cookie (not readable by JS)
3. CSRF token in separate non-httpOnly cookie, sent as `X-CSRF-Token` header
4. All API calls use `credentials: 'include'`
5. Token refresh every 12 minutes (before 15-min expiry)
6. Multi-tab logout sync via BroadcastChannel
7. Agent API tokens (`cmc_` prefix) bypass CSRF — headless auth via Bearer header

## Permission Checking

```typescript
// App.tsx pattern — used for channel management, pinning, soundboard, effects
const roles = serverDetails.roles.filter(
  (r) => member.roleIds.includes(r.id) || r.isDefault,
);
let permissions = 0n;
for (const role of roles) {
  permissions |= parsePermissions(role.permissions);
}
const canManage =
  (permissions & PERMISSIONS.ADMINISTRATOR) !== 0n ||
  (permissions & PERMISSIONS.MANAGE_CHANNELS) !== 0n;
```

Permission flags: `ADMINISTRATOR`, `MANAGE_CHANNELS`, `MANAGE_MESSAGES`, `USE_SOUNDBOARD`, `MANAGE_SOUNDBOARD`, `USE_VISUAL_EFFECTS`.
