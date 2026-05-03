# Feature Backlog

Prioritized work queue for Commune. Features are specified before implementation.

## Status Legend

| Status         | Meaning                                    |
| -------------- | ------------------------------------------ |
| 📋 Ready       | Spec complete, dependencies met, can start |
| 🚧 In Progress | Currently being worked on                  |
| ✅ Done        | Implemented, tested, documented            |
| ⏸️ Blocked     | Waiting on dependencies                    |
| 💡 Draft       | Needs spec or clarification                |

---

## Feature ID Registry

**Next Available Feature ID: F067**

> **IMPORTANT**: Before creating a new feature:
>
> 1. Use this number for your new feature
> 2. Increment it immediately after reserving
> 3. Sub-features (F028a, F028b) still consume the base number F028

---

## Adding New Features

### Feature ID Rules

1. **Check "Next Available Feature ID"** above before creating any feature
2. **Increment the counter** after reserving a number (even if just drafting)
3. **Sub-features** use letter suffixes (F028a, F028b, F028c):
   - All sub-features share one base number
   - The base number is consumed even without a standalone FXXX entry
4. **Never reuse** a feature ID, even if cancelled

### Quick Reference

| Scenario                         | Action                                          |
| -------------------------------- | ----------------------------------------------- |
| New simple feature               | Use F028, update counter to F029                |
| New complex feature with 3 parts | Use F028a, F028b, F028c, update counter to F029 |
| Bug fix                          | No feature ID needed                            |
| Existing feature work            | No counter change needed                        |

---

## P0 - MVP (Text + Voice + Screen Share)

### F001a: User Authentication (Backend)

**Status**: ✅ Done | **Size**: M | **Dependencies**: None

**What**: Backend auth API - registration, login, JWT tokens, password hashing.

**Acceptance Criteria**:

- [x] Users can register with email/password via API
- [x] Users can login and receive JWT tokens
- [x] Tokens refresh automatically before expiry
- [x] Invalid/expired tokens return 401
- [x] Passwords are hashed with argon2id
- [x] Rate limiting on login attempts (5 per 15 min)
- [x] Email verification flow

**Technical Notes**: See [docs/features/f001-user-authentication.md](docs/features/f001-user-authentication.md). Implemented in commit 4fa5b82.

---

### F001b: User Authentication (Frontend)

**Status**: ✅ Done | **Size**: M | **Dependencies**: F001a

**What**: Frontend auth UI - login/register forms, auth state, protected routes.

**Acceptance Criteria**:

- [x] Login form with email/password
- [x] Registration form with validation feedback
- [x] Auth store (Zustand) for token management
- [x] Protected routes redirect to login
- [x] Token refresh logic in frontend
- [x] Logout functionality

**Technical Notes**: Uses backend API from F001a. Follow design system rules in CLAUDE.md. Implemented with real-time Zod validation, proactive token refresh (12 min), and route memory for redirect after login.

---

### F002: Server Creation & Management

**Status**: ✅ Done | **Size**: M | **Dependencies**: F001a

**What**: Users can create servers (communities), customize them, and invite others.

**Acceptance Criteria**:

- [x] Users can create a server with name and optional icon
- [x] Server creator becomes owner with full permissions
- [x] Owners can update server settings (name, icon, description)
- [x] Owners can delete their servers
- [x] Users can join servers via invite links

**Technical Notes**: See [docs/features/f002-server-management.md](docs/features/f002-server-management.md)

---

### F003: Channel System (Text)

**Status**: ✅ Done | **Size**: M | **Dependencies**: F002

**What**: Servers have categories and text channels for organized communication.

**Acceptance Criteria**:

- [x] Servers have a default "General" category and "general" channel
- [x] Admins can create/edit/delete categories
- [x] Admins can create/edit/delete text channels within categories
- [x] Channels have name, description, and position
- [x] Channel names are unique within a category

**Technical Notes**: See [docs/features/f003-channel-system.md](docs/features/f003-channel-system.md). Channel-level permission overrides implemented in F005 and enforced across all services.

---

### F004: Real-time Messaging

**Status**: ✅ Done | **Size**: L | **Dependencies**: F003

**What**: Users can send and receive messages in text channels in real-time.

**Split into subfeatures**:

- **F004a**: Backend (DB schema, REST API, service layer) - ✅ Done
- **F004b**: WebSocket + Real-time (WS handlers, Redis pub/sub, typing indicators) - ✅ Done
- **F004c**: Frontend UI (Messages store, components, markdown rendering) - ✅ Done

**Acceptance Criteria**:

- [x] Users can send text messages to channels they have access to
- [x] Messages appear instantly for all users in the channel
- [x] Messages support markdown formatting
- [x] Messages show author, timestamp, and edit status
- [x] Users can edit and delete their own messages
- [x] Message history loads on channel join (with pagination)
- [x] Typing indicators show when users are composing
- [x] @username and @everyone mentions supported

**Technical Notes**: See [docs/features/f004-realtime-messaging.md](docs/features/f004-realtime-messaging.md)

---

### F005: Roles & Permissions

**Status**: ✅ Done | **Size**: M | **Dependencies**: F002

**What**: Servers have customizable roles with granular permissions.

**Acceptance Criteria**:

- [x] Servers have a default "@everyone" role
- [x] Admins can create custom roles with names and colors
- [x] Roles have configurable permissions (send messages, manage channels, etc.)
- [x] Members can have multiple roles
- [x] Permissions are computed from combined roles
- [x] Channel-level permission overrides

**Technical Notes**: See [docs/features/f005-roles-permissions.md](docs/features/f005-roles-permissions.md)

---

### F006: Voice Rooms

**Status**: ✅ Done | **Size**: L | **Dependencies**: F002, F005

**What**: Users can join voice channels for real-time audio communication.

**Acceptance Criteria**:

- [x] Admins can create voice channels
- [x] Users can join/leave voice channels
- [x] Voice state (muted, deafened) syncs in real-time
- [x] Users can mute/unmute themselves
- [x] Push-to-talk mode available
- [x] Voice activity indicator shows who's speaking

**Technical Notes**: See [docs/features/f006-voice-rooms.md](docs/features/f006-voice-rooms.md)

---

### F007: Screen Share

**Status**: ✅ Done | **Size**: M | **Dependencies**: F006

**What**: Users can share their screen in voice channels.

**Acceptance Criteria**:

- [x] Users in voice can start screen share
- [x] Screen share supports window or entire screen
- [x] Audio can be included in screen share
- [x] Viewers can toggle screen share quality
- [x] Only one screen share active per voice channel

**Technical Notes**: See [docs/features/f007-screen-share.md](docs/features/f007-screen-share.md)

---

### F008: Presence & Status

**Status**: ✅ Done | **Size**: S | **Dependencies**: F001

**What**: Users have real-time presence and can set custom status.

**Acceptance Criteria**:

- [x] Users show as online/idle/dnd/offline
- [x] Status updates propagate to all relevant servers
- [x] Users can set custom status text
- [x] Activity display ("Playing X", "In channel Y")

**Technical Notes**: See [docs/features/f008-presence-status.md](docs/features/f008-presence-status.md)

---

### F009: File Uploads

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004

**What**: Users can upload and share files in messages.

**Acceptance Criteria**:

- [x] Users can attach files to messages
- [x] Images display inline with thumbnails
- [x] File size limits enforced (configurable)
- [x] Supported formats: images, documents, archives

**Technical Notes**: See [docs/features/f009-file-uploads.md](docs/features/f009-file-uploads.md)

---

### F010: Message Search

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004

**What**: Users can search message history within servers.

**Acceptance Criteria**:

- [x] Full-text search across messages in a server
- [x] Filter by channel, author, date range
- [x] Results show context and link to original message
- [x] Search respects channel permissions

**Technical Notes**: See [docs/features/f010-message-search.md](docs/features/f010-message-search.md). PostgreSQL full-text search with GIN index. Filters: channel, author, date range, has:file, has:link. Results include highlighted snippets.

---

## P1 - Enhanced Features

| ID   | Feature                      | Status         | Size | Dependencies     |
| ---- | ---------------------------- | -------------- | ---- | ---------------- |
| F011 | Threads & Replies            | ✅ Done        | M    | F004             |
| F012 | Reactions & Emoji            | ✅ Done        | S    | F004             |
| F013 | Direct Messages              | ✅ Done        | M    | F004             |
| F014 | Live Streaming               | ✅ Done        | L    | F007             |
| F015 | Link Previews                | ✅ Done        | S    | F004             |
| F016 | Pinned Messages              | ✅ Done        | S    | F004             |
| F017 | Audit Logs                   | ✅ Done        | M    | F005             |
| F018 | Audio Notifications          | ✅ Done        | M    | F008             |
| F019 | User Settings                | ✅ Done        | L    | F006, F008, F018 |
| F020 | Global Admin System          | ✅ Done        | L    | F005             |
| F027 | Soundboard                   | ✅ Done        | M    | F005, F018       |
| F028 | Visual Effects               | ✅ Done        | M    | F005, F018       |
| F031 | Bug Report & Feature Request | ✅ Done        | M    | F001, F009, F020 |
| F032 | Slash Commands Pack          | ✅ Done        | S    | F004, F021f      |
| F033 | Settlers of Mars             | ❌ Removed     | XL   | F021             |
| F037 | Message Streaming API        | ✅ Done        | M    | F004, F024a      |
| F046 | Message Navigator            | ✅ Done        | M    | F004             |
| F047 | Scoped Permission Bitmaps    | ✅ Done        | L    | F005             |
| F053 | Server & Platform Settings   | ✅ Done        | M    | F019, F020       |
| F054 | Interactive Maps (GenUI)     | 🚧 In Progress | M    | F044, F050       |

---

## F020: Global Admin System

**Status**: ✅ Done | **Size**: L | **Priority**: High | **Complexity**: High

**What**: Comprehensive platform-wide administration system with hidden admin dashboard, user management, server monitoring, and global audit logging.

**Acceptance Criteria**:

- [x] Migration creates 4 new tables and modifies users table
- [x] Global admins can be granted/revoked with audit trail
- [x] Global admins automatically have ADMINISTRATOR in all servers
- [x] Suspending user invalidates sessions and prevents login
- [x] Force password reset invalidates sessions and requires reset
- [x] Create user with skip verification works
- [x] Login attempts tracked with IP/user agent
- [x] All admin actions logged
- [x] Last admin protection prevents system lockout
- [x] JWT tokens include isGlobalAdmin flag with revocation list
- [x] 15+ endpoints implemented and protected
- [x] Non-admins receive 403 FORBIDDEN
- [x] Rate limiting applied
- [x] /admin route only accessible to global admins
- [x] Admin dashboard displays stats
- [x] User management with search/filter/sort
- [x] Suspend/unsuspend users
- [x] Force password reset
- [x] Create users with verification skipped
- [x] Grant/revoke admin
- [x] Server overview
- [x] Activity log timeline
- [x] Design system compliant (teal accents, proper fonts)

**Technical Notes**: See [docs/features/f020-global-admin.md](docs/features/f020-global-admin.md). Complete implementation including database schema, service layer, API endpoints, middleware, and comprehensive frontend UI. Implements "Command Center" design aesthetic with teal accent color and design system tokens.

---

## F027: Soundboard

**Status**: ✅ Done | **Size**: M | **Dependencies**: F005, F018

**What**: Discord-style server soundboard where admins upload short audio clips that members can play. Includes procedurally generated notification sounds.

**Acceptance Criteria**:

- [x] Admins can upload audio files to server soundboard (max 5MB, 30s duration)
- [x] Supported formats: MP3, WAV, OGG, AAC, M4A
- [x] Members with USE_SOUNDBOARD permission can play sounds
- [x] Users can favorite sounds for quick access
- [x] Sound playback respects volume settings and rate limiting
- [x] Search/filter sounds by name
- [x] 11 procedurally generated notification sounds (F018 replacement)

**Technical Notes**: See [docs/features/f027-soundboard.md](docs/features/f027-soundboard.md). Uses S3/MinIO for storage, music-metadata for audio validation. Frontend SoundboardPanel component with zustand store. Procedural sounds generated using sine wave synthesis.

---

## F028: Visual Effects

**Status**: ✅ Done | **Size**: M | **Dependencies**: F005, F018

**What**: Screen-wide visual particle effects (fireworks, hearts, confetti, etc.) that users can send for everyone in a channel to see, with synchronized sound effects.

**Acceptance Criteria**:

- [x] Users with USE_VISUAL_EFFECTS permission can send 6 effect types
- [x] Effects broadcast to all channel members in real-time via WebSocket
- [x] Canvas-based particle system with unique animations per effect type
- [x] 5 second rate limit per user prevents spam
- [x] Procedurally generated sound effects for each effect type
- [x] Users can toggle effects on/off and control sound volume
- [x] Respects prefers-reduced-motion accessibility setting
- [x] Attribution toast shows who triggered the effect

**Technical Notes**: See [docs/features/f028-visual-effects.md](docs/features/f028-visual-effects.md). Custom particle system engine with per-effect physics. Effects: fireworks, hearts, thumbsUp, confetti, sparkles, spaghettiMonster. WebSocket events: effect:trigger, effect:triggered.

---

## F031: Bug Report & Feature Request System

**Status**: ✅ Done | **Size**: M | **Dependencies**: F001, F009, F020

**What**: User feedback system allowing submission of bug reports or feature requests from anywhere in the app. Includes type-specific fields, system info capture, and file attachments. Global admins manage submissions through Admin > Reports dashboard with status workflow.

**Acceptance Criteria**:

- [x] Floating trigger button in bottom-right corner opens feedback modal
- [x] Toggle between Bug Report and Feature Request types
- [x] Bug reports: title, description, severity, steps to reproduce, expected/actual behavior
- [x] Feature requests: title, description, use case, priority suggestion
- [x] System info auto-captured (browser, OS, screen size, URL)
- [x] File attachments supported
- [x] Admin dashboard with filterable table and statistics
- [x] Status workflow: open → in_review → planned → in_progress → resolved/wont_fix
- [x] Slide-over detail panel for viewing/editing reports

**Technical Notes**: See [docs/features/f031-bug-report-feature-request.md](docs/features/f031-bug-report-feature-request.md). Database: feedback_reports and feedback_attachments tables. Service layer with Result<T> pattern. Frontend: FeedbackModal, FeedbackTrigger, Admin Reports page with ReportDetailSlideOver.

---

## F032: Slash Commands Pack

**Status**: ✅ Done | **Size**: S | **Dependencies**: F004, F021f

**What**: Collection of fun and useful client-side slash commands: dice rolling, coin flipping, Magic 8-Ball, random picking, virtual hugs with hearts effect, public shoutouts, and countdown timers.

**Acceptance Criteria**:

- [x] `/coinflip` - Flip a coin with heads or tails result
- [x] `/roll` - Roll dice with notation support (XdY+Z)
- [x] `/pick` - Randomly pick from comma or space-separated options
- [x] `/8ball` - Magic 8-Ball answers yes/no questions
- [x] `/hug` - Virtual hug with hearts visual effect (F028)
- [x] `/shoutout` - Public recognition for a user
- [x] `/countdown` - Start a countdown timer (max 1 hour)
- [x] All commands appear in slash command autocomplete
- [x] Invalid input shows helpful error messages
- [x] Commands execute instantly (client-side)

**Technical Notes**: See [docs/features/f032-slash-commands.md](docs/features/f032-slash-commands.md). Utility functions in `apps/web/src/lib/slash-commands.ts`. Commands added to BUILTIN_COMMANDS array in MessageComposer. Unit tests with 30+ test cases covering dice parsing, edge cases, and formatting.

---

## F033: Settlers of Mars

**Status**: ❌ Removed | **Size**: XL

Removed in migration 0031. Game was not working; all code, services, types, DB tables, and documentation removed.

---

## F034: Custom Profile Pictures

**Status**: ✅ Done | **Size**: S | **Dependencies**: F009

**What**: Users can upload custom profile pictures.

**Technical Notes**: See [docs/features/f034-custom-profile-pictures.md](docs/features/f034-custom-profile-pictures.md). Backend provides avatar upload/delete endpoints with automatic center-crop to 256x256 JPEG. Frontend AvatarUpload component with preview. Max 8MB, supports PNG/JPEG/GIF.

---

## F035: Unread Messages Separator

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004

**What**: Visual separation between read and unread messages when opening a channel. A Discord-style red "NEW" line appears above the first unread message, and the view automatically scrolls to that position.

**Acceptance Criteria**:

- [x] Red "NEW" separator line appears above first unread message
- [x] Initial scroll position is at the separator (not bottom)
- [x] Switching channels marks previous channel as read
- [x] No separator shown if all messages are read or on first visit
- [x] Read state persists across sessions (database-backed)

**Technical Notes**: See [docs/features/f035-unread-separator.md](docs/features/f035-unread-separator.md). New `channel_read_state` table tracks per-user read position. Message fetch returns `firstUnreadMessageId` on initial load. UnreadSeparator component uses design system error color tokens.

---

## F036: Channel Unread Indicators & Mentions

**Status**: ✅ Done | **Size**: M | **Dependencies**: F035

**What**: Visual indicators in the channel list sidebar showing unread message counts and @mention badges. Builds on F035's read state tracking.

**Acceptance Criteria**:

- [x] White unread dot appears on channels with unread messages
- [x] Red mention badge with count for @username and @everyone mentions
- [x] Indicators clear when channel is selected
- [x] Real-time updates via WebSocket when new messages arrive
- [x] Mention count shows "99+" for counts over 99

**Technical Notes**: See [docs/features/f036-channel-unread-indicators.md](docs/features/f036-channel-unread-indicators.md). Messages store `mentionsUserIds` (JSONB array) and `mentionsEveryone` (boolean). Read-state service extended to count mentions. Frontend `unread.ts` store manages state.

---

## P2 - Plugin System & Agents

### Plugin Runtime

| ID    | Feature                 | Status     | Size | Deps  |
| ----- | ----------------------- | ---------- | ---- | ----- |
| F021a | Plugin Database Schema  | ❌ Removed | S    | F004  |
| F021b | Plugin Registry Backend | ❌ Removed | M    | F021a |
| F021c | Plugin Storage System   | ❌ Removed | S    | F021b |
| F021d | V8 Isolate Sandbox      | ❌ Removed | L    | F021c |
| F021e | Plugin Event Routing    | ❌ Removed | M    | F021d |
| F021f | Plugin UI Registration  | ❌ Removed | M    | F021e |
| F021g | Plugin Management UI    | ❌ Removed | M    | F021b |

### Plugin Permissions

| ID    | Feature                | Status     | Size | Deps  |
| ----- | ---------------------- | ---------- | ---- | ----- |
| F022a | Permission Enforcement | 📋 Ready   | M    | F021f |
| F022b | Permission Grant UI    | ⏸️ Blocked | S    | F022a |

### Plugin Marketplace

| ID    | Feature             | Status     | Size | Deps  |
| ----- | ------------------- | ---------- | ---- | ----- |
| F023a | Marketplace Backend | ⏸️ Blocked | M    | F022a |
| F023b | Marketplace UI      | ⏸️ Blocked | M    | F023a |
| F023c | Plugin Publishing   | 💡 Draft   | L    | F023a |

### Agent APIs

| ID   | Feature                  | Status         | Size | Deps             |
| ---- | ------------------------ | -------------- | ---- | ---------------- |
| F038 | Agent-Tailored APIs      | ✅ Done        | L    | F004, F010       |
| F042 | Agent Status Updates     | ✅ Done        | M    | F004, F037, F038 |
| F043 | Agent Thread API         | ✅ Done        | L    | F011, F038       |
| F044 | GenUI Components         | ✅ Done        | L    | F004, F037       |
| F050 | GenUI Overhaul (SSE+SVG) | ✅ Done        | XL   | F044, F004       |
| F052 | GenUI v3 — 10 New Blocks | ✅ Done        | L    | F050             |
| F045 | Native Agent Integration | 🚧 In Progress | XL   | F008, F038, F042 |
| F060 | Agent Governance APIs    | ✅ Done        | L    | F045, F005       |

---

## F046: Message Navigator

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004

**What**: Keyboard-native inline message navigator triggered by Up arrow in an empty chat input. Users can browse their own messages, search by content, filter by author (`@username`), and change channel scope (`#channel`). Selecting a message jumps to it in the scrollback. Mobile/tablet get a dedicated trigger button.

**Acceptance Criteria**:

- [x] Up arrow in empty input activates navigator mode
- [x] Default shows current user's own messages in current channel (newest first)
- [x] Text search filters messages by content
- [x] `@username` resolves to author filter pill
- [x] `#channel` resolves to channel scope filter pill
- [x] Arrow Up/Down navigates results, Enter jumps to message
- [x] Escape dismisses navigator
- [x] Mobile: dedicated clock/history button trigger
- [x] Touch targets meet 44px minimum height
- [x] Loading and empty states handled

**Technical Notes**: See [docs/features/f046-message-navigator.md](docs/features/f046-message-navigator.md). Complements F010 (full search modal) as a quick inline navigator. Reuses MentionAutocomplete data for @user resolution. Client-first data strategy with API fallback for deeper searches.

---

## F047: Scoped Permission Bitmaps

**Status**: ✅ Done | **Size**: L | **Dependencies**: F005

**What**: Replace hot-path role-join permission reads with scoped bitmap projections (global/server/channel), add route-security contracts with CI validation, and make permission configurability catalog-driven in UI.

**Acceptance Criteria**:

- [x] Projection tables + backfill migration for global/server/channel effective permissions
- [x] Projection recompute hooks wired to role/member/override write paths
- [x] Gateway + chat permission reads are projection-authoritative and fail closed on missing required projection rows
- [x] Route security manifest + validator enforce authz contracts for mounted gateway routes
- [x] Canonical permission catalog exposed via API and rendered dynamically in role/channel permission editors
- [x] Source-of-truth decision documented (projections stay derived caches in v1)
- [x] Gateway projection freshness monitor logs missing/stale projection alerts

**Technical Notes**: See [docs/plans/F047-permission-bitmap-v2.md](docs/plans/F047-permission-bitmap-v2.md), [docs/features/f005-roles-permissions.md](docs/features/f005-roles-permissions.md), and [docs/architecture/data-model/permissions.md](docs/architecture/data-model/permissions.md).

---

## F038: Agent-Tailored APIs

**Status**: ✅ Done | **Size**: L | **Dependencies**: F004, F010

**What**: Dedicated REST API endpoints optimized for AI agents. Provides compact, LLM-friendly response formats for channel context retrieval, cross-channel search, persistent memory storage, and channel activity polling. Includes FTS GIN index migration and memory table migrations.

**Acceptance Criteria**:

- [x] FTS GIN index migration creates index on messages.content
- [x] Agent Context API returns compact messages, pins, participants, files for a channel
- [x] Cross-channel search supports multiple channel IDs, channel name resolution, username filtering
- [x] Agent search returns compact results with plain-text highlights and optional facets
- [x] Agent memory CRUD endpoints work with JWT auth
- [x] Agent memory supports prefix-based key listing
- [x] Channel activity endpoint returns message count, participants, mention flag since timestamp
- [x] All agent endpoints use authMiddleware and return compact formats

**Technical Notes**: See [docs/features/f038-agent-apis.md](docs/features/f038-agent-apis.md). Plan: [docs/plans/F038-agent-apis.md](docs/plans/F038-agent-apis.md). Migrations: 0018_add_fts_gin_index.sql, 0019_add_bot_memory.sql.

---

## F042: Agent Status Updates

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004, F037, F038

Real-time agent status updates (e.g. "thinking...", "searching knowledge base...") with configurable colors. Displayed in typing indicator area with pulsing colored dot. Overrides streaming badge text during active message streaming. Auto-clears on stream start, message send, and 120s TTL expiry.

**Acceptance Criteria**:

- [x] PUT/DELETE endpoints for setting/clearing agent status
- [x] Status displayed in typing indicator with colored pulsing dot
- [x] Streaming badge shows status text instead of "Streaming..." when active
- [x] Auto-clear on stream start, message send, and 120s TTL
- [x] Rate limited (30/min), text max 200 chars, 5 color options

**Technical Notes**: See [docs/features/f042-agent-status-updates.md](docs/features/f042-agent-status-updates.md). Redis-only storage (no DB migration). Reuses existing pub/sub broadcast flow.

---

## F045: Native Agent Integration

**Status**: 🚧 In Progress | **Size**: XL | **Dependencies**: F008, F038, F042

**What**: First-class native agent support. Agents are real user accounts with `user_type = 'agent'`, authenticated via hashed API tokens. Includes agent profile management, server-level agent governance, activity tracking, and a structured artifact system.

**Acceptance Criteria**:

- [x] Agent user type (`user_type` column, `owner_id`, `agent_meta` JSONB)
- [x] Server agent settings (`agents_enabled`, `max_agents_per_user`)
- [x] API token system (SHA-256 hashed, `cmc_` prefix, scoped permissions)
- [x] Agent profile CRUD endpoints
- [x] Token management endpoints (create, list, revoke)
- [x] Agent status update endpoint (token auth with scope check)
- [x] Activity event tracking and feed endpoints
- [x] Artifact CRUD endpoints with sandboxed HTML render
- [x] WebSocket events for agent status, activity, and artifacts
- [ ] Frontend: Agent sidebar, detail panel, artifact viewer, settings tab
- [ ] Integration tests for token auth flow
- [ ] Documentation complete

**Technical Notes**: See [ADR-011](docs/adr/011-api-token-auth-design.md) for token auth design. Migrations 0024-0028. Plan: [docs/plans/F045-native-agent-integration.md](docs/plans/F045-native-agent-integration.md).

---

## F060: Agent Governance APIs (OpenClaw)

**Status**: ✅ Done | **Size**: L | **Dependencies**: F045, F005

**What**: Permission-based agent governance for OpenClaw integration. Adds three new permission bits (MANAGE_AGENTS, ASSIGN_AGENTS, TRANSFER_AGENT_OWNERSHIP), a native agent-to-conversation binding system (replacing config-file-driven bindings), relaxed agent governance from owner-only to permission-based, ownership transfer APIs, and expanded API token scopes with route-level enforcement.

**Acceptance Criteria**:

- [x] MANAGE_AGENTS, ASSIGN_AGENTS, TRANSFER_AGENT_OWNERSHIP permission bits
- [x] Permission catalog entries with "Agents" group
- [x] `agent_bindings` table (channel/thread/DM targets, priority, enabled)
- [x] Binding CRUD endpoints (`/servers/:serverId/agent-bindings`)
- [x] Agent update/delete relaxed from owner-only to MANAGE_AGENTS
- [x] Server agent settings relaxed from server-owner-only to MANAGE_AGENTS
- [x] Ownership transfer endpoint with TRANSFER_AGENT_OWNERSHIP permission
- [x] 6 new API token scopes (agents:manage, channels:manage, roles:manage, members:manage, server:manage, audit:read)
- [x] `requireScope()` enforcement on channel, role, server, and audit routes
- [x] All governance actions audit-logged
- [x] Route security policies updated

**Technical Notes**: Migration 0044. Breaking change: PATCH/DELETE `/agents/:userId` replaced with `/servers/:serverId/agents/:userId`. See `openclaw-commune-api-handoff.md` for requirements.

---

## P3 - Agent Intelligence

Future features for advanced agent capabilities. All deferred pending infrastructure prerequisites.

| ID   | Feature                                             | Status         | Size | Deps              |
| ---- | --------------------------------------------------- | -------------- | ---- | ----------------- |
| F039 | Agent Channel Summary (Digest)                      | 💡 Draft       | L    | F038              |
| F040 | WebSocket Activity Digest                           | 💡 Draft       | L    | F038              |
| F041 | Semantic Search                                     | ✅ Done        | XL   | F038              |
| F055 | Admin App Extraction                                | ✅ Done        | L    | F020              |
| F056 | Audit System Hardening                              | ✅ Done        | M    | F017, F020        |
| F058 | Artifact References in Messages                     | ✅ Done        | L    | F045d, F051, F009 |
| F065 | Agent–Category Bindings & Category-Scoped Artifacts | 🚧 In Progress | L    |                   |
| F066 | Whiteboard Artifact (Realtime CRDT)                 | 🚧 In Progress | L    | F063, F065        |

## F043: Agent-Centric Thread & Reply API

**Status**: ✅ Done | **Size**: L | **Dependencies**: F011, F038

Agent-optimized endpoints for thread discovery, context retrieval, and delta sync. Enables agents to find threads on their messages where users have replied, read compact thread context, and poll for new activity.

**Endpoints**:

- `GET /agents/threads` — List threads where agent authored the parent message (cursor pagination)
- `GET /agents/threads/:threadId/context` — Compact thread context (parent + replies, oldest-first)
- `GET /agents/threads/activity` — Delta sync for agent's threads since timestamp
- `POST /agents/messages/batch` — Batch fetch messages by ID (max 50)
- `GET /servers/:serverId/search/agent?inThread=` — Search within a specific thread

**Acceptance Criteria**:

- [x] Agent can discover threads on its own messages
- [x] Agent can fetch compact thread context with cursor pagination
- [x] Agent can poll for new thread activity (delta sync via `since`)
- [x] Agent can batch-fetch messages by ID
- [x] Agent can search within a specific thread
- [x] All endpoints use compact format, rate limited, auth required
- [x] `updated_at` column on threads for delta sync
- [x] New indexes for agent query patterns

**Technical Notes**: See [docs/plans/F043-agent-thread-api.md](docs/plans/F043-agent-thread-api.md). Migration: 0022_agent_thread_indexes.sql.

---

## F044: GenUI Component Messages

**Status**: ✅ Done | **Size**: L | **Dependencies**: F004, F037

Structured interactive UI blocks for chat messages. Agents can send messages with buttons, selects, tables, code blocks, media galleries, and modals. User interactions are relayed via WebSocket.

**Acceptance Criteria**:

- [x] Messages support optional `components` JSONB field with typed blocks
- [x] 7 block types: text, section, actions, media-gallery, separator, code, table
- [x] Button and select interactions via WebSocket `component:interaction` event
- [x] Modal system with form fields (text, textarea, select, toggle)
- [x] Container styling: accent color + variant backgrounds
- [x] Stream finalization with components
- [x] Server-side validation (block limits, text lengths, action ID format)
- [x] Full frontend rendering with design system tokens

**Technical Notes**: See [docs/features/f044-genui-component-messages.md](docs/features/f044-genui-component-messages.md). Migration: 0023_add_message_components.sql. ADR: [010-genui-jsonb-components](docs/adr/010-genui-jsonb-components.md).

---

**F039 - Agent Channel Summary**: AI-powered channel digest summaries with topic extraction and action items. Deferred because agents can self-summarize raw messages and no LLM integration exists in the codebase. See [docs/features/f039-agent-channel-summary.md](docs/features/f039-agent-channel-summary.md).

**F040 - WebSocket Activity Digest**: Server-push activity digest events over WebSocket. Deferred because it breaks the reactive event pattern (all existing WS events are user-triggered, zero are timer-based). REST polling via F038 satisfies the same use case. See [docs/features/f040-agent-ws-activity-digest.md](docs/features/f040-agent-ws-activity-digest.md).

**F041 - Semantic Search**: ✅ Implemented. Vector embedding-based semantic search using pgvector + nomic-embed-text via Ollama. Hybrid search (keyword + semantic) with RRF fusion. See [docs/features/f041-semantic-search.md](docs/features/f041-semantic-search.md).

---

## Completed Features

<details>
<summary>Click to expand completed features</summary>

### F001a: User Authentication (Backend)

- Auth routes: register, login, refresh, logout, verify-email, resend-verification
- JWT tokens: 15min access + 7d refresh with rotation
- Password hashing: argon2id with secure parameters
- Rate limiting: 5 failed login attempts per 15 min per IP
- Email verification flow (dev mode logs to console)
- Redis session storage with TTL

### F001b: User Authentication (Frontend)

- Login/Register forms with real-time Zod validation
- Auth store (Zustand) with localStorage persistence
- Proactive token refresh (12-minute interval before 15-minute expiry)
- Protected routes with route memory (redirect back after login)
- Multi-tab logout support via storage events
- AuthLayout, LoginForm, RegisterForm, ProtectedRoute components
- Full integration with F001a backend API

### F002: Server Creation & Management

- Full backend API (CRUD for servers, invites, members)
- Database schema (servers, members, roles, member_roles, invites, categories, channels)
- Frontend components (ServerList, CreateServerModal, InviteModal, ServerSettings)
- Zustand state management
- S3 icon upload support
- Soft delete with 30-day cleanup job

### F003: Channel System (Text)

- Full backend API (CRUD for channels and categories)
- Category/channel service with permission checks (MANAGE_CHANNELS)
- Unique channel names within category enforcement
- 500 channels / 50 categories limits per server
- Position-based ordering for drag-drop reordering
- Frontend components (ChannelList, CreateCategoryModal, CreateChannelModal, EditChannelModal)
- Zustand channel store with grouped channels/categories
- Channel-level permission overrides implemented in F005, enforcement hardened 2026-02-18

### F004: Real-time Messaging

- **F004a Backend**: Messages table with indexes, REST API (GET/POST/PATCH/DELETE), cursor-based pagination (50 default, 100 max), permission checks (SEND_MESSAGES, MANAGE_MESSAGES)
- **F004b WebSocket**: Bun native WebSocket with JWT auth, Redis pub/sub for multi-instance support, connection manager, typing indicators (10s timeout), optimistic updates with nonce
- **F004c Frontend**: WebSocket store with auto-reconnect, messages store with optimistic updates, MessageList with infinite scroll, MessageItem with edit/delete, MessageComposer with typing indicators, TypingIndicator component, markdown parser (bold, italic, code, links, mentions)

### F005: Roles & Permissions

- Shared permission utilities (`@commune/permissions` package)
- Role service with CRUD operations (create, update, delete, reorder)
- Member service for role assignment
- REST API endpoints for roles and members
- Channel permission overrides table with deny/allow masks
- Permission computation: `(base_perms & ~deny) | allow`
- Role hierarchy enforcement (higher position = more authority)
- Frontend roles store with WebSocket event handlers
- PermissionGrid component (17 permissions grouped by category)
- RoleEditor component with color picker
- RolesTab and MembersTab for ServerSettings
- Real-time updates via Redis pub/sub
- **Enhancements (2026-01-13)**:
  - Channel Override UI with tri-state ChannelPermissionGrid (Inherit/Allow/Deny)
  - `@commune/permissions` shared package for DRY permission utilities
  - Member service tests and permission utility tests (17 tests)
- **Hardened enforcement (2026-02-18)**:
  - All chat service operations now use `checkChannelPermission` (channel-level) instead of server-level checks
  - Channel overrides enforced for: messages, threads, reactions, pins, read state
  - ATTACH_FILES and MENTION_EVERYONE now checked per-channel
- Gateway agent routes now require server membership
- **Scoped bitmap rollout (2026-02-19, F047)**:
  - Added global/server/channel permission projection tables with backfill + recompute hooks
  - Permission reads are projection-authoritative with fail-closed behavior for missing required projection rows
  - Route-policy security contracts validated in CI and catalog-driven permission UI

### F006: Voice Rooms

- **Media Service (Rust)**: LiveKit token generation, voice participant state in Redis, HTTP handlers for join/leave/participants
- **Gateway Service**: Voice service with permission checks (CONNECT, SPEAK), REST routes for voice channel state, WebSocket handlers for voice events
- **Real-time Events**: Redis pub/sub for voice:join, voice:leave, voice:state_update events across instances
- **Frontend**: Zustand voice store with LiveKit connection placeholder, VoiceChannel/VoiceParticipant/VoiceControls/VoiceStatusBar components
- **Features**: Mute/deafen sync, push-to-talk support, speaking indicator animations, auto-disconnect on WebSocket close
- **Tests**: Voice service tests covering participants, channel state, state updates

### F007: Screen Share

- **Media Service (Rust)**: Screen share state management in Redis, single-screener enforcement via SETNX, auto-cleanup on disconnect
- **Gateway Service**: startScreenShare/stopScreenShare functions with SPEAK permission check, REST endpoints for screen start/stop, WebSocket handlers
- **Real-time Events**: voice:screen_started, voice:screen_stopped events via Redis pub/sub
- **Frontend**: Screen share state in voice store, screen share button in VoiceControls (disabled when another user is sharing), streaming indicator in VoiceParticipant, ScreenShareViewer component
- **Features**: Single screen share per channel, quality options (720p30, 1080p30, 1080p60), auto-stop on leave/disconnect
- **Tests**: 10 new test cases for screen share start/stop, permission checks, conflict handling

### F008: Presence & Status

- **Presence Service**: Redis HASH for ephemeral state (status, lastSeen, connectedAt), activity tracking with 5-minute TTL
- **Gateway Service**: REST endpoints (GET/PATCH @me/presence, GET user presence, POST batch), WebSocket lifecycle integration
- **Real-time Events**: presence:update via Redis pub/sub to all user's servers
- **Idle Detection**: Background job (60-second interval) transitions inactive users to idle after 5 minutes
- **Frontend**: Zustand presence store, PresenceIndicator component (colored dot), StatusPicker component
- **Features**: Online/idle/dnd/offline status, custom status text (128 chars, persisted to PostgreSQL), activity display
- **Tests**: 34 new test cases for presence service operations

### F009: File Uploads

- **Database**: Files table (id, uploaderId, channelId, messageId, filename, size, contentType, s3Key, width, height, thumbnailKey)
- **Backend**: File service with ATTACH_FILES permission check, S3 upload/delete, image dimension extraction
- **Image Processing**: Thumbnail generation (400px max) using sharp library
- **REST API**: POST /channels/:channelId/files (upload), GET /files/:id (download), DELETE /files/:id
- **Message Integration**: Messages can include fileIds, attachments loaded in batch to avoid N+1
- **Frontend**: FileUploader component (drag-drop, paste, file picker), AttachmentPreview component (inline images, file downloads)
- **Limits**: 25MB max file size, allowed types: images (png, jpg, gif, webp), documents (pdf, txt), archives (zip)
- **Tests**: File service tests covering upload, permissions, deletion, batch loading

### F010: Message Search

- **Database**: GIN index on messages.content for PostgreSQL full-text search
- **Backend**: Search service with permission-aware channel filtering, getViewableChannelIds() helper
- **REST API**: GET /servers/:id/search with query params: q, channelId, authorId, before, after, hasFile, hasLink, limit, offset
- **Search Features**: Full-text search using plainto_tsquery, relevance ranking with ts_rank, highlighted snippets with `<mark>` tags
- **Filters**: Channel filter, author filter, date range (before/after), has:file, has:link
- **Frontend**: SearchModal with debounced search, filter panel, SearchResultItem with staggered animations
- **Permission Handling**: Only searches channels user has VIEW_CHANNELS permission for, respects channel-level overrides
- **Tests**: Search service tests covering permissions, filters, pagination, highlights

### F011: Threads & Replies

- **Database**: threads table (id, channelId, parentMessageId, name, creatorId, replyCount, lastReplyAt, lastReplyAuthorId, archivedAt, createdAt), messages.threadId column
- **Backend**: Thread service with Result<T> pattern, SEND_MESSAGES permission for create/reply, MANAGE_MESSAGES for archive
- **REST API**: POST /messages/:id/thread, GET /threads/:id, GET /threads/:id/messages, POST /threads/:id/messages, GET /channels/:id/threads, POST /threads/:id/archive
- **WebSocket Events**: thread:create, thread:reply (client→server), thread:created, thread:reply, thread:updated, thread:archived (server→client)
- **Real-time**: Redis pub/sub broadcasts thread events to all connected clients
- **Frontend**: ThreadPanel (side panel with replies), ThreadIndicator (reply count on parent messages), threads store with optimistic updates
- **Features**: One thread per message (unique constraint), required initial reply, batch loading thread summaries, nonce-based optimistic updates
- **Tests**: Thread service tests covering create, reply, archive, permissions, batch loading

### F012: Reactions & Emoji

- **Database**: message_reactions table with unique constraint (messageId, userId, emoji)
- **Backend**: Reaction service with Result<T> pattern, ADD_REACTIONS permission, MANAGE_MESSAGES for removing others' reactions
- **REST API**: PUT/DELETE /messages/:id/reactions/:emoji, GET /messages/:id/reactions
- **WebSocket Events**: reaction:add, reaction:remove (client→server), reaction:added, reaction:removed (server→client)
- **Real-time**: Redis pub/sub broadcasts reactions to all connected clients
- **Frontend**: ReactionBar component with toggle behavior, EmojiPicker with quick reactions and categories
- **Features**: Idempotent add (ON CONFLICT DO NOTHING), batch loading with getReactionsForMessages(), optimistic UI updates
- **Tests**: 17 reaction service tests covering permissions, idempotency, batch loading

### F013: Direct Messages

- **Database**: dm_conversations, dm_participants, dm_messages, dm_message_reactions tables, files table extended with dm_conversation_id/dm_message_id
- **Backend**: DM service with Result<T> pattern, participant-based permissions (simpler than role-based)
- **REST API**: Full CRUD for conversations, messages, reactions, participants; user search endpoint
- **WebSocket Events**: dm:send, dm:edit, dm:delete, dm:typing, dm:reaction:add/remove (client→server), dm:message:new/updated/deleted, dm:typing:update, dm:reaction:added/removed, dm:conversation:new (server→client)
- **Real-time**: Redis pub/sub via dm:user:{userId} channels, connection manager subscribes on connect
- **Features**: 1:1 and group DMs (2-10 participants), findOrCreate prevents duplicates, markdown/files/reactions parity with channels, typing indicators
- **Tests**: 38 DM service tests covering conversations, messages, reactions, participants, permissions

### F015: Link Previews

- **Database**: link_previews JSONB column on messages and dm_messages tables
- **Backend**: Link preview service with URL extraction, OpenGraph parsing, Redis caching (1hr TTL)
- **Security**: Blocks localhost, private IPs (10.x, 192.168.x, 172.16-31.x), non-HTTP protocols
- **Features**: Max 5 URLs per message, 3-second timeout per fetch, fallback to title tag
- **Frontend**: LinkPreviewCard component with favicon, site name, title, description, image thumbnail
- **Tests**: Link preview service tests covering URL extraction, OpenGraph parsing, caching, timeout

### F029: Bomberman Multiplayer Game

**Status**: ❌ Removed | **Size**: XL

Removed in migration 0031. Game was not working; all code, services, types, DB tables, and documentation removed.

---

### F030: Enhanced Slash Command Autocomplete

**Status**: ✅ Done | **Size**: S | **Dependencies**: F021f (Plugin UI Registration)

**What**: Improve slash command autocomplete with fuzzy search, recent commands history, and command preview panel.

**Acceptance Criteria**:

- [x] Fuzzy matching for command names (e.g., "bmbr" matches "bomberman")
- [x] Recent commands section showing up to 3 most recently used commands per server
- [x] Command preview panel showing full description and options before selection
- [x] Recent commands persisted in localStorage per server (30-day TTL)
- [x] Match highlighting in fuzzy search results
- [x] Responsive design - preview panel hidden on mobile screens

**Technical Implementation**:

- `apps/web/src/lib/command-search.ts`: Custom fuzzy search algorithm (no external dependencies)
- `apps/web/src/stores/recentCommands.ts`: Zustand store with localStorage persistence
- `apps/web/src/components/CommandAutocomplete/CommandPreviewPanel.tsx`: Preview panel component
- Enhanced `CommandAutocomplete.tsx` with integrated fuzzy search and recent commands
- 37 unit tests covering fuzzy search and recent commands functionality

---

### F048: Actors Schema Redesign (Users + Agents Separation)

**Status**: ✅ Done | **Size**: M | **Dependencies**: None

**What**: Redesign the database schema to separate human users and AI agents. Rename `users` to `actors` (shared identity table), extract auth data to `user_credentials`, and agent data to proper `agents` table. Eliminates sentinel values, adds DB-level constraints, isolates credentials.

**Acceptance Criteria**:

- [x] `user_credentials` table holds email, password, suspension for humans only
- [x] `agents` table holds owner_id (NOT NULL), agent_meta for agents only
- [x] No sentinel values (no fake emails, no `AGENT_NO_LOGIN` passwords)
- [x] All 30+ FK references preserved via table rename
- [x] Zero-downtime migration with rollback at each phase
- [x] Auth login/register uses `user_credentials`
- [x] Agent CRUD uses `agents` table

**Plan**: [docs/plans/F048-actors-schema-redesign.md](docs/plans/F048-actors-schema-redesign.md)

### F049: Rename `userType` → `actorType` in API Responses

**Status**: ✅ Done | **Size**: S | **Dependencies**: F048

**What**: Complete the F048 terminology migration by renaming the `userType` field to `actorType` in all API responses, shared types, and frontend consumers. Aligns the API layer with the database column name (`actor_type`) and Drizzle property (`actorType`).

**Acceptance Criteria**:

- [ ] `UserType` type alias renamed to `ActorType` (with deprecated alias)
- [ ] `User.userType` → `User.actorType` in shared types
- [ ] `AgentProfile.userType` → `AgentProfile.actorType`
- [ ] `UserWithActivity.userType` → `UserWithActivity.actorType`
- [ ] Admin routes return `actorType` instead of `userType`
- [ ] Agent profile API returns `actorType` instead of `userType`
- [ ] Member search query param renamed to `actorType`
- [ ] Frontend admin page and agent settings updated
- [ ] All tests pass

**Plan**: [docs/plans/F049-usertype-to-actortype-api-rename.md](docs/plans/F049-usertype-to-actortype-api-rename.md)

### F052: GenUI v3 — 10 New Block Types

**Status**: ✅ Done | **Size**: L | **Dependencies**: F050

Added 10 structured block types optimized for agent data presentation and workflow management: stat-delta, comparison, timeline, stepper, approval, diff-viewer, sparkline-row, poll, checklist, heatmap-calendar.

**Acceptance Criteria**:

- [x] 10 new block types with TypeScript type definitions
- [x] Server-side validation for all new blocks
- [x] React components with design system integration
- [x] Wired into ComponentRenderer dispatch
- [x] All existing tests pass

---

### F051: Channel-Scoped Artifacts with User Uploads and Permissions

**Status**: 🚧 In Progress | **Size**: L | **Dependencies**: F045d, F045e

**What**: Extend artifacts to be channel-aware, user-uploadable, and permission-gated. Three new permission bits (VIEW_ARTIFACTS, UPLOAD_ARTIFACTS, MANAGE_ARTIFACTS) control access with channel-level overrides. Adds search (FTS) across artifact title/summary and a new ArtifactUploadForm in the UI.

**Acceptance Criteria**:

- [x] Permission bits 22-24 added (VIEW_ARTIFACTS, UPLOAD_ARTIFACTS, MANAGE_ARTIFACTS)
- [x] Permission catalog entries with "Artifacts" group
- [x] Migration 0037: FTS indexes on artifacts title/summary, VIEW_ARTIFACTS granted to default roles
- [x] POST /artifacts no longer requires agent:artifacts scope, checks UPLOAD_ARTIFACTS
- [x] GET /artifacts supports `search` param with full-text search
- [x] DELETE /artifacts respects MANAGE_ARTIFACTS permission
- [x] ArtifactBrowser accepts channelId, search, canUpload, canManageAny props
- [x] ArtifactUploadForm modal for user-created artifacts
- [x] Artifacts button hidden when user lacks VIEW_ARTIFACTS
- [x] `commune_list_artifacts` OpenClaw agent tool

**Plan**: `docs/plans/F051-channel-artifacts.md` (plan file removed after completion)

---

### F053: Server & Platform Settings

**Status**: ✅ Done | **Size**: M | **Dependencies**: F019, F020

**What**: Two-tier settings system allowing server owners to configure operational limits (screen share quality, file upload size, feature toggles) and global admins to set platform-wide defaults that cap server settings.

**Acceptance Criteria**:

- [x] `settings` JSONB column on `servers` table for per-server configuration
- [x] `platform_settings` table for global admin defaults
- [x] Server settings API: GET/PATCH `/servers/:serverId/settings`
- [x] Platform settings API: GET/PATCH `/admin/settings`
- [x] Settings hierarchy: platform defaults cap server settings
- [x] "Limits" tab in server settings modal
- [x] "Settings" page in admin panel
- [x] Settings enforced in voice (screen share quality) and file upload services
- [x] `ServerSettings` and `PlatformSettings` types in `packages/types`
- [x] `capScreenShareQuality()` utility function

**Technical Notes**: See [docs/features/f053-server-platform-settings.md](docs/features/f053-server-platform-settings.md). Settings stored as JSONB with defaults applied at read time. Platform settings cap server settings via min/max comparison.

---

### F057: Inbound Webhooks

**Status**: ✅ Done | **Size**: L | **Dependencies**: F004, F045b, F048

**What**: Receive alerts and notifications from external services (Prometheus Alertmanager, Grafana, GitHub, GitLab, etc.) via webhook URLs bound to specific channels. Rich embeds via GenUI components, built-in formatters for common services, full management UI in server settings.

**Acceptance Criteria**:

- [x] Webhook CRUD API (create, list, get, update, delete, regenerate token)
- [x] Public ingest endpoint at `/api/v1/webhooks/ingest/:webhookId/:token`
- [x] Webhook actor with `actorType: "webhook"` for message authoring
- [x] Hashed token storage with timing-safe comparison
- [x] Generic formatter (content + optional GenUI components)
- [x] Alertmanager formatter — adaptive layout: detailed (1 alert), AccordionBlock (2-5), TableBlock (6+). Container + link buttons + commonLabels + relative timestamps
- [x] Grafana formatter — legacy + unified alerting (Grafana 8+). StatDeltaBlock for values, AccordionBlock/TableBlock for multi-alert, link buttons (View Rule, Dashboard, Silence)
- [x] GitHub formatter (push, PR, issues, comments, CI, releases, deployments) with CardBlock, TableBlock, AlertBlock, BadgeGroupBlock
- [x] GitLab formatter (push, MR, issues, notes, pipelines with StepperBlock, releases, deployments)
- [x] Rate limiting: 30 requests/min per webhook, 10 creates/hour per user
- [x] Delivery log with 7-day retention
- [x] "Webhooks" tab in ServerSettings with full CRUD UI
- [x] Token reveal modal with copy-to-clipboard
- [x] Test webhook button
- [x] Delivery log viewer
- [x] Server admin only (MANAGE_SERVER permission)
- [x] Audit trail for all webhook management actions
- [x] Link-out buttons (ButtonElement `url` field) for "View PR", "View Pipeline", etc.

**Technical Notes**: See [docs/features/f057-inbound-webhooks.md](docs/features/f057-inbound-webhooks.md). Migration 0042. Uses existing actor model, API token patterns, and GenUI component system.

---

### F058: Artifact References in Messages

**Status**: ✅ Done | **Size**: L | **Dependencies**: F045d, F051, F009

**What**: Users and agents can attach references to existing artifacts when sending chat messages. Referenced artifacts display as compact preview cards (type, title, summary, author) below the message text. An "Attach Artifact" popover picker with search and type filtering in the message composer. OpenClaw agents can reference artifacts via the `commune_send_message` tool.

**Acceptance Criteria**:

- [x] Messages can include artifact references (0-10 per message)
- [x] Junction table `message_artifact_refs` with positional ordering
- [x] Compact preview card in messages (type icon, title, summary, author, timestamp)
- [x] Clicking preview opens ArtifactViewer modal
- [x] Popover picker with search (FTS) and type filtering
- [x] Staged artifact chips (removable) above composer input
- [x] Validation: exists, same server, VIEW_ARTIFACTS permission
- [x] Batch loading (no N+1) for message lists
- [x] OpenClaw `commune_send_message` supports `artifactIds`
- [x] Deleted artifacts cascade-remove junction rows (refs silently vanish)

**Technical Notes**: See [docs/features/f058-artifact-references.md](docs/features/f058-artifact-references.md). Migration 0043.

---

### F059: Prometheus Metrics

**Status**: ✅ Done | **Size**: M | **Dependencies**: None

**What**: Expose Prometheus-compatible `/metrics` endpoints on both gateways (main + admin), collecting HTTP request metrics, WebSocket connection/message metrics, app-level pub/sub event counters (by event type), and build info. DB metrics via `postgres_exporter`, raw Redis metrics via `redis_exporter` (both infra-level). VPN-only access via Traefik's existing IP allowlist middleware. Uses `@hono/prometheus` + `prom-client`.

**Acceptance Criteria**:

- [ ] `GET /metrics` on both gateways returns Prometheus text exposition format
- [ ] HTTP metrics: `commune_http_request_duration_seconds`, `commune_http_requests_total`
- [ ] WebSocket metrics: `commune_ws_connections_active`, `commune_ws_messages_total`
- [ ] Pub/sub event counter: `commune_pubsub_events_total` (labeled by event type)
- [ ] Build info: `commune_build_info` with version and git_commit labels
- [ ] `/metrics` bypasses auth gate (public, VPN-restricted at infra layer)
- [ ] Traefik routes `/metrics` through `admin-whitelist` middleware in production

**Technical Notes**: See [docs/features/f059-prometheus-metrics.md](docs/features/f059-prometheus-metrics.md).

---

### F061: Pre-Launch Hardening (Reliability & Security)

**Status**: ✅ Done | **Size**: L | **Dependencies**: F004c, F045, F057

**What**: Six-item pre-launch hardening pass spanning Commune gateway, web client, and the OpenClaw Commune plugin. Closes verified gaps in real-time message delivery (publish retry, reconnect backfill), WebSocket abuse surface (per-connection rate limit, null-origin rejection), file-serving XSS (safer content disposition), and OpenClaw outbound flooding (per-account token bucket, redirect-safe media fetch). Explicit non-goal: do not touch GenUI, artifact, or streaming-block creation paths.

**Acceptance Criteria**:

- [x] Transient Redis publish failures are retried up to 3x with exponential backoff before giving up
- [x] Web client and OpenClaw plugin backfill missed messages on WebSocket reconnect using the existing `after` cursor
- [x] WebSocket connections are rate-limited per-connection (soft bucket for ephemeral, hard bucket for writes) with close-on-violation
- [x] WebSocket upgrade requests with missing `Origin` header are rejected with 403
- [x] File-serving route forces `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff` for non-allowlisted MIME types (including SVG)
- [x] OpenClaw plugin outbound sends are rate-limited per account (10/s sustained, 20 burst) and carry an idempotency nonce
- [x] OpenClaw media-fetch path uses `redirect: "manual"` and re-validates every hop against `validateUrl`
- [x] No regressions in GenUI, artifact, or streaming-block creation paths

**Technical Notes**: See [docs/features/f061-pre-launch-hardening.md](docs/features/f061-pre-launch-hardening.md) and [docs/plans/F061-pre-launch-hardening.md](docs/plans/F061-pre-launch-hardening.md). Builds on existing `publishMessageEvent` infrastructure in `apps/gateway/src/platform/pubsub.ts` and the `validateUrl` SSRF guard in `openclaw-commune/src/runtime.ts:20-65`. No new dependencies, no migrations.

---

### F062: Message Nonce Idempotency

**Status**: ✅ Done | **Size**: M | **Dependencies**: F004, F013, F061

**What**: Close the latent nonce-dedup bug in Commune's channel and DM message POST paths. The gateway accepts a `nonce` field on the wire and forwards it to the Redis pub/sub broadcast (which the web client's optimistic-UI reconciliation depends on), but never stores it — so a retried POST silently creates duplicate database rows. This feature adds a `message_nonces` dedup table, makes `createMessage`/`sendDMMessage` idempotent under retry (201 with the original row on conflict), and unlocks future retry work on the outbound path. Covers channels and DMs together because the bug is architecturally identical and the fix is a single migration.

**Acceptance Criteria**:

- [ ] `POST /api/v1/channels/:channelId/messages` with a nonce that already exists for `(channel_id, author_id)` returns 201 with the **original** message row and does NOT insert a duplicate
- [ ] `POST /api/v1/dm/conversations/:conversationId/messages` with a nonce that already exists for `(conversation_id, author_id)` returns 201 with the **original** message row and does NOT insert a duplicate
- [ ] POST without a nonce keeps its current behavior (unconditional insert)
- [ ] A POST whose nonce matches an existing row but whose `content` differs returns the stored row AND logs a structured warning with both (redacted) payload hashes, so client bugs are visible
- [ ] The new `message_nonces` table has a unique constraint on `(scope_type, scope_id, author_id, nonce)` that rejects concurrent duplicate inserts
- [ ] A daily background cleanup job deletes nonces older than 7 days (configurable) so the dedup table does not grow unbounded
- [ ] The web optimistic-UI path still works — `apps/web/src/stores/messages.ts` reconciliation is unaffected (same pub/sub broadcast, same nonce field)
- [ ] Zero changes to GenUI, artifact, streaming, or approval flow code
- [ ] Migration is additive: rolling back is `DROP TABLE message_nonces` with no data loss in `messages` or `dm_messages`
- [ ] OpenClaw plugin's `ensureNonce` doc comment in `outbound.ts` is updated from "do NOT ship retry" to "retry is safe; reuse the same nonce"

**Technical Notes**: See [docs/features/f062-message-nonce-idempotency.md](docs/features/f062-message-nonce-idempotency.md) and [docs/plans/F062-message-nonce-idempotency.md](docs/plans/F062-message-nonce-idempotency.md). Single migration (0046). Closes the landmine marker in `openclaw-commune/src/outbound.ts` (F061 HIGH-1). Enables future retry work on the plugin outbound path and any client-side retry logic. No dependencies bumped, no new packages, no wire contract changes.

---

### F063: Artifact Editor with Phased Collaboration

**Status**: ✅ Done | **Size**: L | **Dependencies**: F045d, F051, F058, F047, F056, F053

**What**: Turns artifacts from frozen snapshots into editable documents. Introduces a new `EDIT_ARTIFACTS` permission bit, a CodeMirror 6-based `ArtifactEditor` supporting text/markdown/json with syntax highlighting and a split markdown preview, a rolling 50-version snapshot history per artifact with copy-forward restore, and a soft-lock presence model ("X is editing") that prevents simultaneous edit conflicts. Live-read viewers auto-refresh silently when someone else saves via a new `artifact:updated` WebSocket event. Explicitly phased: Phase A (this feature) is solo-edit + live reads; Phase B (future feature) is CRDT-backed real-time concurrent editing.

**Acceptance Criteria** (excerpt — full list in the spec):

- [ ] New `EDIT_ARTIFACTS` permission bit in the Artifacts catalog group, auto-granted where `UPLOAD_ARTIFACTS` is granted
- [ ] `PUT /artifacts/:id` authorization broadens from author-only to `EDIT_ARTIFACTS OR author`; author fallback preserved
- [ ] `artifact_versions` table with rolling 50-version retention and copy-forward restore
- [ ] New routes: `POST/DELETE /artifacts/:id/lock`, `GET /artifacts/:id/versions`, `GET /artifacts/:id/versions/:vid`, `POST /artifacts/:id/versions/:vid/restore`
- [ ] New WebSocket events: `artifact:lock_acquired`, `artifact:lock_released`, `artifact:updated` (payload extended with `editorId` + `versionNumber`)
- [ ] New `ArtifactEditor` component (CodeMirror 6, lazy-loaded), `ArtifactHistoryPanel`, Edit button in `ArtifactViewer`, soft-lock presence badge, auto-refresh for passive viewers
- [ ] `html` and `image` artifact types remain read-only (no edit button)
- [ ] Audit log entry on save and restore; lock events are NOT audited

**Technical Notes**: See [docs/features/f063-artifact-editor.md](docs/features/f063-artifact-editor.md). Design package created in a Phase 2+3 design-only session: [docs/designs/F063/](docs/designs/F063/) (wireframe + design brief + 6 polished HTML mockups), [docs/reviews/f063-architecture-review.md](docs/reviews/f063-architecture-review.md) (13 ARCH decisions, Phase B readiness analysis), [docs/reviews/f063-security-review.md](docs/reviews/f063-security-review.md) (design-phase security audit: 0 Critical, 4 High, 8 Medium, 4 Low, 5 Info — shippable once Highs are addressed), [ADR-015: Editor Library Choice](docs/adr/015-f063-editor-library-choice.md) (CodeMirror 6 lazy-loaded), [ADR-016: Version Storage](docs/adr/016-f063-artifact-version-storage.md) (full snapshots via TOAST). **No implementation started** — the spec's Decisions section now carries concrete resolutions for all 29 previously-open items (3 initial + 10 architect gaps + 7 designer UX + 4 security Highs + 5 security new questions). Every bullet is normative for Phase 4. Additional implementation-discipline guidance (M-001 through M-008, L-001/L-002/L-004) lives in the security review and is applied during coding without spec amendments. Migration number reserved as 0047; spec also records the ARCH-011 backfill deviation (split migration + background job, do not inline).

### F064: Create Artifact via File Upload

**Status**: ✅ Done | **Size**: M | **Dependencies**: F051

**What**: Users and agents create artifacts by uploading a file. New `POST /api/v1/artifacts/upload` multipart endpoint infers `ArtifactType` from MIME/extension (markdown / html / json / text / image), stores content inline (UTF-8 for text, base64 data URL for images), defaults the title to the filename, and returns the same envelope as the existing JSON create. Surfaced in the web client's `ArtifactUploadForm` (drop-zone fallback to paste mode), in `commune-cli` (`artifact upload <path>`), and with a downstream handoff for the OpenClaw plugin.

**Acceptance Criteria**:

- [ ] `POST /api/v1/artifacts/upload` accepts multipart (file, serverId, optional channelId/title/summary) and returns `{ok, value: Artifact}`
- [ ] Five file-type mappings supported; unsupported extension → 400 UNSUPPORTED_TYPE; > 5 MB → 413 TOO_LARGE
- [ ] Reuses `UPLOAD_ARTIFACTS` permission gate and existing `fileUpload` rate-limit bucket
- [ ] Web UI drop-zone in `ArtifactUploadForm` with fallback to paste mode when file cleared
- [ ] `commune-cli artifact upload <path>` subcommand uploads a local file via multipart
- [ ] `docs/handoffs/F064-downstream.md` documents the endpoint for the OpenClaw plugin
- [ ] Gateway integration tests cover golden path per type, unsupported/oversize/permission edge cases, title override
- [ ] No schema changes, no migrations

**Technical Notes**: See [docs/features/f064-artifact-file-upload.md](docs/features/f064-artifact-file-upload.md). Builds on the existing `artifact-service.createArtifact` path, `UPLOAD_ARTIFACTS` permission (F051), `fileUpload` rate-limit bucket, and `FileUploader` FE component. Observability reuses the existing `artifact_save_total` counter with new `type` values (`upload_success`, `upload_rejected_unsupported`, `upload_rejected_too_large`). No gateway-shared metric changes.

---

## Dependency Graph

```
F001a (Auth Backend) ✅
├── F001b (Auth Frontend) ✅
├── F002 (Servers) ✅ ─┬── F003 (Channels) ✅ ── F004 (Messages) ✅ ─┬── F009 (Files) ✅
│                      │                                            ├── F010 (Search) ✅
│                      │                                            ├── F011 (Threads) ✅
│                      │                                            ├── F012 (Reactions) ✅
│                      │                                            ├── F013 (DMs) ✅
│                      │                                            └── F015 (Previews)
│                      │
│                      └── F005 (Roles) ✅ ─┬── F006 (Voice) ✅ ── F007 (Screen) ✅ ── F014 (Stream)
│                                           └── F017 (Audit)
│
├── F008 (Presence) ✅
│
├── F018 (Audio Notifications) ✅
│
├── F019 (User Settings) ✅
│
└── F020 (Global Admin System) ✅

F004 ─┬─→ F021a (Plugin Schema) ─→ F021b ─→ F021c ─→ F021d ─→ F021e ─→ F021f
      │                                │                              │
      │                                └──────────→ F021g ←──────────┘
      │                                               │
      │                                F022a ←────────┘
      │                                  │
      │                                F022b
      │                                  │
      │                                F023a ─→ F023b
      │
      └─→ F024a ─→ F024b ─┬→ F024c ─→ F024d
                          │     │
                          │     └─→ F025a ─┬→ F025b
                          │                └→ F025c
                          │                      │
                          └─→ F024e         F026a ─→ F026b ─┬→ F026c
                                                            └→ F026d

F004 ─→ F046 (Message Navigator) [complements F010]

F004 + F010 + F024a ─→ F038 (Agent APIs) ─┬→ F039 (Channel Summary)
                                           ├→ F040 (WS Activity Digest)
                                           ├→ F041 (Semantic Search)
                                           ├→ F042 (Agent Status Updates)
                                           └→ F043 (Agent Thread API)

F004 + F024a + F037 ─→ F044 (GenUI Component Messages) ─→ F050 (GenUI Overhaul — SSE + SVG) ─→ F052 (GenUI v3 — 10 New Blocks)
```
