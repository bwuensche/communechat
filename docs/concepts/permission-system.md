# Concept: Permission System with Bitwise Operations

## Overview

Discord-style permission system using BigInt bitflags with role hierarchy and channel-level overrides. Permissions are computed using bitwise operations for efficient storage and checking.

## When to Use

- Checking if a user can perform an action
- Computing effective permissions for a channel
- Creating or modifying role permissions
- Implementing permission-gated UI features

## How It Works

### Permission Flags (BigInt Bit Shifts)

Permissions are defined as BigInt values using bit shifts:

```typescript
// packages/types/src/entities/index.ts:195-218
export const Permissions = {
  VIEW_CHANNELS: 1n << 0n, // 1
  MANAGE_CHANNELS: 1n << 1n, // 2
  MANAGE_ROLES: 1n << 2n, // 4
  MANAGE_SERVER: 1n << 3n, // 8
  SEND_MESSAGES: 1n << 4n, // 16
  MANAGE_MESSAGES: 1n << 5n, // 32
  EMBED_LINKS: 1n << 6n, // 64
  ATTACH_FILES: 1n << 7n, // 128
  MENTION_EVERYONE: 1n << 8n, // 256
  CONNECT: 1n << 9n, // 512
  SPEAK: 1n << 10n, // 1024
  MUTE_MEMBERS: 1n << 11n, // 2048
  DEAFEN_MEMBERS: 1n << 12n, // 4096
  MOVE_MEMBERS: 1n << 13n, // 8192
  ADMINISTRATOR: 1n << 14n, // 16384
  BAN_MEMBERS: 1n << 15n, // 32768
  KICK_MEMBERS: 1n << 16n, // 65536
  ADD_REACTIONS: 1n << 17n, // 131072
  VIEW_AUDIT_LOG: 1n << 18n, // 262144
  USE_SOUNDBOARD: 1n << 19n, // 524288
  MANAGE_SOUNDBOARD: 1n << 20n, // 1048576
  USE_VISUAL_EFFECTS: 1n << 21n, // 2097152
} as const;
```

**Why BigInt?** JavaScript's `Number.MAX_SAFE_INTEGER` is 2^53, limiting us to 53 permission bits. BigInt allows unlimited expansion.

### Role Permission Computation (Bitwise OR)

A user's base permissions come from combining all their roles:

```typescript
// packages/permissions/src/utils.ts:6-9
export function computePermissions(rolePermissions: bigint[]): bigint {
  return rolePermissions.reduce((acc, perms) => acc | perms, 0n);
}
```

Example:

```
Role A permissions: 0b0001 (VIEW_CHANNELS)
Role B permissions: 0b0100 (MANAGE_ROLES)
Combined:          0b0101 (VIEW_CHANNELS | MANAGE_ROLES)
```

### Permission Check Flow

The `hasPermission()` function in `packages/permissions/src/utils.ts` uses the following lookup order:

```
User has ADMINISTRATOR flag?
    YES → Grant all (skip further checks)
    NO  ↓
Server-member projection present?
    YES → effective_permissions (server bitmap)
    NO  → fail-closed (deny)
Channel override projection present?
    YES → apply allow/deny overrides to server bitmap
    NO  → use server bitmap as-is
```

This ordering ensures that:

1. Administrators always have full permissions (short-circuit check)
2. Non-members are always denied (fail-closed)
3. Channel-specific allow/deny rules override server-level permissions only when present

### Permission Checking

```typescript
// packages/permissions/src/utils.ts:14-18
export function hasPermission(userPerms: bigint, required: bigint): boolean {
  // ADMINISTRATOR bypasses all checks
  if ((userPerms & Permissions.ADMINISTRATOR) !== 0n) return true;
  return (userPerms & required) === required;
}
```

### ADMINISTRATOR Bypass

The `ADMINISTRATOR` permission grants all permissions implicitly:

```typescript
// Every permission check first tests for ADMINISTRATOR
if ((userPerms & Permissions.ADMINISTRATOR) !== 0n) return true;
```

This is critical for server owners and trusted moderators who shouldn't be blocked by missing permissions.

### Channel Override Formula

Channel-specific permissions modify base permissions using allow/deny overrides:

```
effectivePermissions = (basePermissions & ~deny) | allow
```

Where:

- `basePermissions`: User's combined role permissions
- `deny`: Bits to remove (clear)
- `allow`: Bits to add (set)

```typescript
// apps/gateway/src/lib/permissions.ts:346-349
const effectivePermissions = (basePermissions & ~combinedDeny) | combinedAllow;
```

Example:

```
Base permissions: 0b1111 (all basic perms)
Deny mask:       0b0010 (deny MANAGE_CHANNELS)
Allow mask:      0b1000 (allow MANAGE_SERVER)

Step 1: base & ~deny = 0b1111 & 0b1101 = 0b1101 (removed MANAGE_CHANNELS)
Step 2: result | allow = 0b1101 | 0b1000 = 0b1101 (MANAGE_SERVER already set)
Final:  0b1101
```

### Channel Permission Computation

Full channel permission resolution:

```typescript
// apps/gateway/src/lib/permissions.ts:288-352
export async function getChannelPermissions(
  userId: string,
  channelId: string,
): Promise<PermissionResult<bigint>> {
  // 1. Get base server permissions
  const permResult = await getUserServerPermissions(userId, channel.serverId);
  const { permissions: basePermissions, roleIds } = permResult.value;

  // 2. ADMINISTRATOR bypasses all overrides
  if ((basePermissions & Permissions.ADMINISTRATOR) !== 0n) {
    return { ok: true, value: basePermissions };
  }

  // 3. Get channel overrides for user's roles
  const overrides = await db.select(...)
    .from(channelPermissionOverrides)
    .where(channelId AND roleId IN userRoleIds)
    .orderBy(desc(roles.position)); // Higher position = higher priority

  // 4. Combine all overrides (cumulative)
  let combinedAllow = 0n;
  let combinedDeny = 0n;
  for (const override of overrides) {
    combinedAllow |= override.allow;
    combinedDeny |= override.deny;
  }

  // 5. Apply formula
  const effectivePermissions = (basePermissions & ~combinedDeny) | combinedAllow;
  return { ok: true, value: effectivePermissions };
}
```

### Role Hierarchy (Position-Based Precedence)

Roles have positions determining their authority:

```typescript
// packages/permissions/src/utils.ts:43-48
export function getHighestRolePosition(
  rolesData: Array<{ position: number }>,
): number {
  if (rolesData.length === 0) return 0;
  return Math.max(...rolesData.map((r) => r.position));
}
```

Users can only manage roles with positions **lower** than their highest role:

```typescript
// packages/permissions/src/utils.ts:54-58
export function canManageRole(
  actorHighestPosition: number,
  targetRolePosition: number,
): boolean {
  return actorHighestPosition > targetRolePosition;
}
```

### Global Admin System (F020)

Global admins automatically have ADMINISTRATOR in all servers:

```typescript
// apps/gateway/src/lib/permissions.ts:81-96
export async function getUserServerPermissions(userId, serverId) {
  // Check global admin first
  if (await isGlobalAdmin(userId)) {
    return {
      ok: true,
      value: {
        isMember: true,
        permissions: Permissions.ADMINISTRATOR,
        roleIds: [],
        highestPosition: 999999, // Higher than any role
      },
    };
  }
  // ... normal permission computation
}
```

## Example Usage

### Checking a Permission

```typescript
import { hasPermission, Permissions } from "@commune/permissions";

// Check if user can send messages
if (hasPermission(userPermissions, Permissions.SEND_MESSAGES)) {
  // Allow action
}

// Check multiple permissions
if (
  hasPermission(
    userPermissions,
    Permissions.MANAGE_ROLES | Permissions.MANAGE_CHANNELS,
  )
) {
  // User has both permissions
}
```

### Gateway Permission Checks

See `apps/gateway/src/lib/permissions.ts`:

- `getUserServerPermissions()` - Lines 81-160
- `getChannelPermissions()` - Lines 288-352
- `checkChannelPermission()` - Lines 357-374

### Channel Override Schema

```typescript
// packages/db/src/schema.ts:226-251
export const channelPermissionOverrides = pgTable(
  "channel_permission_overrides",
  {
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id),
    allow: bigint("allow", { mode: "bigint" }).notNull().default(0n),
    deny: bigint("deny", { mode: "bigint" }).notNull().default(0n),
  },
);
```

## Related

- [f005-roles-permissions.md](../features/f005-roles-permissions.md) - Feature specification
- [f020-global-admin.md](../features/f020-global-admin.md) - Global admin system
- [Permissions Data Model](../architecture/data-model/permissions.md) - Database schema for roles and overrides
