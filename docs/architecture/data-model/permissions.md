# Permission Bits

Permission values stored as `BIGINT` in `roles.permissions`.

## Bit Definitions

```typescript
// Stored as BIGINT in roles.permissions

const Permissions = {
  // General
  VIEW_CHANNELS: 1n << 0n,
  MANAGE_CHANNELS: 1n << 1n,
  MANAGE_ROLES: 1n << 2n,
  MANAGE_SERVER: 1n << 3n,

  // Text
  SEND_MESSAGES: 1n << 4n,
  MANAGE_MESSAGES: 1n << 5n, // Delete others' messages
  EMBED_LINKS: 1n << 6n,
  ATTACH_FILES: 1n << 7n,
  MENTION_EVERYONE: 1n << 8n,

  // Voice
  CONNECT: 1n << 9n,
  SPEAK: 1n << 10n,
  MUTE_MEMBERS: 1n << 11n,
  DEAFEN_MEMBERS: 1n << 12n,
  MOVE_MEMBERS: 1n << 13n,

  // Admin
  ADMINISTRATOR: 1n << 14n, // Bypasses all checks
  BAN_MEMBERS: 1n << 15n,
  KICK_MEMBERS: 1n << 16n,

  // Reactions (F012)
  ADD_REACTIONS: 1n << 17n,

  // Audit (F017)
  VIEW_AUDIT_LOG: 1n << 18n,
} as const;
```

## Default Permissions

The `@everyone` role is created with these permissions by default:

```typescript
const DEFAULT_PERMISSIONS =
  Permissions.VIEW_CHANNELS |
  Permissions.SEND_MESSAGES |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.EMBED_LINKS |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS;
```
