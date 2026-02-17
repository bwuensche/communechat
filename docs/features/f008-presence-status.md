# Feature: Presence & Status

**ID**: F008 | **Status**: ✅ Done | **Priority**: P0 | **Size**: S

## What

Users have real-time presence status (online/idle/dnd/offline) that updates automatically based on activity and can be manually overridden. Users can also set custom status text.

## Why

- Let others know if someone is available to chat
- Reduces interruption with "Do Not Disturb" mode
- Custom status enables personalization and context sharing

## Acceptance Criteria

- [x] Users appear as online when connected to WebSocket
- [x] Users transition to idle after 30 minutes of inactivity
- [x] Users can manually set status: online, idle, dnd, offline (invisible)
- [x] Users can set custom status text (max 128 chars)
- [x] Status updates propagate to all servers user belongs to
- [x] Activity display shows what user is doing (e.g., "In #general voice")
- [x] Presence indicator shown on user avatars and member lists
- [x] Presence visibility is filtered by user privacy preference (everyone/friends/nobody)

## Technical Approach

### Components Affected

| Component                                       | Change   | Details                                           |
| ----------------------------------------------- | -------- | ------------------------------------------------- |
| `apps/gateway/src/services/presence-service.ts` | New      | Presence service with Redis storage               |
| `apps/gateway/src/routes/presence-routes.ts`    | New      | REST API endpoints for presence                   |
| `apps/gateway/src/ws/voice-handlers.ts`         | Modified | Voice activity updates presence (In #channel)     |
| `apps/web/src/stores/presence.ts`               | New      | Zustand store for presence state                  |
| `apps/web/src/stores/roles.ts`                  | Modified | Members panel toggle state                        |
| `apps/web/src/components/StatusPicker/`         | New      | UI for setting user status                        |
| `apps/web/src/components/PresenceIndicator/`    | New      | Presence dot indicator component                  |
| `apps/web/src/components/MembersPanel/`         | New      | Toggleable panel showing server members by status |
| `apps/web/src/components/ChannelHeader/`        | Modified | Members button with online count badge            |
| `packages/types/src/entities.ts`                | Modified | PresenceStatus, PresenceData types                |
| `packages/types/src/events.ts`                  | Modified | presence:update WebSocket events                  |

### Interface Contract

```typescript
// REST API
GET    /users/@me/presence           → PresenceData
PATCH  /users/@me/presence           → PresenceData

// WebSocket Events
// Client → Server
interface PresenceUpdatePayload {
  status: PresenceStatus;
  customStatus?: string;
}

// Server → Client
interface PresenceEvent {
  userId: string;
  status: PresenceStatus;
  customStatus?: string;
}

// Types
type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';

interface PresenceData {
  status: PresenceStatus;
  customStatus?: string;
  lastSeen: Date;
  activity?: {
    type: 'voice' | 'typing' | 'custom';
    details: string;  // "In #general", "Typing in #chat"
  };
}
```

### Data Changes

Presence stored in Redis (ephemeral, not PostgreSQL):

```
Key: presence:{userId}
Type: HASH
Fields:
  - status: 'online' | 'idle' | 'dnd' | 'offline'
  - customStatus: string
  - lastSeen: timestamp
  - connectedAt: timestamp
TTL: 60 minutes (refreshed on activity)
```

Idle detection via activity tracking:

```
Key: activity:{userId}
Type: STRING
Value: timestamp of last activity
TTL: 30 minutes
```

## Test Cases

| Scenario       | Given                    | When                   | Then                          |
| -------------- | ------------------------ | ---------------------- | ----------------------------- |
| Go online      | User connects WebSocket  | Connection established | status: online                |
| Go idle        | User inactive 30 minutes | Idle timer triggers    | status: idle                  |
| Set DND        | User sets DND manually   | API call               | status: dnd, no notifications |
| Custom status  | User sets "In a meeting" | API call               | customStatus shows on profile |
| Go offline     | User disconnects         | WebSocket closes       | status: offline after TTL     |
| Activity reset | Idle user sends message  | Activity detected      | status: online                |

## Dependencies

- **Requires**: F001 (Authentication) - user must be logged in
- **Blocks**: None directly, but enhances F006 (Voice) activity display

## Related Documentation

- [Event Types Concept](../concepts/event-types.md) - WebSocket presence events
- [Zustand Stores Concept](../concepts/zustand-stores.md) - Frontend presence state management

## Resolved Questions

- [x] Idle timeout duration? → **30 minutes** (implemented in presence-service.ts)
- [x] Should "invisible" be a status option? → **Yes**, users can set status to "offline" to appear invisible
- [x] Persist custom status across sessions? → **Yes**, stored in users table and loaded on reconnect
