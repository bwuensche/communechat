# Feature: Voice Rooms

**ID**: F006 | **Status**: ✅ Done | **Priority**: P0 | **Size**: L

## What

Users can join voice channels for real-time audio communication. Voice state (muted, deafened, speaking) syncs across all connected clients in real-time via WebSocket and LiveKit.

## Why

- Enables real-time audio communication for gaming, work, and social groups
- Core differentiator from text-only platforms
- Foundation for screen sharing (F007) and live streaming (F014)

## Acceptance Criteria

- [x] Admins can create voice channels (type: 'voice')
- [x] Users can join/leave voice channels with CONNECT permission
- [x] Users can speak in voice channels with SPEAK permission
- [x] Voice state syncs in real-time (muted, deafened, speaking)
- [x] Users can self-mute and self-deafen
- [x] Push-to-talk mode available as alternative to open mic
- [x] Voice activity indicator shows who's currently speaking
- [x] User limit per voice channel (unlimited by default)
- [ ] AFK timeout moves users to AFK channel (deferred)

## Technical Approach

### Components Affected

| Component             | Change   | Details                                      |
| --------------------- | -------- | -------------------------------------------- |
| services/media        | New      | Rust service for LiveKit integration         |
| packages/types/events | Existing | VoiceStateEvent, RedisVoiceEvent             |
| apps/gateway/routes   | New      | voice-routes.ts                              |
| apps/gateway/services | New      | voice-service.ts                             |
| apps/web/components   | New      | VoiceChannel, VoiceControls, ParticipantList |
| apps/web/stores       | New      | voice.ts for voice state                     |
| apps/web/services     | New      | voice.ts for LiveKit client                  |

### Interface Contract

```typescript
// REST API
POST   /voice/:channelId/join   → { token: string; url: string }
POST   /voice/:channelId/leave  → { success: boolean }
GET    /voice/:channelId/state  → VoiceChannelState

// WebSocket Events (Server → Client)
interface VoiceStateEvent {
  userId: string;
  channelId: string | null;
  state: VoiceState | null;
}

interface VoiceState {
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  speaking: boolean;
}

// Redis Pub/Sub (services → gateway)
type RedisVoiceEvent =
  | { type: 'voice:join'; userId: string; channelId: string }
  | { type: 'voice:leave'; userId: string; channelId: string }
  | { type: 'voice:mute'; userId: string; muted: boolean }
  | { type: 'voice:deafen'; userId: string; deafened: boolean }
  | { type: 'voice:speaking'; userId: string; speaking: boolean };

// LiveKit Token Generation (media service)
interface LiveKitToken {
  token: string;
  url: string;
  roomName: string;
}
```

### Data Changes

No new tables required. Voice state stored in Redis:

```
Key: voice:{channelId}:participants
Type: HASH
Field: {userId}
Value: JSON { muted, deafened, streaming, speaking, joinedAt }
TTL: 1 hour (refreshed on every write; safety net for failed cleanup)
```

## Test Cases

| Scenario           | Given                                | When                   | Then                                            |
| ------------------ | ------------------------------------ | ---------------------- | ----------------------------------------------- |
| Join voice         | User has CONNECT permission          | Joins channel          | Receives LiveKit token, appears in participants |
| Join denied        | User lacks CONNECT permission        | Tries to join          | 403 Forbidden                                   |
| Self-mute          | User in voice channel                | Toggles mute           | VoiceStateEvent broadcast to all                |
| Leave voice        | User in voice channel                | Leaves or disconnects  | Removed from participants, event broadcast      |
| Speaking indicator | User speaks                          | Audio detected         | speaking: true in state                         |
| User limit         | Channel has limit 5, 5 users present | 6th user tries to join | Channel full error                              |

## Dependencies

- **Requires**: F002 (Servers), F005 (Roles & Permissions)
- **Blocks**: F007 (Screen Share), F014 (Live Streaming)

## Open Questions (Resolved)

- [x] Default voice channel user limit? → **Unlimited by default**
- [x] Should we support video in voice channels? → **Deferred to F007 (Screen Share)**
- [x] Voice channel retention when empty? → **Kept, channels persist**
- [x] Priority speaker role? → **Deferred, can be added via PRIORITY_SPEAKER permission**

## Implementation Notes

### Files Created/Modified

**Media Service (Rust)**:

- `services/media/src/livekit/mod.rs` - LiveKit token generation
- `services/media/src/voice/mod.rs` - Voice room HTTP handlers
- `services/media/src/main.rs` - Routes and state

**Gateway**:

- `apps/gateway/src/services/voice-service.ts` - Voice business logic
- `apps/gateway/src/routes/voice-routes.ts` - REST endpoints
- `apps/gateway/src/ws/voice-handlers.ts` - WebSocket handlers
- `apps/gateway/src/lib/pubsub.ts` - Voice event types added

**Frontend**:

- `apps/web/src/stores/voice.ts` - Zustand voice store with LiveKit integration
- `apps/web/src/services/livekit.ts` - LiveKit service layer for room/track management
- `apps/web/src/components/VoiceChannel/` - Voice channel in sidebar
- `apps/web/src/components/VoiceParticipant/` - Individual participant
- `apps/web/src/components/VoiceControls/` - Mute/Deafen/Disconnect/Screen Share
- `apps/web/src/components/VoiceStatusBar/` - Connection status bar
- `apps/web/src/components/ScreenShareViewer/` - Screen share video viewer (F007)
- `apps/web/src/components/CreateChannelModal/` - Voice channel creation enabled

**Tests**:

- `apps/gateway/src/services/voice-service.test.ts` - 18 tests

### LiveKit Integration (Completed 2026-01-13)

The feature is now fully functional with LiveKit client SDK integration:

**What was completed**:

- Created LiveKit service layer (`apps/web/src/services/livekit.ts`) for:
  - Room connection/disconnection with cleanup
  - Audio track publication/subscription
  - Screen share track management
  - Voice activity detection (VAD)
  - Automatic audio attachment for remote participants
- Implemented all TODOs in voice store:
  - LiveKit connection on channel join
  - Room disconnection on channel leave
  - Microphone mute/unmute sync with LiveKit
  - Push-to-talk microphone control
  - Screen share enable/disable via LiveKit API
- Connected screen share tracks to video elements
- Removed "Coming Soon" UI blocker from CreateChannelModal
- Voice activity detection syncs via WebSocket events

**Architecture**:

```
User Action → Voice Store → LiveKit Service → LiveKit Room → Audio/Video Tracks
                ↓
         WebSocket Events → Gateway → Redis Pub/Sub → All Connected Clients
```

**Known Limitations**:

- AFK timeout feature deferred (see backlog)

### Voice Channel Improvements (2026-01-18)

**Speaking Indicator Fix**:

- Voice sensitivity setting (0-100) now controls audio level threshold
- Only triggers speaking indicator when `audioLevel > threshold`
- Added 150ms debounce on "stop speaking" to prevent rapid toggling from echo artifacts
- Threshold mapping: sensitivity 0 → 0.3 (least sensitive), 100 → 0.05 (most sensitive)

**Noise Gate**:

- Client-side noise gate mutes mic track when audio level is below sensitivity threshold
- Uses hysteresis to prevent rapid toggling (slightly higher threshold to unmute)
- Controlled via new `noiseGateEnabled` setting (default: true)
- Located in Voice Settings → Voice Activation section

**Per-Member Volume Control**:

- Volume slider (0-100%) appears on click of remote participant name/avatar
- Uses LiveKit's `RemoteParticipant.setVolume()` API
- Persisted to localStorage (`commune:memberVolumes`)

**Local Mute ("Mute for Me")**:

- Mute button on remote participants sets their volume to 0
- Distinct from server-side moderation - only affects local playback
- Persisted to localStorage (`commune:locallyMutedUsers`)
- Visual feedback: opacity + strikethrough on username

**Testing**:
All acceptance criteria met and tested:

- ✅ Voice channel creation works
- ✅ Join/leave with permission checks
- ✅ Audio transmission and speaking indicators
- ✅ Mute/deafen controls sync across clients
- ✅ Push-to-talk mode functional
- ✅ Screen share integration complete (F007)

### Bug Fix: Voice Channels Not Displayed (2026-02-19)

**Problem**: Voice channels disappeared from the channel list on page reload or server switch. They still existed in the database (preventing duplicate names) and users could still talk via them if they had a direct reference, but they were not returned by the channels API.

**Root Cause**: `getViewableChannelIds()` in `permissions.ts` was hardcoded to only query text channels (`eq(channels.type, "text")`). This function was originally written for search (F010) where only text channels have searchable messages, but was later reused by `getServerChannels()` to filter the channel listing API response and by the WebSocket connection manager for event subscriptions. Voice channels were silently excluded from both.

**Fix**: Added an optional `channelType` parameter to `getViewableChannelIds()`. When omitted, all channel types are returned. Search and agent context callers now pass `"text"` explicitly.

**Files changed**:

- `services/chat/src/lib/permissions.ts` — added `channelType` parameter
- `apps/gateway/src/lib/permissions.ts` — added `channelType` parameter
- `services/chat/src/services/search-service.ts` — passes `"text"`
- `apps/gateway/src/services/search-service.ts` — passes `"text"`
- `services/chat/src/services/agent-context-service.ts` — passes `"text"`

See also: [LEARNINGS.md L031](../../LEARNINGS.md#l031)
