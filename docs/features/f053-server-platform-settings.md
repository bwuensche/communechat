# F053: Server & Platform Settings

**ID**: F053 | **Status**: Done | **Priority**: P1 | **Size**: M
**Dependencies**: F019 (User Settings), F020 (Global Admin System)

## What

Two-tier settings system that allows server owners to configure operational limits for their servers, while global admins set platform-wide defaults that cap what servers can configure.

## Why

Different servers have different needs — a casual community may want to restrict screen sharing to save bandwidth, while a professional team needs high-quality streams. Platform admins need guardrails to prevent any single server from consuming excessive resources. This feature provides both per-server customization and platform-wide governance.

## Settings Hierarchy

```
Platform Defaults (global admin)
    ↓ caps
Server Settings (server owner)
    ↓ caps
User Choice (e.g., screen share quality picker)
```

The effective value is always the **minimum** of all tiers. For example:

- Platform max quality: 1080p60
- Server max quality: 1440p60
- Effective max: 1080p60 (platform caps server)

## Phase 1 Settings

### Server Settings (`ServerSettings`)

| Setting                 | Type                 | Default   | Description                       |
| ----------------------- | -------------------- | --------- | --------------------------------- |
| `maxScreenShareQuality` | `ScreenShareQuality` | `1440p60` | Max screen share quality allowed  |
| `fileUploadMaxSizeMb`   | `number`             | `25`      | Max file upload size in MB        |
| `screenShareEnabled`    | `boolean`            | `true`    | Whether screen sharing is enabled |
| `fileUploadEnabled`     | `boolean`            | `true`    | Whether file uploads are enabled  |

### Platform Settings (`PlatformSettings`)

| Setting                 | Type                 | Default   | Description                       |
| ----------------------- | -------------------- | --------- | --------------------------------- |
| `maxScreenShareQuality` | `ScreenShareQuality` | `1440p60` | Platform-wide max quality         |
| `fileUploadMaxSizeMb`   | `number`             | `25`      | Platform-wide max file size in MB |

## API Endpoints

### Server Settings

```
GET  /api/v1/servers/:serverId/settings   → ServerSettings
     // Requires server membership
PATCH /api/v1/servers/:serverId/settings  → ServerSettings
     // Server owner only
     // Body: Partial<ServerSettings>
```

### Platform Settings

```
GET  /api/v1/admin/settings               → PlatformSettings
     // Global admin only
PATCH /api/v1/admin/settings              → PlatformSettings
     // Global admin only
     // Body: Partial<PlatformSettings>
```

## Data Model

### servers table (modified)

Added `settings JSONB` column storing `ServerSettings`. Defaults applied at read time; missing keys use `DEFAULT_SERVER_SETTINGS`.

### platform_settings table (new)

```sql
CREATE TABLE platform_settings (
  key        VARCHAR(64) PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES actors(id)
);
```

Single-row table keyed by `'default'`. Stores `PlatformSettings` as JSONB.

## Frontend

- **Server Settings Modal**: New "Limits" tab with controls for quality cap, file size, and feature toggles
- **Admin Panel**: New "Settings" page accessible from admin navigation for platform-wide defaults

## Enforcement

- **Voice service**: `capScreenShareQuality()` applies platform and server caps before publishing track
- **File upload service**: Checks `fileUploadEnabled` and `fileUploadMaxSizeMb` against both server and platform settings before accepting uploads

## Types

All types defined in `packages/types/src/settings/index.ts`:

- `ServerSettings` interface
- `PlatformSettings` interface
- `DEFAULT_SERVER_SETTINGS` constant
- `DEFAULT_PLATFORM_SETTINGS` constant
- `capScreenShareQuality()` utility function

## Implementation Notes

- Settings stored as JSONB with defaults applied at read time (no backfill needed)
- Platform settings use a single-row table pattern (key = `'default'`)
- The `capScreenShareQuality()` function accepts variadic caps and returns the lowest quality preset
- Migration 0040 adds the schema changes
