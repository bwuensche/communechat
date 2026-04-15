# Feature: Roles & Permissions

**ID**: F005 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

## What

Servers have customizable roles with granular permissions. Members can be assigned multiple roles, and their effective permissions are computed from all assigned roles. Permissions control what actions users can perform within a server.

## Why

- Enables server owners to delegate moderation tasks
- Allows fine-grained control over who can manage channels, messages, and members
- Foundation for voice channel permissions (F006) and plugin permissions (F021)

## Acceptance Criteria

- [x] Servers have a default "@everyone" role applied to all members
- [x] Admins can create custom roles with names and colors
- [x] Roles have configurable permissions (22 permission flags)
- [x] Roles have positions that determine hierarchy
- [x] Members can have multiple roles assigned
- [x] Permissions are computed as bitwise OR of all assigned roles
- [x] Higher-positioned roles can manage lower-positioned roles
- [x] Channel-level permission overrides (allow/deny per role)
- [x] Permission editor UI is driven by canonical backend catalog metadata

## Technical Approach

### Components Affected

| Component               | Change   | Details                                |
| ----------------------- | -------- | -------------------------------------- |
| packages/db/schema.ts   | Modify   | Already has roles, member_roles tables |
| packages/types/entities | Existing | Permissions constant already defined   |
| apps/gateway/services   | New      | role-service.ts for CRUD operations    |
| apps/gateway/routes     | New      | role-routes.ts for API endpoints       |
| apps/gateway/middleware | Modify   | Add permission checking utilities      |
| apps/web/components     | New      | RoleEditor, RolePicker, PermissionGrid |
| apps/web/stores         | New      | roles.ts for role state management     |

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
  ADD_REACTIONS:    1n << 17n,
  VIEW_AUDIT_LOG:   1n << 18n,
  USE_SOUNDBOARD:   1n << 19n,
  MANAGE_SOUNDBOARD:1n << 20n,
  USE_VISUAL_EFFECTS:1n << 21n,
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

| Scenario         | Given                              | When                 | Then                    |
| ---------------- | ---------------------------------- | -------------------- | ----------------------- |
| Default role     | New member joins                   | Check permissions    | Has DEFAULT_PERMISSIONS |
| Multiple roles   | User has 2 roles                   | Compute permissions  | Bitwise OR of both      |
| Admin bypass     | User is ADMINISTRATOR              | Check any permission | Returns true            |
| Role hierarchy   | Role A position 1, B position 2    | A tries to edit B    | Denied                  |
| Channel override | Role denied SEND_MESSAGES on #mods | User sends message   | 403 Forbidden           |

## Dependencies

- **Requires**: F002 (Server Management) - uses servers, members tables
- **Blocks**: F006 (Voice Rooms), F017 (Audit Logs), F021 (Plugin Permissions)

## Design Decisions

- [x] @everyone role is NOT deletable (enforced in role-service.ts)
- [x] Max 50 roles per server (enforced in role-service.ts)
- [x] Role colors are hex only (#RRGGBB format)

## Implementation Notes

### Shared Permissions Package (2026-01-13)

Pure permission utility functions have been consolidated into `@commune/permissions` package:

- `computePermissions()`, `hasPermission()`, `hasAnyPermission()`, `hasAllPermissions()`
- `getHighestRolePosition()`, `canManageRole()`
- Shared types: `PermissionError`, `PermissionResult<T>`, `UserPermissions`

Both Gateway and Chat Service import from this shared package to avoid code duplication.

### Channel Override UI (2026-01-13)

Frontend UI for channel-level permission overrides:

- **ChannelPermissions** component: Role list with override indicators
- **ChannelPermissionGrid** component: Tri-state UI (Inherit/Allow/Deny)
- Accessible via "Permissions" tab in EditChannelModal

API endpoints:

```
GET    /channels/:channelId/overrides           → ChannelOverride[]
PUT    /channels/:channelId/overrides/:roleId   → ChannelOverride
DELETE /channels/:channelId/overrides/:roleId   → { success: boolean }
```

### Permission Grid UI Update (2026-02-07)

The `PermissionGrid` component now exposes all 22 permission flags in the role editor UI, grouped as:

- **General**: VIEW_CHANNELS, MANAGE_CHANNELS, MANAGE_ROLES, MANAGE_SERVER
- **Text Channels**: SEND_MESSAGES, MANAGE_MESSAGES, EMBED_LINKS, ATTACH_FILES, MENTION_EVERYONE, ADD_REACTIONS
- **Voice Channels**: CONNECT, SPEAK, MUTE_MEMBERS, DEAFEN_MEMBERS, MOVE_MEMBERS, USE_SOUNDBOARD, MANAGE_SOUNDBOARD
- **Administration**: ADMINISTRATOR, BAN_MEMBERS, KICK_MEMBERS, VIEW_AUDIT_LOG
- **Fun**: USE_VISUAL_EFFECTS

### Canonical Permission Catalog (F047, 2026-02-19)

Permission metadata is now centralized in `@commune/permissions` (`packages/permissions/src/catalog.ts`) and includes:

- permission key + bit index
- scope applicability (`global`, `server`, `channel`)
- configurable scopes for UI controls
- display metadata (group, order, label, description)

Gateway exposes this catalog via:

```
GET /api/v1/permissions/catalog
```

Web role and channel permission editors now render dynamically from this endpoint:

- `PermissionGrid` renders server-configurable permissions.
- `ChannelPermissionGrid` renders channel-configurable permissions.

Result: when new permission bits are added to the catalog and exposed by the API, they become configurable in UI without hardcoded group/metadata updates in frontend components.

### Channel-Level Permission Enforcement (2026-02-18)

All chat service operations now use `checkChannelPermission(userId, channelId, permission, errorMsg)` instead of server-level checks. This means channel permission overrides (allow/deny per role per channel) are fully enforced:

| Service              | Permissions Enforced at Channel Level                                         |
| -------------------- | ----------------------------------------------------------------------------- |
| message-service      | SEND_MESSAGES, ATTACH_FILES, MENTION_EVERYONE, VIEW_CHANNELS, MANAGE_MESSAGES |
| thread-service       | SEND_MESSAGES, VIEW_CHANNELS, MANAGE_MESSAGES                                 |
| reaction-service     | ADD_REACTIONS, MANAGE_MESSAGES                                                |
| read-state-service   | VIEW_CHANNELS (per-channel ops); server-level for `getUnreadCountsForServer`  |
| pin-service          | MANAGE_MESSAGES, VIEW_CHANNELS                                                |
| agent-status-service | `checkMembership` (server-level, was previously missing)                      |

**MENTION_EVERYONE behavior**: If a user lacks the MENTION_EVERYONE permission in a channel, the flag is silently stripped rather than returning an error (matches Discord behavior).

Gateway routes for agent profiles (`GET /servers/:id/agents`, `GET /servers/:id/settings/agents`) now require server membership (403 if not member).

### Scoped Bitmap Redesign (F047, 2026-02-18)

The original F005 implementation computed permissions from role joins at read time. F047 adds a faster projection model:

- `user_global_permissions` for global permissions (for platform-level actions)
- `member_server_permissions` for resolved server-level bitmaps
- `member_channel_permissions` for resolved channel-level bitmaps (sparse rows for channels with overrides)

Rollout strategy:

1. Keep `roles`, `member_roles`, and `channel_permission_overrides` as write-source-of-truth in v1.
2. Backfill and maintain projection tables.
3. Switch permission checks to projection-based reads.
4. Add route security contracts + linter so non-public endpoints must declare and enforce authz requirements.

Planning + phased implementation details: `docs/plans/F047-permission-bitmap-v2.md`.

Projection read behavior is now authoritative (Phase 6, 2026-02-19):

- server checks require a `member_server_permissions` row for members
- channel checks use `member_channel_permissions` when present
- if a channel has overrides but the channel projection row is missing, checks fail closed

Source-of-truth decision (Phase 6, 2026-02-19):

- projection tables remain derived caches
- write-source remains role/member-role/channel-override tables

### Route Security Contracts (F047, 2026-02-18)

Gateway routes now have an explicit security manifest and a validator script:

- Manifest: `apps/gateway/src/routes/route-security.ts`
- Validator: `scripts/validate-route-security.ts`
- CI/lint hook: `pnpm validate:route-security` (wired into root `pnpm lint`)

The validator enforces:

- Every mounted gateway route has a policy contract.
- No stale policy entries exist for removed routes.
- Public routes require explicit rationale.
- Authenticated/service routes declare auth mechanism and authorization type.
- Mutating global/server/channel routes must declare permission-style or ownership authorization.

Current baseline requires explicit route contracts with either concrete permission bits, ownership-based authorization, or service-level authorization. The gateway manifest does not use placeholder permission markers.

### Projection Freshness Monitoring (F047, 2026-02-19)

Gateway now runs a background monitor (`apps/gateway/src/jobs/permission-projection-monitor.ts`) to detect projection drift:

- missing `member_server_permissions` rows for existing members
- missing `member_channel_permissions` rows for channels that have overrides
- stale projection rows based on `computed_at` age

Alert behavior:

- missing rows -> `console.error`
- stale rows -> `console.warn`

Configuration:

- `PERMISSION_PROJECTION_MONITOR_ENABLED` (`false` to disable)
- `PERMISSION_PROJECTION_MONITOR_INTERVAL_MS` (default: `600000`)
- `PERMISSION_PROJECTION_STALE_MINUTES` (default: `30`)
- `PERMISSION_PROJECTION_MONITOR_LOG_HEALTHY` (`true` to log healthy checks)

### Test Coverage (2026-01-13)

- `packages/permissions/src/utils.test.ts` - 17 tests for pure permission functions
- `apps/gateway/src/services/member-service.test.ts` - Member service test coverage

## ADR References

- [ADR-012: Permission Bitmap Redesign](../adr/012-permission-bitmap-projection-architecture.md) — projection-based permission caching architecture
