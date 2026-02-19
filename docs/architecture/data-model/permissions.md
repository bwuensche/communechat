# Permissions Data Model

Commune uses `BIGINT` bitmaps for permissions and is migrating to scoped bitmap projections for faster checks.

## Bit Definitions

Permission bits are defined in `packages/types/src/entities/index.ts` and reused across gateway/chat/web:

- general: `VIEW_CHANNELS`, `MANAGE_CHANNELS`, `MANAGE_ROLES`, `MANAGE_SERVER`
- text: `SEND_MESSAGES`, `MANAGE_MESSAGES`, `EMBED_LINKS`, `ATTACH_FILES`, `MENTION_EVERYONE`, `ADD_REACTIONS`
- voice/media: `CONNECT`, `SPEAK`, `MUTE_MEMBERS`, `DEAFEN_MEMBERS`, `MOVE_MEMBERS`, `USE_SOUNDBOARD`, `MANAGE_SOUNDBOARD`, `USE_VISUAL_EFFECTS`
- admin/moderation: `ADMINISTRATOR`, `BAN_MEMBERS`, `KICK_MEMBERS`, `VIEW_AUDIT_LOG`

All checks are bitwise and treat `ADMINISTRATOR` as bypass.

Canonical metadata for each bit (scope applicability, UI configurability, display labels/order) lives in:

- `packages/permissions/src/catalog.ts`

Gateway exposes this metadata for dynamic clients:

- `GET /api/v1/permissions/catalog`

## Source-of-Truth Tables (Current)

These remain authoritative during migration:

```sql
-- Role definitions per server
roles(id, server_id, permissions, position, is_default, ...)

-- User-to-role assignments
member_roles(user_id, server_id, role_id)

-- Channel overrides by role
channel_permission_overrides(channel_id, role_id, allow, deny)
```

Legacy effective formulas:

- server: OR of `@everyone.permissions` + assigned role permissions
- channel: `(server_permissions & ~deny_mask) | allow_mask`

## Projection Tables (F047)

To avoid repeated role joins on hot read paths, the system introduces precomputed/synchronized projection tables.

### `user_global_permissions`

```sql
CREATE TABLE user_global_permissions (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  permissions BIGINT NOT NULL DEFAULT 0,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW()
);
```

Purpose:

- Fast global checks (platform-level capabilities)
- Overlay source for server/channel projections

### `member_server_permissions`

```sql
CREATE TABLE member_server_permissions (
  user_id     UUID NOT NULL,
  server_id   UUID NOT NULL,
  permissions BIGINT NOT NULL DEFAULT 0,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, server_id),
  FOREIGN KEY (user_id, server_id)
    REFERENCES members(user_id, server_id)
    ON DELETE CASCADE
);
```

Purpose:

- Precomputed server bitmap per member
- Primary lookup for most server-scoped checks

### `member_channel_permissions`

```sql
CREATE TABLE member_channel_permissions (
  user_id     UUID NOT NULL,
  server_id   UUID NOT NULL,
  channel_id  UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  permissions BIGINT NOT NULL DEFAULT 0,
  computed_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, channel_id),
  FOREIGN KEY (user_id, server_id)
    REFERENCES members(user_id, server_id)
    ON DELETE CASCADE
);
```

Purpose:

- Stores effective channel permissions where channel overrides apply
- Sparse by design: when row is absent, use `member_server_permissions`

## Lookup Order

1. Global endpoint: `user_global_permissions`
2. Server endpoint: `member_server_permissions`
3. Channel endpoint:
   - use `member_channel_permissions` if present
   - else fall back to `member_server_permissions`

Catalog lookup for UI/editor behavior:

4. UI fetches canonical catalog from `GET /api/v1/permissions/catalog`.
5. Role editor filters by `configurableScopes` containing `server`.
6. Channel override editor filters by `configurableScopes` containing `channel`.

## Indexing

Recommended indexes for hot paths:

```sql
CREATE INDEX idx_member_server_permissions_server_user
  ON member_server_permissions(server_id, user_id);

CREATE INDEX idx_member_channel_permissions_channel_user
  ON member_channel_permissions(channel_id, user_id);

CREATE INDEX idx_member_channel_permissions_server_user
  ON member_channel_permissions(server_id, user_id);
```

## Backfill Strategy

Migration backfill computes:

1. `member_server_permissions` from `members` + `roles` + `member_roles`
2. `member_channel_permissions` from role-derived override masks and server projections
3. `user_global_permissions` from existing global-admin state

During rollout, permission reads can be projection-first with legacy fallback until projection writers are fully deployed.
