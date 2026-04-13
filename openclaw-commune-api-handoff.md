# Commune OpenClaw API Handoff

This document is the handoff for the Commune coding agent. It captures the current API and permission gaps that block clean OpenClaw governance from the Commune side.

## Current State

- Commune already has channel, role, member, and agent CRUD APIs.
- OpenClaw already has per-agent workspaces, `SOUL.md`, `AGENTS.md`, auth profiles, bindings, and sandbox execution.
- The current OpenClaw deployment can route Commune conversations through `openclaw.json` / `bindings[]`, but Commune does not yet expose a native binding control plane for that routing.

## Gaps to Implement

1. Add explicit server permissions for agent governance.
   Current permission bits cover channels, roles, server management, and administrator access, but not agent-specific governance.
   Needed permissions:
   - `MANAGE_AGENTS`
   - `ASSIGN_AGENTS`
   - `TRANSFER_AGENT_OWNERSHIP`

2. Add native binding APIs between Commune conversations and OpenClaw agents.
   Needed capabilities:
   - create, update, list, and delete bindings for channel, thread, or DM targets
   - store `serverId`, `agentId`, `targetType`, `targetId`, `priority`, and `enabled`
   - optionally store `requireMentionOverride`

3. Relax owner-only agent governance rules for admin workflows.
   Current behavior:
   - agent update and delete are owner-only
   - server agent settings are server-owner-only
     Needed behavior:
   - admins with `MANAGE_AGENTS` can update and delete agents
   - delegated owners or managers can be added later without changing the route model again

4. Add ownership transfer and delegated management.
   Needed capabilities:
   - transfer an agent to another human owner
   - optionally support manager lists separate from ownership
   - keep all actions audit-logged

5. Expand API token scopes and enforce them on admin routes.
   Current scopes are limited to:
   - `agent:status`
   - `agent:artifacts`
   - `messages:send`
   - `messages:read`
   - `channels:read`
   - `ws:connect`
     Needed scopes:
   - `agents:manage`
   - `channels:manage`
   - `roles:manage`
   - `members:manage`
   - `server:manage`
   - `audit:read`

## Non-Goals

- Commune should not own raw Git private keys for OpenClaw workspaces.
- `SOUL.md` should stay an OpenClaw workspace concern in v1.
- Host-level isolation between mutually untrusted operators is out of scope for one shared OpenClaw gateway.

## Acceptance Criteria

- An admin-capable agent can manage channels or roles only when both role permission and token scope allow it.
- Agent-to-channel assignment can be managed without hand-editing `openclaw.json`.
- Ownership transfer or delegated management works through explicit APIs.
- All new governance actions are visible in the audit log.
