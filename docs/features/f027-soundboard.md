# Feature: Soundboard

**ID**: F027 | **Status**: ✅ Complete | **Priority**: P1 | **Size**: M

## What

Discord-style server soundboard where admins upload short audio clips that members can play. Also includes procedurally generated notification sounds to replace the F018 placeholder files.

## Why

- Adds personality and fun to server communities
- Common feature in communication platforms (Discord, TeamSpeak)
- Enables custom server-specific sounds (memes, reactions, alerts)
- Allows admins to control which sounds are available
- Provides real notification sounds to replace placeholders

## Acceptance Criteria

- [x] Admins can upload audio files to server soundboard (max 5MB, 30s duration)
- [x] Supported formats: MP3, WAV, OGG, AAC, M4A
- [x] Members with USE_SOUNDBOARD permission can play sounds
- [x] Members with MANAGE_SOUNDBOARD permission can upload/delete sounds
- [x] Users can favorite sounds for quick access
- [x] Sound playback respects volume settings and rate limiting
- [x] Search/filter sounds by name
- [x] 11 procedurally generated notification sounds (F018 replacement)

## Technical Approach

### Components Affected

| Component             | Change | Details                                           |
| --------------------- | ------ | ------------------------------------------------- |
| packages/types        | New    | ServerSound, UserSoundFavorite types              |
| packages/types        | Modify | Add USE_SOUNDBOARD, MANAGE_SOUNDBOARD permissions |
| packages/db           | Modify | Add server_sounds, user_sound_favorites tables    |
| apps/gateway/lib      | New    | audio.ts - audio validation utilities             |
| apps/gateway/services | New    | soundboard-service.ts                             |
| apps/gateway/routes   | New    | soundboard-routes.ts                              |
| apps/web/stores       | New    | soundboard.ts - Zustand store                     |
| apps/web/services     | Modify | audio.ts - add playSoundboardSound method         |
| apps/web/components   | New    | SoundboardPanel - main UI component               |
| scripts               | New    | generate-notification-sounds.ts                   |

### Interface Contract

```typescript
// Server Sound
interface ServerSound {
  id: string;
  serverId: string;
  name: string;
  filename: string;
  s3Key: string;
  duration: number; // milliseconds
  size: number; // bytes
  contentType: string;
  uploaderId: string;
  volume: number; // 0-100
  playCount: number;
  createdAt: Date;
  updatedAt: Date;
}

interface ServerSoundWithUrl extends ServerSound {
  url: string; // Presigned S3 URL
  uploaderName?: string;
}

// Favorites
interface UserSoundFavorite {
  soundId: string;
  userId: string;
  serverId: string;
  createdAt: Date;
}

// Validation limits
const SOUNDBOARD_MAX_SIZE = 5 * 1024 * 1024; // 5MB
const SOUNDBOARD_MAX_DURATION = 30 * 1000; // 30 seconds
const SOUNDBOARD_ALLOWED_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/aac",
  "audio/mp4",
];
```

### Permissions

```typescript
const Permissions = {
  // ... existing permissions ...
  USE_SOUNDBOARD: 1n << 19n, // Can play sounds
  MANAGE_SOUNDBOARD: 1n << 20n, // Can upload/delete sounds
};

// USE_SOUNDBOARD added to DEFAULT_PERMISSIONS
```

### API Endpoints

| Method | Endpoint                        | Permission                 | Description          |
| ------ | ------------------------------- | -------------------------- | -------------------- |
| POST   | `/servers/:id/sounds`           | MANAGE_SOUNDBOARD          | Upload sound         |
| GET    | `/servers/:id/sounds`           | USE_SOUNDBOARD             | List server sounds   |
| GET    | `/sounds/:id`                   | USE_SOUNDBOARD             | Get single sound     |
| PATCH  | `/sounds/:id`                   | MANAGE_SOUNDBOARD or owner | Update sound         |
| DELETE | `/sounds/:id`                   | MANAGE_SOUNDBOARD or owner | Delete sound         |
| POST   | `/sounds/:id/play`              | USE_SOUNDBOARD             | Record playback      |
| POST   | `/sounds/:id/favorite`          | USE_SOUNDBOARD             | Add favorite         |
| DELETE | `/sounds/:id/favorite`          | USE_SOUNDBOARD             | Remove favorite      |
| GET    | `/servers/:id/sounds/favorites` | USE_SOUNDBOARD             | Get user's favorites |

### Data Changes

New tables added to database:

- `server_sounds` - Sound metadata and S3 references
- `user_sound_favorites` - User favorite relationships

See [DATA_MODEL.md](../architecture/DATA_MODEL.md#soundboard-tables-f027) for schema.

## Test Cases

| Scenario                | Given                         | When                   | Then                             |
| ----------------------- | ----------------------------- | ---------------------- | -------------------------------- |
| Upload sound            | Admin with MANAGE_SOUNDBOARD  | Upload 10s MP3         | Sound created, URL returned      |
| Upload too long         | Admin                         | Upload 60s audio       | Error: duration exceeds limit    |
| Upload too large        | Admin                         | Upload 10MB file       | Error: file size exceeds limit   |
| Upload wrong type       | Admin                         | Upload video file      | Error: unsupported format        |
| Play sound              | Member with USE_SOUNDBOARD    | Click play             | Sound plays at configured volume |
| Play without permission | Member without USE_SOUNDBOARD | Try to play            | Error: missing permission        |
| Add favorite            | Member                        | Click favorite         | Sound added to favorites list    |
| Search sounds           | Member                        | Type in search         | List filtered by name            |
| Delete own sound        | Uploader                      | Delete their sound     | Sound removed                    |
| Delete others sound     | Non-admin                     | Delete another's sound | Error: forbidden                 |

## Dependencies

- **Requires**: F005 (Roles & Permissions), F018 (Audio Notifications)
- **Uses**: S3/MinIO storage, music-metadata library
- **Blocks**: None

## Implementation Notes

### Audio Validation

Uses `music-metadata` npm package to extract audio duration and validate format. Falls back to file extension check if metadata extraction fails.

### S3 Storage

Sounds stored in `soundboard/{serverId}/{soundId}_{filename}` path. Presigned URLs generated with 1-hour expiry for playback.

### Rate Limiting

Playback rate-limited to 500ms between sounds of the same category to prevent spam. Categories: messages, voice, interactions, system.

### Procedural Sound Generation

The `scripts/generate-notification-sounds.ts` generates 11 WAV files using sine wave synthesis:

| Sound           | Style               | Duration |
| --------------- | ------------------- | -------- |
| message-send    | Ascending chime     | 180ms    |
| message-receive | Soft ping           | 150ms    |
| mention         | Two-tone alert      | 280ms    |
| dm-receive      | Friendly double-tap | 250ms    |
| voice-join      | Welcoming ascent    | 310ms    |
| voice-leave     | Subtle descent      | 200ms    |
| voice-connected | Connection chord    | 250ms    |
| reaction-add    | Quick pop           | 60ms     |
| thread-reply    | Muted ping          | 120ms    |
| upload-complete | Success chime       | 310ms    |
| error           | Warning tone        | 300ms    |

## Files Created

- `packages/types/src/soundboard/index.ts` - Sound, favorite, and WebSocket event types
- `packages/db/migrations/0009_add_soundboard.sql` - Database migration
- `apps/gateway/src/lib/audio.ts` - Audio validation utilities
- `apps/gateway/src/services/soundboard-service.ts` - CRUD and S3 operations
- `apps/gateway/src/routes/soundboard-routes.ts` - REST API endpoints
- `apps/gateway/src/ws/soundboard-handlers.ts` - WebSocket event handlers for broadcasting
- `apps/web/src/stores/soundboard.ts` - Zustand state management
- `apps/web/src/components/SoundboardPanel/SoundboardPanel.tsx` - Main UI
- `apps/web/src/components/SoundboardPanel/SoundboardPanel.module.css` - Styles
- `apps/web/src/components/SoundboardPanel/index.ts` - Exports
- `scripts/generate-notification-sounds.ts` - Sound generator
- `apps/web/public/sounds/*.wav` - 11 generated notification sounds
- `apps/web/public/sounds/README.md` - Sound documentation
- `apps/web/src/stores/soundboard.test.ts` - Frontend store tests
- `apps/gateway/src/services/soundboard-service.test.ts` - Backend service tests

## Files Modified

- `packages/types/src/entities/index.ts` - Added soundboard permissions
- `packages/types/src/index.ts` - Export soundboard types
- `packages/types/src/audio/index.ts` - Changed SOUND_FILES to .wav
- `packages/db/src/schema.ts` - Added soundboard tables
- `apps/gateway/src/lib/permissions.ts` - Added permission check functions
- `apps/gateway/src/index.ts` - Registered soundboard routes
- `apps/gateway/src/ws/ws-validation.ts` - Added `sound:play` validation schema
- `apps/gateway/src/ws/websocket-handler.ts` - Registered soundboard handler
- `apps/web/src/services/audio.ts` - Added playSoundboardSound method
- `apps/web/src/App.tsx` - Integrated SoundboardPanel with permission checks and WebSocket handlers
- `apps/web/src/components/ChannelHeader/ChannelHeader.tsx` - Added soundboard toggle button
- `apps/web/src/components/ChannelHeader/ChannelHeader.module.css` - Soundboard button styles
- `apps/web/src/stores/roles.ts` - Added USE_SOUNDBOARD and MANAGE_SOUNDBOARD to frontend PERMISSIONS

## UI Integration

The SoundboardPanel is integrated into the server UI via the channel header:

- **Soundboard Button**: Music note icon in the channel header (next to pin button)
- **Toggle Behavior**: Click to open/close the soundboard panel
- **Active State**: Button shows teal glow and pulse animation when panel is open
- **Permission Gating**: Button only appears if user has `USE_SOUNDBOARD` permission
- **Panel Position**: Right-side panel (same pattern as ThreadPanel, PinnedMessagesPanel)

### Button Design

- Radial gradient background on hover
- Scale animation on icon hover
- Teal accent color from design system
- Subtle pulse animation when active

## WebSocket Broadcasting

When a user plays a sound from the soundboard, the sound is broadcast to all participants in the current channel (similar to visual effects). This uses WebSocket events:

### Events

| Event          | Direction       | Description                          |
| -------------- | --------------- | ------------------------------------ |
| `sound:play`   | Client → Server | Request to play a sound in a channel |
| `sound:played` | Server → Client | Broadcast when a sound is played     |

### sound:play Payload

```typescript
{
  type: "sound:play";
  channelId: string;
  soundId: string;
}
```

### sound:played Event

```typescript
{
  type: "sound:played";
  channelId: string;
  serverId: string;
  sound: {
    id: string;
    name: string;
    url: string;
    volume: number;
    duration: number;
  }
  playedBy: {
    userId: string;
    username: string;
  }
}
```

### Rate Limiting

Soundboard playback is rate-limited to 1 sound per second per user (via Redis).

## Future Enhancements

- Sound categories for organization
- Cross-server sound sharing
- Sound statistics and analytics
