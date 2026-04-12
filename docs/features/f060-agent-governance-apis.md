# F060: Agent Governance APIs (OpenClaw)

**ID**: F060 | **Status**: ✅ Done | **Priority**: P2 | **Size**: L
**Dependencies**: F045 (Native Agent Integration), F005 (Roles & Permissions)

## What

Permission-based agent governance for OpenClaw integration. Adds dedicated permission bits for agent management, a native agent-to-conversation binding system (replacing hand-edited config files), relaxes owner-only agent governance to support role-based access, adds ownership transfer APIs, and expands API token scopes with route-level enforcement.

## Why

OpenClaw needs a native control plane within Commune for agent governance. Before this feature:

- Agent update/delete was owner-only, blocking admin workflows
- Server agent settings were server-owner-only
- Agent-to-conversation bindings lived in OpenClaw config files, not in the Commune DB
- API token scopes were too narrow for admin use cases
- No agent-specific server permissions existed

Source: `openclaw-commune-api-handoff.md`

## Acceptance Criteria

### Permission Bits

- [x] `MANAGE_AGENTS` (bit 25) — create, update, delete any agent in a server
- [x] `ASSIGN_AGENTS` (bit 26) — manage agent-to-channel bindings
- [x] `TRANSFER_AGENT_OWNERSHIP` (bit 27) — transfer agent ownership
- [x] Permission catalog entries in "Agents" group (groupOrder 7)
- [x] Not included in DEFAULT_PERMISSIONS (admin-only)

### Agent Bindings

- [x] `agent_bindings` table with channel/thread/DM target types
- [x] Unique constraint on (server_id, agent_id, target_id)
- [x] `POST /servers/:serverId/agent-bindings` — create binding (ASSIGN_AGENTS)
- [x] `GET /servers/:serverId/agent-bindings` — list bindings (membership)
- [x] `PATCH /servers/:serverId/agent-bindings/:bindingId` — update binding (ASSIGN_AGENTS)
- [x] `DELETE /servers/:serverId/agent-bindings/:bindingId` — delete binding (ASSIGN_AGENTS)
- [x] Target validation: channel must exist in server, thread message must exist, DM conversation must exist

### Relaxed Governance

- [x] `updateAgent` allows owner OR MANAGE_AGENTS permission
- [x] `deleteAgent` allows owner OR MANAGE_AGENTS permission
- [x] `updateAgentServerSettings` allows server owner OR MANAGE_AGENTS permission
- [x] Non-owner governance actions are audit-logged

### Ownership Transfer

- [x] `POST /servers/:serverId/agents/:userId/transfer` endpoint
- [x] Requires TRANSFER_AGENT_OWNERSHIP permission (or ADMINISTRATOR)
- [x] Validates new owner is a human member of the server
- [x] Audit logged with before/after owner

### API Token Scopes

- [x] 6 new scopes: `agents:manage`, `channels:manage`, `roles:manage`, `members:manage`, `server:manage`, `audit:read`
- [x] `requireScope()` enforcement on channel, role, server, and audit mutation routes
- [x] JWT users bypass scope checks (null scopes = full access)

### Audit & Security

- [x] 6 new audit action types: AGENT_UPDATE, AGENT_DELETE, AGENT_OWNERSHIP_TRANSFER, AGENT_BINDING_CREATE, AGENT_BINDING_UPDATE, AGENT_BINDING_DELETE
- [x] 2 new audit target types: agent, agent_binding
- [x] Route security policies updated for all new routes

### Frontend UI

- [x] Permission-based AgentsTab (MANAGE_AGENTS replaces owner-only gating)
- [x] Agent cards with contextual actions (edit, delete, transfer per permission)
- [x] Inline delete confirmation
- [x] Sub-tab navigation (Agents | Bindings) for ASSIGN_AGENTS holders
- [x] Transfer ownership modal with member search
- [x] Bindings section with list, create/edit modal, inline toggle
- [x] `useServerPermissions` reusable hook
- [x] Bindings Zustand store with CRUD operations
- [x] New permission bits in frontend PERMISSIONS constant

### Observability

- [x] Structured info logs for all governance operations (non-owner update/delete, transfer, binding CRUD)
- [x] Audit log entries for all governance actions (6 new action types)
- [x] LogQL query examples in observability docs
- [x] No new Prometheus metrics (low-frequency admin actions)

## Breaking Changes

- `PATCH /agents/:userId` and `DELETE /agents/:userId` removed
- Replaced with `PATCH /servers/:serverId/agents/:userId` and `DELETE /servers/:serverId/agents/:userId`
- Frontend store functions `updateAgent` and `deleteAgent` now take `serverId` as first parameter
- `GET /agents/:userId` (read-only) unchanged

## Technical Notes

- **Migration**: 0044_agent_governance.sql
- **Permission bit indices**: 25, 26, 27 (after MANAGE_ARTIFACTS at 24)
- **Binding target_id**: No FK constraint — references channels, messages (threads), or dm_conversations depending on target_type
- **DM bindings**: Included. Server provides governance context for ASSIGN_AGENTS check even though DMs are cross-server.
- Existing permission projections are unaffected — new bits default to 0

## Related

- [F045: Native Agent Integration](f045-native-agent-integration.md) — agent user types, tokens, artifacts
- [F005: Roles & Permissions](f005-roles-permissions.md) — RBAC system
- [F017: Audit Logs](f017-audit-logs.md) — audit logging infrastructure
- [F047: Scoped Permission Bitmaps](F047-permission-bitmap-foundation.md) — permission projection system
