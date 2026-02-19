# Feature: Server Creation & Management

**ID**: F002 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

## What

Users can create servers (communities), customize them with names and icons, invite others via links, and manage basic settings. Server creators become owners with full permissions.

## Why

Servers are the core organizational unit. Users need to create and manage their own communities before they can chat or voice call.

## Acceptance Criteria

- [ ] Authenticated users can create a server with a name (required) and icon (optional)
- [ ] Server names must be 1-100 characters
- [ ] Server icons can be PNG/JPG/GIF, max 8MB, stored in S3
- [ ] Creator automatically becomes owner with ADMINISTRATOR permission
- [ ] Servers have a default "@everyone" role with basic permissions
- [ ] Servers have a default "General" category with a "general" text channel
- [ ] Owners can update server name, icon, and description
- [ ] Owners can delete their servers (soft delete for recovery period)
- [ ] Users can generate invite links for their servers
- [ ] Invite links are unique codes, optionally with expiration and use limits
- [ ] Users can join servers via valid invite links
- [ ] Users can leave servers they've joined
- [ ] Users can view list of servers they're members of

## Technical Approach

### Components Affected

| Component      | Change | Details                             |
| -------------- | ------ | ----------------------------------- |
| packages/db    | New    | Server, member, invite schemas      |
| apps/gateway   | New    | Server routes                       |
| apps/web       | New    | Server list, create modal, settings |
| packages/utils | New    | S3 upload for icons                 |

### Interface Contract

```typescript
// GET /api/v1/servers
// Returns servers user is a member of
interface ServersResponse {
  servers: Server[];
}

// POST /api/v1/servers
interface CreateServerRequest {
  name: string;
  icon?: File; // multipart/form-data
}
interface CreateServerResponse {
  server: Server;
  defaultChannel: Channel;
}

// GET /api/v1/servers/:id
interface ServerResponse {
  server: Server;
  member: Member;
  channels: Channel[];
  roles: Role[];
}

// PATCH /api/v1/servers/:id
interface UpdateServerRequest {
  name?: string;
  description?: string;
  icon?: File;
}

// DELETE /api/v1/servers/:id
// Requires: owner
interface DeleteServerResponse {
  success: boolean;
}

// POST /api/v1/servers/:id/invites
interface CreateInviteRequest {
  maxUses?: number; // null = unlimited
  expiresIn?: number; // seconds, null = never
}
interface CreateInviteResponse {
  code: string;
  url: string;
  expiresAt: string | null;
  maxUses: number | null;
}

// POST /api/v1/invites/:code/join
interface JoinServerResponse {
  server: Server;
  member: Member;
}

// DELETE /api/v1/servers/:id/members/@me
interface LeaveServerResponse {
  success: boolean;
}
```

### Data Changes

```sql
-- Migration: 0002_create_servers.ts

CREATE TABLE servers (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(100) NOT NULL,
  icon_url    TEXT,
  owner_id    UUID NOT NULL REFERENCES users(id),
  description TEXT,
  deleted_at  TIMESTAMP,  -- soft delete
  created_at  TIMESTAMP DEFAULT NOW(),
  updated_at  TIMESTAMP DEFAULT NOW()
);

CREATE TABLE members (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  nickname   VARCHAR(64),
  joined_at  TIMESTAMP DEFAULT NOW(),
  PRIMARY KEY (user_id, server_id)
);

CREATE TABLE roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name        VARCHAR(64) NOT NULL,
  color       VARCHAR(7),
  permissions BIGINT DEFAULT 0,
  position    INTEGER DEFAULT 0,
  is_default  BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMP DEFAULT NOW()
);

CREATE TABLE member_roles (
  user_id   UUID NOT NULL,
  server_id UUID NOT NULL,
  role_id   UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, server_id, role_id),
  FOREIGN KEY (user_id, server_id) REFERENCES members(user_id, server_id) ON DELETE CASCADE
);

CREATE TABLE invites (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  code       VARCHAR(10) UNIQUE NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  max_uses   INTEGER,
  uses       INTEGER DEFAULT 0,
  expires_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_servers_owner ON servers(owner_id);
CREATE INDEX idx_members_server ON members(server_id);
CREATE INDEX idx_invites_code ON invites(code);
```

## Test Cases

| Scenario                   | Given                  | When                            | Then                          |
| -------------------------- | ---------------------- | ------------------------------- | ----------------------------- |
| Create server              | Authenticated user     | POST /servers                   | 201, server + default channel |
| Create server no auth      | No token               | POST /servers                   | 401                           |
| Create server invalid name | Empty name             | POST /servers                   | 400                           |
| Get user's servers         | User in 3 servers      | GET /servers                    | 200, 3 servers                |
| Get server details         | Member of server       | GET /servers/:id                | 200, full server data         |
| Get server not member      | Not a member           | GET /servers/:id                | 403                           |
| Update server owner        | Owner                  | PATCH /servers/:id              | 200, updated                  |
| Update server non-owner    | Member, not owner      | PATCH /servers/:id              | 403                           |
| Delete server              | Owner                  | DELETE /servers/:id             | 200, soft deleted             |
| Create invite              | Member with permission | POST /servers/:id/invites       | 201, invite code              |
| Join via invite            | Valid code             | POST /invites/:code/join        | 200, now member               |
| Join expired invite        | Expired code           | POST /invites/:code/join        | 400, invite expired           |
| Join used up invite        | Max uses reached       | POST /invites/:code/join        | 400, invite exhausted         |
| Leave server               | Member                 | DELETE /servers/:id/members/@me | 200                           |
| Leave server owner         | Owner                  | DELETE /servers/:id/members/@me | 400, cannot leave             |

## Dependencies

- **Requires**: F001 (Auth)
- **Blocks**: F003 (Channels), F005 (Roles), F006 (Voice)

## Open Questions

- [ ] Should we implement server discovery/search, or only invite-based joining?
- [ ] Hard delete after how many days? (30 days suggested)
- [ ] Should server icons have size variants (thumbnail, full)?
