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

| Component | Change | Details |
|-----------|--------|---------|
| services/media | New | Rust service for LiveKit integration |
| packages/types/events | Existing | VoiceStateEvent, RedisVoiceEvent |
| apps/gateway/routes | New | voice-routes.ts |
| apps/gateway/services | New | voice-service.ts |
| apps/web/components | New | VoiceChannel, VoiceControls, ParticipantList |
| apps/web/stores | New | voice.ts for voice state |
| apps/web/services | New | voice.ts for LiveKit client |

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
TTL: None (cleaned up on leave/disconnect)
```

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Join voice | User has CONNECT permission | Joins channel | Receives LiveKit token, appears in participants |
| Join denied | User lacks CONNECT permission | Tries to join | 403 Forbidden |
| Self-mute | User in voice channel | Toggles mute | VoiceStateEvent broadcast to all |
| Leave voice | User in voice channel | Leaves or disconnects | Removed from participants, event broadcast |
| Speaking indicator | User speaks | Audio detected | speaking: true in state |
| User limit | Channel has limit 5, 5 users present | 6th user tries to join | Channel full error |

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
- `apps/web/src/stores/voice.ts` - Zustand voice store
- `apps/web/src/components/VoiceChannel/` - Voice channel in sidebar
- `apps/web/src/components/VoiceParticipant/` - Individual participant
- `apps/web/src/components/VoiceControls/` - Mute/Deafen/Disconnect
- `apps/web/src/components/VoiceStatusBar/` - Connection status bar

**Tests**:
- `apps/gateway/src/services/voice-service.test.ts` - 18 tests
