# Feature: Channel System (Text)

**ID**: F003 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

## What

Servers have categories (folders) containing text channels. Admins can create, edit, reorder, and delete categories and channels. Channels have names, descriptions, and positions.

## Why

Channels organize conversations within a server. Categories help group related channels (e.g., "General", "Voice", "Projects"). This structure scales from small groups to large communities.

## Acceptance Criteria

- [x] New servers have a default "General" category with "general" channel
- [x] Users with MANAGE_CHANNELS permission can create categories
- [x] Category names are 1-100 characters, unique within server
- [x] Users with MANAGE_CHANNELS can create text channels within categories
- [x] Channel names are 1-100 characters, lowercase, no spaces (use hyphens)
- [x] Channel names are unique within a category
- [x] Channels have optional topic/description (max 1024 chars)
- [x] Categories and channels have position (integer) for ordering
- [ ] Admins can reorder categories and channels via drag-drop (position update)
- [x] Admins can edit channel name, topic, and move to different category
- [x] Admins can delete channels (requires confirmation, messages are preserved)
- [x] Admins can delete categories (channels move to uncategorized)
- [x] Channels without category appear at top as "uncategorized"
- [x] **UI**: Right-click category headers to edit or delete (2026-01-28)

## Technical Approach

### Components Affected

| Component    | Change | Details                          |
| ------------ | ------ | -------------------------------- |
| packages/db  | New    | Category, channel schemas        |
| apps/gateway | New    | Channel routes                   |
| apps/web     | New    | Channel list, create/edit modals |

### Interface Contract

```typescript
// GET /api/v1/servers/:serverId/channels
interface ChannelsResponse {
  categories: Array<{
    id: string;
    name: string;
    position: number;
    channels: Channel[];
  }>;
  uncategorized: Channel[]; // Channels without category
}

// POST /api/v1/servers/:serverId/categories
interface CreateCategoryRequest {
  name: string;
  position?: number; // defaults to end
}

// PATCH /api/v1/categories/:id
interface UpdateCategoryRequest {
  name?: string;
  position?: number;
}

// DELETE /api/v1/categories/:id
// Channels become uncategorized

// POST /api/v1/servers/:serverId/channels
interface CreateChannelRequest {
  name: string;
  type: "text" | "voice";
  categoryId?: string;
  topic?: string;
  position?: number;
}

// PATCH /api/v1/channels/:id
interface UpdateChannelRequest {
  name?: string;
  topic?: string;
  categoryId?: string; // Move to different category
  position?: number;
}

// DELETE /api/v1/channels/:id
// Requires confirmation

// PATCH /api/v1/servers/:serverId/channels/positions
// Bulk reorder
interface ReorderChannelsRequest {
  channels: Array<{
    id: string;
    position: number;
    categoryId?: string;
  }>;
}
```

### Data Changes

```sql
-- Migration: 0003_create_channels.ts

CREATE TABLE categories (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name      VARCHAR(100) NOT NULL,
  position  INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE channels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  name        VARCHAR(100) NOT NULL,
  type        VARCHAR(20) NOT NULL DEFAULT 'text',
  topic       TEXT,
  position    INTEGER DEFAULT 0,
  created_at  TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_categories_server ON categories(server_id);
CREATE INDEX idx_channels_server ON channels(server_id);
CREATE INDEX idx_channels_category ON channels(category_id);

-- Partial unique index: channel names unique within category
CREATE UNIQUE INDEX idx_channels_unique_name
  ON channels(server_id, category_id, name)
  WHERE category_id IS NOT NULL;

-- For uncategorized channels
CREATE UNIQUE INDEX idx_channels_unique_name_uncategorized
  ON channels(server_id, name)
  WHERE category_id IS NULL;
```

## Test Cases

| Scenario                     | Given                    | When                      | Then                               |
| ---------------------------- | ------------------------ | ------------------------- | ---------------------------------- |
| New server channels          | Server just created      | GET /servers/:id/channels | Default category + general channel |
| Create category              | MANAGE_CHANNELS perm     | POST /categories          | 201                                |
| Create category no perm      | No MANAGE_CHANNELS       | POST /categories          | 403                                |
| Create channel               | MANAGE_CHANNELS perm     | POST /channels            | 201                                |
| Create channel in category   | Valid category           | POST /channels            | Channel in category                |
| Create channel dup name      | Same name in category    | POST /channels            | 400, name exists                   |
| Create channel diff category | Same name, diff category | POST /channels            | 201, allowed                       |
| Update channel               | MANAGE_CHANNELS          | PATCH /channels/:id       | 200                                |
| Move channel                 | Valid new category       | PATCH /channels/:id       | Moved                              |
| Delete channel               | MANAGE_CHANNELS          | DELETE /channels/:id      | 200, soft delete                   |
| Delete category              | Has channels             | DELETE /categories/:id    | Channels become uncategorized      |
| Reorder channels             | Valid positions          | PATCH /channels/positions | All updated                        |

## Dependencies

- **Requires**: F002 (Servers)
- **Blocks**: F004 (Messaging), F006 (Voice)

## Implementation Notes

### Category Edit/Delete UI (2026-01-28)

**Components Created:**

- `EditCategoryModal` - Modal for editing category name and deleting categories
- Inline two-step delete confirmation (click "Delete Category" → click again to confirm)
- Full design system compliance (all tokens, no hardcoded values)

**Interaction Pattern:**

- Right-click on category header opens EditCategoryModal
- Mirrors channel editing UX (right-click → edit)
- Permission-gated: requires `MANAGE_CHANNELS`
- Category hover state shows visual affordance

**Test Coverage:**

- 21 tests covering updateCategory and deleteCategory store actions
- Tests validate: success paths, error handling, loading states, channel migration

**Files:**

- `apps/web/src/components/EditCategoryModal/EditCategoryModal.tsx`
- `apps/web/src/components/EditCategoryModal/EditCategoryModal.module.css`
- `apps/web/src/components/EditCategoryModal/EditCategoryModal.test.tsx`

## Open Questions (Resolved)

- [x] Should we support channel-level permission overrides in MVP? **Decision: Deferred to F005 (Roles & Permissions)**
- [x] Max channels per server? **Decision: 500 channels**
- [x] Max categories per server? **Decision: 50 categories**
