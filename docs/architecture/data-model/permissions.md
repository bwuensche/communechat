# Permissions Data Model

Commune uses `BIGINT` bitmaps for permissions with scoped projection tables for faster checks.

## Bit Definitions

Permission bits are defined in `packages/types/src/entities/index.ts` and reused across gateway/chat/web:

- general: `VIEW_CHANNELS`, `MANAGE_CHANNELS`, `MANAGE_ROLES`, `MANAGE_SERVER`
- text: `SEND_MESSAGES`, `MANAGE_MESSAGES`, `EMBED_LINKS`, `ATTACH_FILES`, `MENTION_EVERYONE`, `ADD_REACTIONS`
- voice/media: `CONNECT`, `SPEAK`, `MUTE_MEMBERS`, `DEAFEN_MEMBERS`, `MOVE_MEMBERS`, `USE_SOUNDBOARD`, `MANAGE_SOUNDBOARD`, `USE_VISUAL_EFFECTS`
- admin/moderation: `ADMINISTRATOR`, `BAN_MEMBERS`, `KICK_MEMBERS`, `VIEW_AUDIT_LOG`
- artifacts (F051): `VIEW_ARTIFACTS` (bit 22, default on), `UPLOAD_ARTIFACTS` (bit 23), `MANAGE_ARTIFACTS` (bit 24)
- agents (F060): `MANAGE_AGENTS` (bit 25), `ASSIGN_AGENTS` (bit 26), `TRANSFER_AGENT_OWNERSHIP` (bit 27)

All checks are bitwise and treat `ADMINISTRATOR` as bypass.

Canonical metadata for each bit (scope applicability, UI configurability, display labels/order) lives in:

- `packages/permissions/src/catalog.ts`

Gateway exposes this metadata for dynamic clients:

- `GET /api/v1/permissions/catalog`

## Source-of-Truth Tables (Current)

These are the authoritative write-source tables in v1 (F047 Phase 6 decision, 2026-02-19):

```sql
-- Role definitions per server
roles(id, server_id, permissions, position, is_default, ...)

-- User-to-role assignments
member_roles(user_id, server_id, role_id)

-- Channel overrides by role
channel_permission_overrides(channel_id, role_id, allow, deny)

-- Category overrides by role (F065, migration 0049)
-- Scoped to the four artifact bits only (VIEW/UPLOAD/EDIT/MANAGE_ARTIFACTS).
-- PRIMARY KEY (category_id, role_id). No projection table — resolved per
-- request by `getCategoryPermissions` and coalesced via the per-request cache.
category_permission_overrides(category_id, role_id, allow, deny)
```

Legacy effective formulas:

- server: OR of `@everyone.permissions` + assigned role permissions
- channel: `(server_permissions & ~deny_mask) | allow_mask`
- category (F065): `(server_permissions & ~deny_mask) | allow_mask` over rows keyed by `(category_id, role_id)`; `ADMINISTRATOR` bypasses overrides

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

## Source-of-Truth Decision (F047 Phase 6)

As of 2026-02-19:

- `roles`, `member_roles`, and `channel_permission_overrides` remain the authoritative write path.
- projection tables remain derived caches optimized for read performance.
- reads are projection-authoritative at runtime; missing required projection rows are treated as deny (fail closed).

Rationale:

- existing role/override write flows are stable and UI-backed.
- projection recompute is idempotent and already wired to role/member/override mutations.
- this keeps read-path latency low without introducing a high-risk write-path hard cutover.

## Operational Monitoring

Gateway runs a projection monitor job that checks for:

- missing `member_server_permissions` rows for active members
- missing `member_channel_permissions` rows for channels with overrides
- stale projection rows by `computed_at` age

Default settings:

- interval: 10 minutes
- staleness threshold: 30 minutes

Environment controls:

- `PERMISSION_PROJECTION_MONITOR_ENABLED`
- `PERMISSION_PROJECTION_MONITOR_INTERVAL_MS`
- `PERMISSION_PROJECTION_STALE_MINUTES`
- `PERMISSION_PROJECTION_MONITOR_LOG_HEALTHY`

## Lookup Order

1. Global endpoint: `user_global_permissions`
2. Server endpoint: `member_server_permissions`
3. Channel endpoint:
   - use `member_channel_permissions` if present
   - if missing and channel has no overrides, use `member_server_permissions`
   - if missing and channel has overrides, deny (fail closed)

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

Permission reads are projection-authoritative. Missing projection rows for channels with overrides fail closed.
