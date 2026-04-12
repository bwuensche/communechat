# F060 Production Infrastructure Handoff

This document is the handoff for the production infrastructure coding agent. It describes what was built for F060 (Agent Governance APIs), what needs to happen for deployment, and what to monitor post-deployment.

## What Was Built

F060 adds permission-based agent governance to Commune for OpenClaw integration. The full feature includes:

### Backend

- **3 new permission bits**: MANAGE_AGENTS (bit 25), ASSIGN_AGENTS (bit 26), TRANSFER_AGENT_OWNERSHIP (bit 27)
- **New DB table**: `agent_bindings` (migration 0044) — maps agents to channels/threads/DMs
- **New REST routes**:
  - `POST/GET /servers/:serverId/agent-bindings` — binding CRUD
  - `PATCH/DELETE /servers/:serverId/agent-bindings/:bindingId`
  - `PATCH/DELETE /servers/:serverId/agents/:userId` — replaces old `/agents/:userId` routes
  - `POST /servers/:serverId/agents/:userId/transfer` — ownership transfer
- **6 new API token scopes**: `agents:manage`, `channels:manage`, `roles:manage`, `members:manage`, `server:manage`, `audit:read`
- **Dual enforcement**: All admin routes now check both role permission AND token scope via `requireScope()` middleware
- **6 new audit log action types**: AGENT_UPDATE, AGENT_DELETE, AGENT_OWNERSHIP_TRANSFER, AGENT_BINDING_CREATE, AGENT_BINDING_UPDATE, AGENT_BINDING_DELETE

### Frontend

- Refactored AgentsTab with permission-based controls (sub-tabs for Agents/Bindings)
- Transfer ownership modal, binding management UI
- Bindings Zustand store, `useServerPermissions` hook, `useMemberSearch` hook

## Database Migration

### Migration 0044: `agent_governance`

**File**: `packages/db/migrations/0044_agent_governance.sql`

Creates the `agent_bindings` table:

```sql
CREATE TABLE agent_bindings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
  target_type VARCHAR(10) NOT NULL CHECK (target_type IN ('channel', 'thread', 'dm')),
  target_id UUID NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  require_mention_override BOOLEAN,
  created_by_id UUID NOT NULL REFERENCES actors(id),
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);
```

**Indexes**: 4 indexes (unique on `(server_id, agent_id, target_id)`, plus server, target, and agent lookups)

**Risk**: Low. This is an additive migration — new table only, no existing table changes. Safe for zero-downtime deployment.

**Rollback**: `DROP TABLE agent_bindings CASCADE;`

## Breaking Changes

### API Route Changes

| Old Route                       | New Route                                                              | Impact       |
| ------------------------------- | ---------------------------------------------------------------------- | ------------ |
| `PATCH /api/v1/agents/:userId`  | `PATCH /api/v1/servers/:serverId/agents/:userId`                       | **Breaking** |
| `DELETE /api/v1/agents/:userId` | `DELETE /api/v1/servers/:serverId/agents/:userId`                      | **Breaking** |
| (none)                          | `POST /api/v1/servers/:serverId/agents/:userId/transfer`               | New          |
| (none)                          | `POST/GET/PATCH/DELETE /api/v1/servers/:serverId/agent-bindings[/:id]` | New          |

The old `PATCH/DELETE /agents/:userId` routes no longer exist. The frontend has been updated. Any external API consumers calling these old routes will get 404s.

`GET /api/v1/agents/:userId` is unchanged.

### Token Scope Enforcement

All admin mutation routes now enforce token scopes. API tokens that previously had unrestricted access to admin operations (because `requireScope()` wasn't applied) will now need the correct scope:

| Route Category                 | Required Scope    |
| ------------------------------ | ----------------- |
| Agent CRUD, bindings, transfer | `agents:manage`   |
| Channel/category CRUD          | `channels:manage` |
| Role CRUD, reorder             | `roles:manage`    |
| Member role/nickname updates   | `members:manage`  |
| Server settings update/delete  | `server:manage`   |
| Audit log read                 | `audit:read`      |

**Impact**: Existing API tokens created before this deploy only have the 6 original scopes (`agent:status`, `agent:artifacts`, `messages:send`, `messages:read`, `channels:read`, `ws:connect`). They will NOT have the new governance scopes. JWT users are unaffected (null scopes = full access).

**Action required**: After deployment, any OpenClaw or bot integrations that use API tokens for admin operations must regenerate their tokens with the new scopes.

## Deployment Steps

1. **Run migration 0044** against the production database:

   ```bash
   # The migration system runs automatically on gateway startup
   # Or run manually:
   pnpm --filter @commune/db migrate
   ```

2. **Deploy gateway** — new routes and scope enforcement activate immediately

3. **Deploy web app** — updated frontend with governance UI

4. **Verify migration**:

   ```sql
   SELECT count(*) FROM information_schema.tables WHERE table_name = 'agent_bindings';
   -- Expected: 1
   ```

5. **Update API tokens** for any bot/OpenClaw integrations that need governance scopes

## Monitoring & Observability

### Log Statements to Watch

All governance operations emit structured info logs. No new Prometheus metrics were added (low-frequency admin actions).

| Log Message                                         | Level | Logger                           | Meaning                                  |
| --------------------------------------------------- | ----- | -------------------------------- | ---------------------------------------- |
| `Non-owner agent update via MANAGE_AGENTS`          | info  | `commune.gateway.agents`         | Non-owner updating an agent              |
| `Non-owner agent delete via MANAGE_AGENTS`          | info  | `commune.gateway.agents`         | Non-owner deleting an agent              |
| `Non-owner agent settings update via MANAGE_AGENTS` | info  | `commune.gateway.agents`         | Non-owner changing server agent settings |
| `Agent ownership transferred`                       | info  | `commune.gateway.agents`         | Ownership transfer (high-sensitivity)    |
| `Agent binding created`                             | info  | `commune.gateway.agent-bindings` | New binding created                      |
| `Agent binding updated`                             | info  | `commune.gateway.agent-bindings` | Binding priority/enabled changed         |
| `Agent binding deleted`                             | info  | `commune.gateway.agent-bindings` | Binding removed                          |

### Recommended LogQL Alerts

```logql
# Ownership transfers — high-sensitivity, alert on any occurrence
{app="commune-gateway"} |= "Agent ownership transferred" [1h]

# High rate of permission denials (possible misconfiguration)
count_over_time({app="commune-gateway"} |= "PERMISSION_DENIED" | logger=~"commune.gateway.agent.*" [5m]) > 20

# Scope enforcement rejections (tokens missing new scopes)
count_over_time({app="commune-gateway"} |= "INSUFFICIENT_SCOPE" [5m]) > 10
```

### Audit Log

All governance actions are recorded in the `audit_logs` table and visible in the admin UI Activity page. The 6 new action types are:

- `AGENT_UPDATE`, `AGENT_DELETE`, `AGENT_OWNERSHIP_TRANSFER`
- `AGENT_BINDING_CREATE`, `AGENT_BINDING_UPDATE`, `AGENT_BINDING_DELETE`

Target types: `agent`, `agent_binding`

## Permission Projection Impact

No projection recomputation needed. The 3 new permission bits (25, 26, 27) default to 0 (not granted). Existing projections remain valid. When an admin assigns these permissions via role update, the existing projection recomputation triggers handle it automatically.

## Rollback Plan

If issues arise after deployment:

1. **Frontend rollback**: Deploy previous web build. The old routes (`PATCH/DELETE /agents/:userId`) won't exist in the rolled-back gateway, so the old frontend won't be able to update/delete agents. This is acceptable as a temporary state.

2. **Gateway rollback**: Deploy previous gateway build. New binding routes will 404. The `agent_bindings` table will still exist but be unused.

3. **Migration rollback** (only if needed):
   ```sql
   DROP TABLE IF EXISTS agent_bindings CASCADE;
   ```
   Remove the migration 0044 entry from `migrations/meta/_journal.json`.

## Files Changed (for review)

### Backend (gateway)

- `apps/gateway/src/modules/agents/binding-service.ts` — NEW
- `apps/gateway/src/modules/agents/binding-routes.ts` — NEW
- `apps/gateway/src/modules/agents/profile-service.ts` — MODIFIED
- `apps/gateway/src/modules/agents/profile-routes.ts` — MODIFIED
- `apps/gateway/src/modules/tokens/service.ts` — MODIFIED (new scopes)
- `apps/gateway/src/modules/channels/routes.ts` — MODIFIED (requireScope)
- `apps/gateway/src/modules/roles/routes.ts` — MODIFIED (requireScope)
- `apps/gateway/src/modules/servers/routes.ts` — MODIFIED (requireScope)
- `apps/gateway/src/modules/admin/routes.ts` — MODIFIED (requireScope + new audit types)
- `apps/gateway/src/platform/route-security.ts` — MODIFIED (new policies)
- `apps/gateway/src/index.ts` — MODIFIED (mount binding routes)

### Database

- `packages/db/migrations/0044_agent_governance.sql` — NEW
- `packages/db/src/schema.ts` — MODIFIED (agentBindings table)

### Types & Permissions

- `packages/types/src/entities/index.ts` — MODIFIED (permission bits, audit types)
- `packages/types/src/agent.ts` — MODIFIED (scopes, binding types)
- `packages/permissions/src/catalog.ts` — MODIFIED (3 new entries)

### Frontend

- `apps/web/src/hooks/useMemberSearch.ts` — NEW
- `apps/web/src/hooks/useServerPermissions.ts` — NEW
- `apps/web/src/stores/bindings.ts` — NEW
- `apps/web/src/stores/agents.ts` — MODIFIED (transferOwnership, server-scoped routes)
- `apps/web/src/stores/roles.ts` — MODIFIED (3 permission constants)
- `apps/web/src/components/server/ServerSettings/AgentsTab.tsx` — MODIFIED
- `apps/web/src/components/server/ServerSettings/TransferModal.tsx` — NEW
- `apps/web/src/components/server/ServerSettings/BindingsSection.tsx` — NEW

## Test Coverage

- 52 gateway test files (780 tests) — includes 21 binding service tests, 33 profile service tests
- 52 web test files (943 tests) — includes 11 useMemberSearch hook tests, 27 agent store tests
- Route security validation: all 26 routes pass
- Lint: clean
