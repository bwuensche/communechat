# Feature: Screen Share

**ID**: F007 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

## What

Users can share their screen or specific application windows while in a voice channel. Other participants can view the shared screen in real-time with configurable quality settings.

## Why

- Essential for collaborative work (pair programming, presentations)
- Gaming use case: share gameplay with friends
- Enables "Watch Together" functionality

## Acceptance Criteria

- [x] Users in voice channels can start screen sharing
- [x] Users can choose to share entire screen or specific window
- [x] Screen share can include audio (system audio capture)
- [x] Only one active screen share per voice channel at a time
- [x] Viewers can toggle between screen share and other video feeds
- [x] Quality options: 720p/30fps, 1080p/30fps, 1080p/60fps
- [x] Screen share initiator can stop sharing at any time
- [x] Permissions: requires SPEAK permission to share

## Technical Approach

### Components Affected

| Component                  | Change   | Details                               |
| -------------------------- | -------- | ------------------------------------- |
| services/media             | Modify   | Screen share track handling           |
| apps/web/components        | New      | ScreenSharePicker, ScreenShareViewer  |
| apps/web/services/voice.ts | Modify   | Add screen share methods              |
| packages/types/events      | Existing | voice:screen event in RedisVoiceEvent |

### Interface Contract

```typescript
// REST API
POST   /voice/:channelId/screen/start  → { success: boolean }
POST   /voice/:channelId/screen/stop   → { success: boolean }

// LiveKit Client
await room.localParticipant.setScreenShareEnabled(true, {
  audio: true,  // Include system audio
  video: {
    resolution: { width: 1920, height: 1080 },
    frameRate: 30,
  },
});

// WebSocket Event
interface VoiceStateEvent {
  userId: string;
  channelId: string;
  state: {
    muted: boolean;
    deafened: boolean;
    streaming: boolean;  // true when screen sharing
    speaking: boolean;
  };
}

// Browser API
const stream = await navigator.mediaDevices.getDisplayMedia({
  video: { cursor: 'always' },
  audio: true,
});
```

### Data Changes

No new tables. Screen share state tracked in existing Redis voice state:

- `streaming: boolean` field in voice state hash

## Test Cases

| Scenario          | Given                    | When                  | Then                              |
| ----------------- | ------------------------ | --------------------- | --------------------------------- |
| Start share       | User in voice with SPEAK | Starts screen share   | streaming: true, viewers see feed |
| Stop share        | User sharing screen      | Stops sharing         | streaming: false, feed ends       |
| Conflict          | User A sharing           | User B tries to share | Error: another user is sharing    |
| Disconnect        | User sharing             | Disconnects           | Screen share auto-stops           |
| Permission denied | User lacks SPEAK         | Tries to share        | 403 Forbidden                     |

## Dependencies

- **Requires**: F006 (Voice Rooms) - must be in voice to share
- **Blocks**: Extends screen share from F006

## Open Questions

- [x] Allow multiple screen shares? → No, single screener per channel enforced
- [x] Auto-pause voice activity while sharing? → No, voice continues
- [x] Mobile screen share support? → Deferred to Phase 2

## Implementation Notes

### Files Modified

| File                                                            | Changes                                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `services/media/src/screen/mod.rs`                              | Full screen share state management with SETNX for single-screener enforcement |
| `services/media/src/main.rs`                                    | Added screen start/stop/status routes                                         |
| `services/media/src/voice/mod.rs`                               | Auto-cleanup on leave via `force_stop_screen_share`                           |
| `apps/gateway/src/services/voice-service.ts`                    | `startScreenShare`, `stopScreenShare` with permission checks                  |
| `apps/gateway/src/routes/voice-routes.ts`                       | REST endpoints for screen share                                               |
| `apps/gateway/src/ws/voice-handlers.ts`                         | WebSocket handlers for screen events                                          |
| `apps/gateway/src/ws/websocket-handler.ts`                      | Event routing for `voice:screen_start`, `voice:screen_stop`                   |
| `apps/web/src/stores/voice.ts`                                  | Screen share state and actions                                                |
| `apps/web/src/components/VoiceControls/VoiceControls.tsx`       | Screen share button                                                           |
| `apps/web/src/components/VoiceParticipant/VoiceParticipant.tsx` | Streaming indicator                                                           |

### Files Created

| File                                                                     | Purpose                |
| ------------------------------------------------------------------------ | ---------------------- |
| `apps/web/src/components/ScreenShareViewer/ScreenShareViewer.tsx`        | Video viewer component |
| `apps/web/src/components/ScreenShareViewer/ScreenShareViewer.module.css` | Viewer styles          |
| `apps/web/src/components/ScreenShareViewer/index.ts`                     | Export barrel          |

### Redis Keys

- `voice:{channelId}:screenshare` - Stores active screener's user ID (STRING, set via SETNX)

### Error Codes

- `ALREADY_SHARING` - Another user is already sharing in the channel
- `NOT_SHARING` - User tried to stop but isn't sharing
- `NOT_IN_CHANNEL` - User must be in voice channel to share
- `PERMISSION_DENIED` - User lacks SPEAK permission

### Bug Fixes

**2026-01-13: Screen Share Viewer Not Displaying**

**Issue**: Screen share showed black screen for both sharer and viewers.

**Root causes**:

1. ScreenShareViewer component was never imported/rendered in App.tsx
2. Incorrect LiveKit API - used `getTrack()` instead of `getTrackPublication()`

**Resolution**:

- Added ScreenShareViewer overlay rendering in `apps/web/src/App.tsx` when `currentScreenSharer` is set
- Added overlay styles to `apps/web/src/App.module.css` (dark background, centered positioning)
- Fixed `apps/web/src/services/livekit.ts` to use correct `getTrackPublication()` API in attach/detach methods
