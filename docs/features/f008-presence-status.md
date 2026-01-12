# Feature: Presence & Status

**ID**: F008 | **Status**: ✅ Done | **Priority**: P0 | **Size**: S

## What

Users have real-time presence status (online/idle/dnd/offline) that updates automatically based on activity and can be manually overridden. Users can also set custom status text.

## Why

- Let others know if someone is available to chat
- Reduces interruption with "Do Not Disturb" mode
- Custom status enables personalization and context sharing

## Acceptance Criteria

- [ ] Users appear as online when connected to WebSocket
- [ ] Users transition to idle after 5 minutes of inactivity
- [ ] Users can manually set status: online, idle, dnd, offline (invisible)
- [ ] Users can set custom status text (max 128 chars)
- [ ] Status updates propagate to all servers user belongs to
- [ ] Activity display shows what user is doing (e.g., "In #general voice")
- [ ] Presence indicator shown on user avatars and member lists

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| apps/gateway/services | New | presence-service.ts |
| apps/gateway/routes | Modify | Add presence endpoints |
| apps/web/stores | New | presence.ts |
| apps/web/components | New | StatusPicker, PresenceIndicator |
| packages/types/entities | Existing | PresenceStatus type |
| packages/types/events | Existing | presence:update events |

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
TTL: 5 minutes (refreshed on activity)
```

Idle detection via activity tracking:
```
Key: activity:{userId}
Type: STRING
Value: timestamp of last activity
TTL: 5 minutes
```

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Go online | User connects WebSocket | Connection established | status: online |
| Go idle | User inactive 5 minutes | Idle timer triggers | status: idle |
| Set DND | User sets DND manually | API call | status: dnd, no notifications |
| Custom status | User sets "In a meeting" | API call | customStatus shows on profile |
| Go offline | User disconnects | WebSocket closes | status: offline after TTL |
| Activity reset | Idle user sends message | Activity detected | status: online |

## Dependencies

- **Requires**: F001 (Authentication) - user must be logged in
- **Blocks**: None directly, but enhances F006 (Voice) activity display

## Related Documentation

- [Event Types Concept](../../concepts/event-types.md) - WebSocket presence events
- [Zustand Stores Concept](../../concepts/zustand-stores.md) - Frontend presence state management

## Open Questions

- [ ] Idle timeout duration? (Suggestion: 5 minutes)
- [ ] Should "invisible" be a status option? (Suggestion: Yes, appears offline to others)
- [ ] Persist custom status across sessions? (Suggestion: Yes, in users table)
