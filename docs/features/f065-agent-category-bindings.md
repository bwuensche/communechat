# Feature: Agent–Category Bindings & Category-Scoped Artifacts

**ID**: F065 | **Status**: 🚧 In Progress | **Priority**: P1 | **Size**: L

## What

Lets server admins bind agents to a **category** (in addition to channels / threads / DMs) and scope artifacts to a **category** (in addition to server / channel). Adds a `category_permission_overrides` table so the four artifact permission bits (`VIEW/UPLOAD/EDIT/MANAGE_ARTIFACTS`) are configurable at category scope, mirroring the existing channel-override pattern.

## Why

Today an admin who wants an agent to operate across "all channels under Support" must create N separate channel bindings and keep them in sync as channels are added. Artifacts that logically belong to a cross-channel workstream (e.g., an engineering playbook referenced by every `#eng-*` channel) have no natural home — they either get duplicated per channel or dumped into "server-wide" where anyone can read them.

F065 closes both gaps: one category binding, one category-scoped artifact, one category-level permission row.

## Acceptance Criteria

- [x] `agent_bindings.target_type` accepts `'category'` in addition to `'channel' | 'thread' | 'dm'`
- [x] `POST /api/v1/servers/:serverId/agent-bindings` accepts `targetType: "category"` and validates the category belongs to the server (cross-server → 400)
- [x] Duplicate category bindings for the same agent are rejected (400)
- [x] `artifacts.category_id` column added; mutually exclusive with `channel_id` (DB `CHECK` + route-layer Zod refine + service-layer guard)
- [x] `POST /api/v1/artifacts` accepts `categoryId`; permission check dispatches to category helper when set
- [x] `GET /api/v1/artifacts/:id` dispatches view-permission to category helper when the artifact's `categoryId` is set
- [x] `GET /api/v1/artifacts?serverId=...&categoryId=...` filters by category scope
- [x] `category_permission_overrides` table exists; a DENY override on `VIEW_ARTIFACTS` blocks category-scoped artifact reads for affected roles
- [ ] UI: agent binding dialog exposes "Category" as a target option with a server-category dropdown
- [ ] UI: artifact create/upload forms expose a scope radio (server / category / channel) with conditional dropdowns
- [ ] UI: artifact browser renders scope badges (⬢ category / ◆ channel / ✦ server) and a scope filter
- [ ] UI: agent detail page shows a "Reachable artifacts" panel (calls a new `GET /agents/:id/reachable-artifacts/summary` endpoint)
- [ ] Agent-scope enforcement: when the actor is an API-token agent, artifact list/read is filtered to the union of the agent's binding scopes (server-scoped bindings bypass the filter)

The bottom five items are **deferred to a follow-up cycle** — backend data + permission layer is complete and tested; UI + agent-scope enforcement will be built against the shipped contract.

## Technical Approach

### Components Affected

| Component                                               | Change | Details                                                                                                                                           |
| ------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/db/migrations/0049_f065_agent_categories.sql` | New    | Relaxes `agent_bindings` CHECK; adds `artifacts.category_id` + exclusive CHECK + index; creates `category_permission_overrides`                   |
| `packages/db/src/schema.ts`                             | Modify | Mirrors migration changes + adds `CategoryPermissionOverrideRecord` type                                                                          |
| `packages/types/src/agent.ts`                           | Modify | `BindingTargetType` union adds `"category"`; `Artifact` adds `categoryId: string \| null`                                                         |
| `packages/permissions/src/catalog.ts`                   | Modify | `PermissionScope` adds `"category"`; four artifact bits gain `"category"` in `configurableScopes`                                                 |
| `apps/gateway/src/platform/permissions.ts`              | Modify | Adds `getCategoryPermissions`, `checkCategory{View,Upload,Edit,Manage}Artifacts`                                                                  |
| `apps/gateway/src/modules/agents/binding-routes.ts`     | Modify | Zod enum now `["channel", "thread", "dm", "category"]`                                                                                            |
| `apps/gateway/src/modules/agents/binding-service.ts`    | Modify | `validateTarget()` adds `case "category"` (same-server check)                                                                                     |
| `apps/gateway/src/modules/agents/artifact-routes.ts`    | Modify | `createArtifactSchema` + `listArtifactsSchema` accept `categoryId`; mutual-exclusion refine; permission dispatch chooses category helper when set |
| `apps/gateway/src/modules/agents/artifact-service.ts`   | Modify | Persists + filters by `categoryId`; defense-in-depth exclusion guard                                                                              |
| `apps/web/src/stores/artifacts.ts`                      | Modify | Store signatures accept `categoryId` (UI components TBD)                                                                                          |

### Interface Contract

```typescript
// packages/types/src/agent.ts
export type BindingTargetType = "channel" | "thread" | "dm" | "category";

export interface Artifact {
  // ...existing fields...
  channelId: string | null;
  categoryId: string | null; // NEW — mutually exclusive with channelId
}
```

```http
POST /api/v1/servers/:serverId/agent-bindings
Content-Type: application/json

{ "agentId": "...", "targetType": "category", "targetId": "<categoryId>" }

→ 201 { id, serverId, agentId, targetType: "category", targetId, priority, enabled }
→ 400 if category belongs to a different server
→ 400 DUPLICATE_BINDING if (serverId, agentId, targetId) already exists
```

```http
POST /api/v1/artifacts
Content-Type: application/json

{
  "serverId": "...",
  "categoryId": "...",        // NEW — exclusive with channelId
  "type": "markdown",
  "title": "Playbook",
  "content": "..."
}

→ 201 { value: { id, ..., categoryId, channelId: null } }
→ 400 when both channelId and categoryId are provided
→ 403 when caller lacks UPLOAD_ARTIFACTS at category scope
```

```http
GET /api/v1/artifacts?serverId=...&categoryId=...
→ 200 { value: { artifacts: [...], hasMore } } — filtered to that category
```

### Data Changes

Migration `0049_f065_agent_categories.sql`:

1. `ALTER TABLE agent_bindings DROP CONSTRAINT IF EXISTS agent_bindings_target_type_check; ADD CONSTRAINT ... CHECK (target_type IN ('channel', 'thread', 'dm', 'category'))`
2. `ALTER TABLE artifacts ADD COLUMN category_id uuid REFERENCES categories(id) ON DELETE SET NULL; ADD CONSTRAINT artifacts_scope_exclusive CHECK (category_id IS NULL OR channel_id IS NULL); CREATE INDEX idx_artifacts_category ... WHERE category_id IS NOT NULL`
3. `CREATE TABLE category_permission_overrides (category_id, role_id, allow, deny, PRIMARY KEY (category_id, role_id)) + idx_category_overrides_category`

## Test Cases

### Functional (integration)

| Scenario                              | Given                                                    | When                                  | Then                                          |
| ------------------------------------- | -------------------------------------------------------- | ------------------------------------- | --------------------------------------------- |
| Create category binding (same server) | Agent + category in the same server                      | POST binding `targetType: "category"` | 201, binding row persisted                    |
| Reject cross-server category binding  | Category belongs to a different server                   | POST binding with that category's id  | 400 INVALID_INPUT                             |
| Reject duplicate category binding     | One category binding already exists                      | POST an identical binding             | 400 (duplicate detected at DB level)          |
| Create category-scoped artifact       | Owner, valid category, valid content                     | POST `/artifacts` with `categoryId`   | 201, `categoryId` returned, `channelId: null` |
| Reject artifact with both scopes      | Both `categoryId` and `channelId` supplied               | POST `/artifacts`                     | 400                                           |
| Filter artifacts by category          | 1 artifact per category + 1 server-wide                  | GET `/artifacts?categoryId=A`         | Only the category-A artifact returned         |
| Category DENY override blocks VIEW    | `@everyone` has server VIEW_ARTIFACTS; DENY on categoryA | Member GETs a categoryA artifact      | 403                                           |

All seven scenarios are covered by `agent-category-binding.test.ts` (3 tests) and `artifact-category-scope.test.ts` (4 tests) — **7/7 green**.

### Security

| Scenario                       | Attack Vector                                    | Expected Response                              |
| ------------------------------ | ------------------------------------------------ | ---------------------------------------------- |
| Cross-server binding           | Supply another server's categoryId               | 400                                            |
| Both scopes on one artifact    | `{channelId, categoryId}`                        | 400 (defense-in-depth at route + service + DB) |
| Category DENY override         | Role with server grant + category-level DENY     | 403                                            |
| Missing VIEW on category scope | No VIEW_ARTIFACTS on category + no server bypass | 403                                            |

## Observability

F065 adds no new metrics — category-scope reuses the existing artifact counters (`commune_artifact_save_total`, `commune_artifact_content_bytes`) and the F060 agent-binding info logs. The observability surface changes are structural:

- **Binding logs.** `"Agent binding created/updated/deleted"` (info, `commune.gateway.agent-bindings`) carry `targetType` + `targetId` on every event, so `targetType="category"` is queryable via LogQL. See the F060 table in [observability.md](../concepts/observability.md).
- **Category-not-found breadcrumb.** `getCategoryPermissions` emits a debug-level `"Category permission check: category not found"` when the category is missing. On-call enables this when chasing user-reported "can't view artifact" with a confusing 403.
- **WS fan-out is category-gated.** Category-scoped artifact events (`artifact:created/updated/deleted/lock_*`) go through `broadcastToCategoryArtifactViewers` in `apps/gateway/src/ws/connection-manager.ts`, which filters server members by category-level `VIEW_ARTIFACTS`. This closes the server-wide leak that would have delivered category-gated events to members without category access — REST 403 and WS delivery now match.
- **Audit coverage.** `ARTIFACT_SAVE` fires on category-scoped create + update identically to channel-scoped writes; the scope is implicit in the audited artifact row.

## Dependencies

- **Requires**: F060 (Agent Governance APIs), F051 (Channel-Scoped Artifacts), F063 (Artifact Editor)
- **Blocks**: future category admin UI (deferred)

## ADR References

None — F065 extends the existing patterns established by F051 (channel permission overrides) and F060 (agent bindings) without introducing a new architectural approach.

## Open Questions

- [ ] Should agents be able to bind to a **category** on a different server via a cross-server membership path? (Currently: no. Mirrors channel bindings.)
- [ ] When a category is deleted, should child artifacts cascade (SET NULL on artifact.categoryId) or move to server-wide? Current migration uses `ON DELETE SET NULL` — artifact stays alive at server scope. Verify this is the desired behavior for admins.
