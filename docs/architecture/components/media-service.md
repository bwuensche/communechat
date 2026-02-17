# Media Service (services/media) {#media}

### Internal API

```typescript
// Called by Gateway

POST   /rooms/:channelId/join
  body: { userId: string; serverId: string }
  → { token: string; url: string }

POST   /rooms/:channelId/leave
  body: { userId: string }
  → { success: boolean }

GET    /rooms/:channelId/participants
  → { participants: Participant[] }

POST   /rooms/:channelId/screen-share/start
  body: { userId: string }
  → { success: boolean }

POST   /rooms/:channelId/screen-share/stop
  body: { userId: string }
  → { success: boolean }
```

### Events Published (Redis)

```typescript
// Channel: server:{serverId}:voice
type VoiceEvent =
  | { type: "voice:join"; userId: string; channelId: string }
  | { type: "voice:leave"; userId: string; channelId: string }
  | { type: "voice:mute"; userId: string; muted: boolean }
  | { type: "voice:screen"; userId: string; sharing: boolean };
```
