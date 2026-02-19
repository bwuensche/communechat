# Feature: Audio Notifications

**ID**: F018 | **Status**: ✅ Complete | **Priority**: P1 | **Size**: M

## What

Users hear warm, playful sound effects for key actions (sending messages, receiving mentions, voice channel events). Sounds are configurable per-event with master volume control and automatically mute when user status is Do Not Disturb.

## Why

- Audio feedback creates a more engaging, responsive experience
- Notifications help users stay aware of activity without watching the screen
- Customization respects different user preferences and work environments
- DND integration ensures sounds don't disrupt focused work

## Acceptance Criteria

- [x] Message sent plays confirmation sound
- [x] New message in inactive channel/blurred window plays notification
- [x] @mention plays distinct alert sound
- [x] New DM (when not viewing that DM) plays notification
- [x] Voice channel join/leave plays sounds for users in same channel
- [x] User connecting to voice channel hears connection confirmation
- [x] Errors play soft alert sound
- [x] Master enable/disable toggle mutes all sounds
- [x] Master volume slider controls overall loudness
- [x] Per-sound enable/disable toggles work correctly
- [x] "Respect DND" setting mutes all sounds when user status is DND
- [x] Preview buttons play sounds in settings UI
- [x] Preferences persist across page refresh (localStorage)
- [x] Reset to defaults restores original settings

## Technical Approach

### Components Affected

| Component           | Change | Details                                     |
| ------------------- | ------ | ------------------------------------------- |
| packages/types      | New    | SoundEvent type, AudioPreferences interface |
| apps/web/services   | New    | AudioService class for playback             |
| apps/web/stores     | New    | audio.ts Zustand store                      |
| apps/web/hooks      | New    | useAudioNotifications.ts                    |
| apps/web/components | New    | UserSettings modal, AudioTab, VolumeSlider  |
| apps/web/public     | New    | Sound files (MP3)                           |
| apps/web/App.tsx    | Modify | Initialize audio, setup handlers            |

### Interface Contract

```typescript
// Sound Events
type SoundEvent =
  | "message:sent"
  | "message:received"
  | "mention:received"
  | "dm:received"
  | "voice:join"
  | "voice:leave"
  | "voice:connected"
  | "reaction:received"
  | "thread:reply"
  | "upload:complete"
  | "error";

// Audio Preferences
interface SoundSettings {
  enabled: boolean;
  volume: number; // 0-100
}

interface AudioPreferences {
  masterEnabled: boolean;
  masterVolume: number; // 0-100
  respectDnd: boolean;
  sounds: Record<SoundEvent, SoundSettings>;
}

// Audio Store Actions
interface AudioState {
  preferences: AudioPreferences;
  playSound: (sound: SoundEvent) => Promise<void>;
  previewSound: (sound: SoundEvent) => Promise<void>;
  setMasterEnabled: (enabled: boolean) => void;
  setMasterVolume: (volume: number) => void;
  setRespectDnd: (respect: boolean) => void;
  setSoundEnabled: (sound: SoundEvent, enabled: boolean) => void;
  setSoundVolume: (sound: SoundEvent, volume: number) => void;
  resetToDefaults: () => void;
}
```

### Data Changes

No database changes. Preferences stored in localStorage (`commune:audioPreferences`).

## Test Cases

| Scenario          | Given                          | When                       | Then                             |
| ----------------- | ------------------------------ | -------------------------- | -------------------------------- |
| Send message      | Master enabled                 | User sends message         | Hear sent sound                  |
| Receive message   | Channel not active             | New message arrives        | Hear receive sound               |
| Receive mention   | User is mentioned              | New message with @username | Hear mention sound               |
| DND blocks sounds | Status is DND, respectDnd=true | Any sound event            | No sound plays                   |
| Individual toggle | message:sent disabled          | User sends message         | No sound plays                   |
| Volume control    | Master at 50%, sound at 50%    | Sound plays                | Volume is 25% (0.5 \* 0.5)       |
| Preview sound     | In settings                    | Click preview button       | Sound plays at configured volume |
| Persist settings  | Change settings                | Refresh page               | Settings preserved               |

## Dependencies

- **Requires**: F008 (Presence & Status) - for DND status check
- **Enhanced by**: F027 (Soundboard) - provided procedurally generated notification sounds
- **Blocks**: None

## Implementation Notes

### WebSocket Event Mapping

| Event            | Sound               | Conditions                                          |
| ---------------- | ------------------- | --------------------------------------------------- |
| `message:new`    | `message:received`  | Not own message, channel inactive OR window blurred |
| `message:new`    | `mention:received`  | Contains @username or @everyone                     |
| `dm:message:new` | `dm:received`       | Not own message, DM not active                      |
| `voice:join`     | `voice:join`        | User in same voice channel                          |
| `voice:leave`    | `voice:leave`       | User in same voice channel                          |
| `reaction:added` | `reaction:received` | Reaction on own message                             |
| `thread:reply`   | `thread:reply`      | Reply in thread user created/participated           |

### Browser Autoplay Policy

Audio context must be unlocked on first user interaction (click/keypress). The AudioService handles this automatically.

### Rate Limiting

Max 1 sound per 500ms per category to prevent spam on rapid events.

## Files Created

- `packages/types/src/audio/index.ts` - Sound types and default preferences
- `apps/web/src/services/audio.ts` - AudioService for playback management
- `apps/web/src/stores/audio.ts` - Zustand store for audio state
- `apps/web/src/stores/audio.test.ts` - Comprehensive test suite (18 tests)
- `apps/web/src/hooks/useAudioNotifications.ts` - WebSocket event handlers
- `apps/web/src/components/UserSettings/index.ts` - Component exports
- `apps/web/src/components/UserSettings/UserSettings.tsx` - Settings modal with tabs
- `apps/web/src/components/UserSettings/UserSettings.module.css` - Modal styles
- `apps/web/src/components/UserSettings/AudioTab.tsx` - Audio preferences UI
- `apps/web/src/components/UserSettings/AudioTab.module.css` - Audio tab styles
- `apps/web/public/sounds/*.mp3` - 11 placeholder sound files with README

## Files Modified

- `packages/types/src/index.ts` - Export audio types
- `apps/web/src/App.tsx` - Initialize audio, setup handlers, add UserSettings modal
- `apps/web/src/components/ServerList/ServerList.tsx` - Add settings button
- `apps/web/src/components/ServerList/ServerList.module.css` - Settings button styles
- `apps/web/vitest.config.ts` - Add jsdom environment for DOM testing
- `apps/web/package.json` - Add jsdom dev dependency

## Implementation Notes (Post-Development)

- Volume sliders were integrated directly into AudioTab.tsx rather than creating a separate VolumeSlider component (simpler, no reusability needed yet)
- All tests pass with proper mock setup for localStorage, presence store, and audio service
- Placeholder MP3 files were replaced by F027 with procedurally generated WAV files (`/public/sounds/*.wav`)
