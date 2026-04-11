# F017: Audit Logs

> Track administrative actions for moderation and compliance review.

**Status**: ✅ Done
**Size**: M
**Dependencies**: F005 (Roles & Permissions)

---

## Overview

Server audit logs track all administrative actions performed within a server, including role changes, member moderation, channel modifications, and server settings updates. This provides transparency for server administrators and helps with moderation compliance.

## Features

### Action Types (27 total)

| Category    | Actions                                                                                                                     |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| Server      | `SERVER_UPDATE`, `SERVER_DELETE`                                                                                            |
| Roles       | `ROLE_CREATE`, `ROLE_UPDATE`, `ROLE_DELETE`, `ROLES_REORDER`                                                                |
| Members     | `MEMBER_JOIN`, `MEMBER_LEAVE`, `MEMBER_KICK`, `MEMBER_BAN`, `MEMBER_UNBAN`, `MEMBER_ROLES_UPDATE`, `MEMBER_NICKNAME_UPDATE` |
| Channels    | `CHANNEL_CREATE`, `CHANNEL_UPDATE`, `CHANNEL_DELETE`                                                                        |
| Categories  | `CATEGORY_CREATE`, `CATEGORY_UPDATE`, `CATEGORY_DELETE`                                                                     |
| Messages    | `MESSAGE_DELETE_MOD`, `MESSAGES_BULK_DELETE`, `MESSAGE_PIN`, `MESSAGE_UNPIN`                                                |
| Invites     | `INVITE_CREATE`, `INVITE_DELETE`                                                                                            |
| Permissions | `PERMISSION_OVERRIDE_CREATE`, `PERMISSION_OVERRIDE_UPDATE`, `PERMISSION_OVERRIDE_DELETE`                                    |

### Target Types

- `server` - Server-level changes
- `role` - Role entity
- `member` - Member (user in server context)
- `channel` - Channel entity
- `category` - Category entity
- `message` - Message entity
- `invite` - Invite entity
- `permission_override` - Channel permission override

### Permissions

- **VIEW_AUDIT_LOG** (bit 18): Required to view audit logs
- **ADMINISTRATOR**: Can always view audit logs (bypasses VIEW_AUDIT_LOG)

### Retention

- Default: 90 days
- Configurable via environment variable
- Daily cleanup job runs automatically

---

## Database Schema

```sql
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,  -- nullable: deleted users become NULL
  action_type VARCHAR(50) NOT NULL,
  target_type VARCHAR(30),
  target_id UUID,
  changes JSONB,           -- { before?: {...}, after?: {...} }
  reason TEXT,             -- Optional reason for action
  metadata JSONB,          -- Additional context
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Indexes for efficient queries
CREATE INDEX idx_audit_logs_server_created ON audit_logs(server_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id);
CREATE INDEX idx_audit_logs_action ON audit_logs(server_id, action_type);
```

---

## API Endpoints

### GET /api/v1/servers/:serverId/audit-logs

List audit logs for a server with filtering and pagination.

**Query Parameters**:

- `limit` (optional): 1-100, default 50
- `before` (optional): Cursor UUID for pagination
- `actionType` (optional): Filter by action type
- `actorId` (optional): Filter by actor UUID
- `targetType` (optional): Filter by target type
- `targetId` (optional): Filter by target UUID

**Response**:

```json
{
  "entries": [
    {
      "id": "uuid",
      "serverId": "uuid",
      "actorId": "uuid",
      "actionType": "ROLE_CREATE",
      "targetType": "role",
      "targetId": "uuid",
      "changes": {
        "after": {
          "name": "Moderator",
          "color": "#3498db",
          "permissions": "123456"
        }
      },
      "reason": null,
      "createdAt": "2026-01-15T10:00:00.000Z",
      "actor": {
        "id": "uuid",
        "username": "admin",
        "displayName": "Admin User",
        "avatarUrl": "https://..."
      },
      "target": {
        "id": "uuid",
        "name": "Moderator"
      }
    }
  ],
  "hasMore": true
}
```

### GET /api/v1/audit-logs/:id

Get a single audit log entry.

**Response**:

```json
{
  "entry": { ... }
}
```

---

## WebSocket Events

### audit:log_entry

Broadcast when a new audit log entry is created.

```typescript
{
  type: 'audit:log_entry',
  serverId: string,
  entry: AuditLogEntryWithActor
}
```

---

## Files

### Created

- `packages/db/migrations/0006_add_audit_logs.sql` - Database migration
- `apps/gateway/src/services/audit-service.ts` - Business logic
- `apps/gateway/src/routes/audit-routes.ts` - REST endpoints
- `apps/web/src/stores/audit.ts` - Frontend state
- `apps/web/src/components/AuditLogPanel/AuditLogPanel.tsx` - UI component
- `apps/web/src/components/AuditLogPanel/AuditLogPanel.module.css` - Styles

### Modified

- `packages/db/src/schema.ts` - Added auditLogs table
- `packages/types/src/entities/index.ts` - Added types and permission
- `packages/types/src/events/index.ts` - Added event type
- `apps/gateway/src/lib/pubsub.ts` - Added publishAuditEvent
- `apps/gateway/src/index.ts` - Route registration and cleanup job
- `apps/gateway/src/services/role-service.ts` - Audit logging
- `apps/gateway/src/services/member-service.ts` - Audit logging

---

## Integration Pattern

To add audit logging to a service:

```typescript
import { createAuditLog, captureRoleChanges } from "./audit-service";

// After successful action:
await createAuditLog(serverId, userId, "ROLE_CREATE", {
  targetType: "role",
  targetId: newRole.id,
  changes: captureRoleChanges(null, {
    name: newRole.name,
    color: newRole.color,
    permissions: newRole.permissions,
    position: newRole.position,
  }),
});
```

---

## Design Decisions

| Decision         | Choice              | Rationale                               |
| ---------------- | ------------------- | --------------------------------------- |
| Service location | Gateway             | Most auditable actions happen here      |
| Logging approach | Sync in transaction | Atomic with action; no lost entries     |
| Data storage     | JSONB changes       | Flexible before/after state capture     |
| Permission       | VIEW_AUDIT_LOG      | Granular access; ADMINISTRATOR bypasses |
| Retention        | 90 days             | Balance storage vs history needs        |
| Real-time        | WebSocket broadcast | Live moderation dashboard support       |

---

## Integration Coverage

Of the 27 defined action types, the following are currently integrated with `createAuditLog()`:

| Module                                      | Actions Integrated                          |
| ------------------------------------------- | ------------------------------------------- |
| Roles (`modules/roles/service.ts`)          | ROLE_CREATE, ROLE_UPDATE, ROLE_DELETE       |
| Members (`modules/roles/member-service.ts`) | MEMBER_ROLES_UPDATE, MEMBER_NICKNAME_UPDATE |

**Not yet integrated** (types defined, no `createAuditLog` calls): SERVER_UPDATE, SERVER_DELETE, ROLES_REORDER, MEMBER_JOIN, MEMBER_LEAVE, MEMBER_KICK, MEMBER_BAN, MEMBER_UNBAN, CHANNEL_CREATE/UPDATE/DELETE, CATEGORY_CREATE/UPDATE/DELETE, MESSAGE_DELETE_MOD, MESSAGES_BULK_DELETE, MESSAGE_PIN/UNPIN, INVITE_CREATE/DELETE, PERMISSION_OVERRIDE_CREATE/UPDATE/DELETE.

---

## Data Privacy (GDPR)

The related `global_activity_logs` table (F020) stores user **email addresses** in the `metadata` JSONB column for `USER_CREATED` events. This must be included in GDPR data deletion procedures. Server-scoped `audit_logs` do not store email — only actor/target UUIDs.
