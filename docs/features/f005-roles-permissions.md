# Feature: Roles & Permissions

**ID**: F005 | **Status**: 📋 Ready | **Priority**: P0 | **Size**: M

## What

Servers have customizable roles with granular permissions. Members can be assigned multiple roles, and their effective permissions are computed from all assigned roles. Permissions control what actions users can perform within a server.

## Why

- Enables server owners to delegate moderation tasks
- Allows fine-grained control over who can manage channels, messages, and members
- Foundation for voice channel permissions (F006) and plugin permissions (F021)

## Acceptance Criteria

- [ ] Servers have a default "@everyone" role applied to all members
- [ ] Admins can create custom roles with names and colors
- [ ] Roles have configurable permissions (17 permission flags)
- [ ] Roles have positions that determine hierarchy
- [ ] Members can have multiple roles assigned
- [ ] Permissions are computed as bitwise OR of all assigned roles
- [ ] Higher-positioned roles can manage lower-positioned roles
- [ ] Channel-level permission overrides (allow/deny per role)

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| packages/db/schema.ts | Modify | Already has roles, member_roles tables |
| packages/types/entities | Existing | Permissions constant already defined |
| apps/gateway/services | New | role-service.ts for CRUD operations |
| apps/gateway/routes | New | role-routes.ts for API endpoints |
| apps/gateway/middleware | Modify | Add permission checking utilities |
| apps/web/components | New | RoleEditor, RolePicker, PermissionGrid |
| apps/web/stores | New | roles.ts for role state management |

### Interface Contract

```typescript
// REST API
GET    /servers/:id/roles           → Role[]
POST   /servers/:id/roles           → Role
PATCH  /roles/:id                   → Role
DELETE /roles/:id                   → { success: boolean }
PATCH  /members/:serverId/:userId/roles → Member

// Permission flags (from packages/types)
const Permissions = {
  VIEW_CHANNELS:    1n << 0n,
  MANAGE_CHANNELS:  1n << 1n,
  MANAGE_ROLES:     1n << 2n,
  MANAGE_SERVER:    1n << 3n,
  SEND_MESSAGES:    1n << 4n,
  MANAGE_MESSAGES:  1n << 5n,
  EMBED_LINKS:      1n << 6n,
  ATTACH_FILES:     1n << 7n,
  MENTION_EVERYONE: 1n << 8n,
  CONNECT:          1n << 9n,
  SPEAK:            1n << 10n,
  MUTE_MEMBERS:     1n << 11n,
  DEAFEN_MEMBERS:   1n << 12n,
  MOVE_MEMBERS:     1n << 13n,
  ADMINISTRATOR:    1n << 14n,
  BAN_MEMBERS:      1n << 15n,
  KICK_MEMBERS:     1n << 16n,
} as const;

// Permission computation
function computePermissions(roles: Role[]): bigint {
  return roles.reduce((acc, role) => acc | role.permissions, 0n);
}

function hasPermission(userPerms: bigint, required: bigint): boolean {
  // ADMINISTRATOR bypasses all checks
  if (userPerms & Permissions.ADMINISTRATOR) return true;
  return (userPerms & required) === required;
}
```

### Data Changes

Existing schema is sufficient:
- `roles` table with permissions as BIGINT
- `member_roles` join table for assignments
- Add: `channel_permission_overrides` table for channel-level overrides

```sql
CREATE TABLE channel_permission_overrides (
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  role_id    UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  allow      BIGINT DEFAULT 0,
  deny       BIGINT DEFAULT 0,
  PRIMARY KEY (channel_id, role_id)
);
```

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Default role | New member joins | Check permissions | Has DEFAULT_PERMISSIONS |
| Multiple roles | User has 2 roles | Compute permissions | Bitwise OR of both |
| Admin bypass | User is ADMINISTRATOR | Check any permission | Returns true |
| Role hierarchy | Role A position 1, B position 2 | A tries to edit B | Denied |
| Channel override | Role denied SEND_MESSAGES on #mods | User sends message | 403 Forbidden |

## Dependencies

- **Requires**: F002 (Server Management) - uses servers, members tables
- **Blocks**: F006 (Voice Rooms), F017 (Audit Logs), F021 (Plugin Permissions)

## Open Questions

- [ ] Should @everyone role be deletable? (Recommendation: No)
- [ ] Max number of roles per server? (Suggestion: 50)
- [ ] Should role colors support gradients? (Suggestion: No, hex only)
