# Feature: Live Streaming

**ID**: F014 | **Status**: ✅ Done | **Priority**: P1 | **Size**: L

## What

Discord-style "Go Live" streaming for voice channels. Users can broadcast their screen to voice channel participants (2-25 viewers) with viewer tracking, quality selection, and a dedicated stream chat overlay. This extends F007 Screen Share with richer streaming features.

## Why

- Enhanced streaming experience beyond simple screen share
- Viewer tracking lets streamers see who's watching
- Stream chat enables viewer interaction without cluttering channel chat
- Quality selection for different bandwidth scenarios

## Acceptance Criteria

- [x] Users in voice channels can "Go Live" to start streaming
- [x] Stream title and quality selection (720p30, 1080p30, 1080p60, 1440p30, 1440p60)
- [x] Only one active stream per voice channel
- [x] Viewer list with count (max 25 viewers)
- [x] Dedicated stream chat overlay
- [x] Stream auto-ends when streamer leaves voice
- [x] Viewers auto-removed when they leave voice
- [x] Streams are mutually exclusive with screen share

## Technical Approach

### Key Difference: Screen Share vs Go Live

| Aspect          | Screen Share (F007)                | Go Live Streaming (F014)           |
| --------------- | ---------------------------------- | ---------------------------------- |
| Purpose         | Quick sharing during conversations | Focused broadcast mode             |
| Viewer tracking | None                               | Full viewer list with count        |
| Metadata        | None                               | Title, start time, quality         |
| Chat            | Uses channel chat                  | Dedicated stream chat overlay      |
| UI              | Inline viewer                      | Expanded theater mode with overlay |
| State           | Just `streaming: boolean`          | Full stream object with metadata   |

### Components Affected

| Component                  | Change | Details                                           |
| -------------------------- | ------ | ------------------------------------------------- |
| services/media             | New    | Stream module in Rust                             |
| apps/gateway/services      | New    | stream-service.ts                                 |
| apps/gateway/routes        | New    | stream-routes.ts                                  |
| apps/gateway/ws            | New    | stream-handlers.ts                                |
| apps/gateway/lib/pubsub.ts | Modify | Stream events                                     |
| apps/web/stores            | New    | stream.ts Zustand store                           |
| apps/web/components        | New    | GoLiveModal, StreamViewer, StreamChat, ViewerList |
| packages/types             | Modify | Stream entity types and events                    |
| packages/utils             | Modify | Stream validation schemas                         |

### Interface Contract

```typescript
// REST API
POST   /voice/:channelId/stream/start   → { stream: LiveStream }
POST   /voice/:channelId/stream/end     → { success: boolean }
GET    /voice/:channelId/stream         → { stream: LiveStream | null }
GET    /voice/:channelId/stream/viewers → { viewers: StreamViewer[], count: number }
POST   /voice/:channelId/stream/join    → { stream: LiveStream, viewers: StreamViewer[], chat: StreamChatMessage[] }
POST   /voice/:channelId/stream/leave   → { success: boolean }
POST   /voice/:channelId/stream/chat    → { message: StreamChatMessage }
GET    /voice/:channelId/stream/chat    → { messages: StreamChatMessage[] }

// WebSocket Events (Client → Server)
'stream:start': { channelId: string; title?: string; quality?: '720p30' | '1080p30' | '1080p60' | '1440p30' | '1440p60' }
'stream:end': { channelId: string }
'stream:join': { channelId: string }
'stream:leave': { channelId: string }
'stream:chat': { channelId: string; content: string }

// WebSocket Events (Server → Client)
'stream:started': { stream: LiveStream }
'stream:ended': { channelId: string; streamerId: string }
'stream:viewer_joined': { channelId: string; viewer: StreamViewer; viewerCount: number }
'stream:viewer_left': { channelId: string; userId: string; viewerCount: number }
'stream:chat': { channelId: string; message: StreamChatMessage }

// Entity Types
interface LiveStream {
  channelId: string;
  streamerId: string;
  streamerUsername: string;
  title: string;
  quality: '720p30' | '1080p30' | '1080p60' | '1440p30' | '1440p60';
  startedAt: Date;
  viewerCount: number;
}

interface StreamViewer {
  userId: string;
  username: string;
  avatarUrl: string | null;
  joinedAt: Date;
}

interface StreamChatMessage {
  id: string;
  channelId: string;
  authorId: string;
  authorUsername: string;
  authorAvatarUrl: string | null;
  content: string;
  createdAt: Date;
}
```

### Data Changes

No database tables. Stream state is ephemeral in Redis:

```
stream:{channelId} → HASH
  - streamerId: string
  - streamerUsername: string
  - title: string
  - quality: string
  - startedAt: ISO timestamp

stream:{channelId}:viewers → HASH
  - {userId}: JSON { username, avatarUrl, joinedAt }

stream:{channelId}:chat → LIST
  - [JSON message objects, newest at head]
  - Capped at 200 messages via LTRIM
```

## Test Cases

| Scenario              | Given                    | When                        | Then                                 |
| --------------------- | ------------------------ | --------------------------- | ------------------------------------ |
| Start stream          | User in voice with SPEAK | Starts "Go Live"            | Stream created, event broadcast      |
| End stream            | User streaming           | Ends stream                 | Stream deleted, viewers notified     |
| Conflict              | Stream active in channel | Another user tries to start | 409 error                            |
| Join stream           | User in voice            | Joins stream                | Added to viewers, gets stream + chat |
| Leave stream          | User viewing             | Leaves stream               | Removed from viewers                 |
| Stream chat           | User in stream           | Sends message               | Message broadcast to all             |
| Auto-cleanup streamer | User streaming           | Leaves voice                | Stream auto-ends                     |
| Auto-cleanup viewer   | User viewing             | Leaves voice                | Auto-removed from viewers            |
| Mutual exclusion      | User screen sharing      | Tries Go Live               | Disabled button                      |

## Dependencies

- **Requires**: F006 (Voice Rooms), F007 (Screen Share)
- **Blocks**: None

## Open Questions

- [x] Should stream chat persist after stream ends? → No (ephemeral)
- [x] Should streams be exclusive with screen share? → Yes (both use same LiveKit track; mutual exclusion is implicit via LiveKit single-track behavior, not API-enforced)
- [x] Stream duration limit? → None (monitor usage)

## Implementation Notes

### Files Created

| File                                          | Purpose                      |
| --------------------------------------------- | ---------------------------- |
| `services/media/src/stream/mod.rs`            | Rust stream state management |
| `apps/gateway/src/services/stream-service.ts` | Stream business logic        |
| `apps/gateway/src/routes/stream-routes.ts`    | REST endpoints               |
| `apps/gateway/src/ws/stream-handlers.ts`      | WebSocket handlers           |
| `apps/web/src/stores/stream.ts`               | Zustand store                |
| `apps/web/src/components/GoLiveModal/*`       | Stream start modal           |
| `apps/web/src/components/StreamViewer/*`      | Theater mode view            |
| `apps/web/src/components/StreamChat/*`        | Chat overlay                 |
| `apps/web/src/components/ViewerList/*`        | Viewer list sidebar          |

### Files Modified

| File                                                             | Changes                |
| ---------------------------------------------------------------- | ---------------------- |
| `services/media/src/main.rs`                                     | Added stream routes    |
| `services/media/src/voice/mod.rs`                                | Auto-cleanup on leave  |
| `services/media/Cargo.toml`                                      | Added uuid crate       |
| `apps/gateway/src/index.ts`                                      | Register stream routes |
| `apps/gateway/src/lib/pubsub.ts`                                 | Stream event types     |
| `apps/gateway/src/ws/websocket-handler.ts`                       | Stream event routing   |
| `apps/gateway/src/ws/ws-validation.ts`                           | Stream message schemas |
| `apps/web/src/components/VoiceControls/VoiceControls.tsx`        | Go Live button         |
| `apps/web/src/components/VoiceControls/VoiceControls.module.css` | Go Live styles         |
| `packages/types/src/entities/index.ts`                           | Stream types           |
| `packages/types/src/events/index.ts`                             | Stream events          |
| `packages/utils/src/validation.ts`                               | Stream validation      |

### Redis Keys

- `stream:{channelId}` - Stream metadata hash
- `stream:{channelId}:viewers` - Viewer info hash
- `stream:{channelId}:chat` - Chat messages list (capped at 200)

### Error Codes

- `ALREADY_STREAMING` - Another user is streaming in the channel
- `STREAM_EXISTS` - Channel already has an active stream
- `NO_STREAM` - No active stream in channel
- `NOT_STREAMER` - User is not the stream owner
- `NOT_IN_CHANNEL` - User must be in voice channel
- `NOT_VIEWING` - User is not viewing the stream
- `VIEWER_LIMIT` - Stream is full (max 25 viewers)
- `PERMISSION_DENIED` - User lacks SPEAK permission
- `TITLE_TOO_LONG` - Stream title exceeds 100 characters
- `INVALID_CONTENT` - Chat message is empty or exceeds 2000 characters
- `RATE_LIMITED` - Too many requests (stream start: 5/min, join: 10/min, chat: 30/min)

### Security Features

- **XSS Protection**: Chat message content is HTML-sanitized before storage
- **Rate Limiting**: WebSocket stream operations are rate-limited per user
- **Input Validation**: Title (max 100 chars) and chat content (max 2000 chars) validated
- **Atomic Operations**: Viewer count uses Lua script to prevent race conditions

## Viewer UX

### Joining a Stream

Users can watch streams from other participants in their voice channel by clicking the streaming icon next to the streamer's name in the voice participant list:

**Visual Indicators**:

- Streaming icon (monitor/screen icon) appears next to participants who are broadcasting
- Icon pulses with cyan/teal color animation to draw attention
- Hover state: icon scales up (1.1x) with pointer cursor
- Tooltip shows "Click to watch stream" for remote streamers
- Streamer's own icon is disabled with tooltip "You are streaming"

**User Flow**:

1. User A starts "Go Live" in a voice channel
2. User B (in same voice channel) sees streaming icon appear next to User A
3. User B clicks the icon → `joinStream(channelId)` is called
4. StreamViewer component opens in theater mode
5. User B sees:
   - Stream video with LiveKit track
   - Viewer list sidebar showing all current viewers
   - Stream chat overlay for interaction
   - Stream metadata (title, quality, viewer count)

**Implementation Details**:

- **Component**: `VoiceParticipant.tsx` renders clickable streaming icon
- **Props**: `channelId` passed from parent `VoiceChannel.tsx` to enable join
- **Store**: `useStreamStore().joinStream(channelId)` handles API call and state
- **API**: `POST /voice/:channelId/stream/join` validates user is in voice channel
- **State**: `isViewing: true` triggers theater mode rendering in `App.tsx`

**Restrictions**:

- User MUST be in the voice channel to watch (backend validates)
- Returns `NOT_IN_CHANNEL` error if user attempts to join from outside
- Maximum 25 concurrent viewers per stream (enforced by backend)
- Only one stream allowed per channel (mutual exclusion)
