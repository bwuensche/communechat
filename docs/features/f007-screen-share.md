# Feature: Screen Share

**ID**: F007 | **Status**: ⏸️ Blocked (needs F006) | **Priority**: P0 | **Size**: M

## What

Users can share their screen or specific application windows while in a voice channel. Other participants can view the shared screen in real-time with configurable quality settings.

## Why

- Essential for collaborative work (pair programming, presentations)
- Gaming use case: share gameplay with friends
- Enables "Watch Together" functionality

## Acceptance Criteria

- [ ] Users in voice channels can start screen sharing
- [ ] Users can choose to share entire screen or specific window
- [ ] Screen share can include audio (system audio capture)
- [ ] Only one active screen share per voice channel at a time
- [ ] Viewers can toggle between screen share and other video feeds
- [ ] Quality options: 720p/30fps, 1080p/30fps, 1080p/60fps
- [ ] Screen share initiator can stop sharing at any time
- [ ] Permissions: requires SPEAK permission to share

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| services/media | Modify | Screen share track handling |
| apps/web/components | New | ScreenSharePicker, ScreenShareViewer |
| apps/web/services/voice.ts | Modify | Add screen share methods |
| packages/types/events | Existing | voice:screen event in RedisVoiceEvent |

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

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Start share | User in voice with SPEAK | Starts screen share | streaming: true, viewers see feed |
| Stop share | User sharing screen | Stops sharing | streaming: false, feed ends |
| Conflict | User A sharing | User B tries to share | Error: another user is sharing |
| Disconnect | User sharing | Disconnects | Screen share auto-stops |
| Permission denied | User lacks SPEAK | Tries to share | 403 Forbidden |

## Dependencies

- **Requires**: F006 (Voice Rooms) - must be in voice to share
- **Blocks**: F014 (Live Streaming) - extends screen share

## Open Questions

- [ ] Allow multiple screen shares? (Suggestion: No, too complex)
- [ ] Auto-pause voice activity while sharing? (Suggestion: No)
- [ ] Mobile screen share support? (Suggestion: Phase 2)
