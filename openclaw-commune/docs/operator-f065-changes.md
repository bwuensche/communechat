# Operator Changes — F065 Agent–Category Bindings & Category-Scoped Artifacts

**Audience**: operators running the OpenClaw Commune plugin in production.
**Scope**: what the gateway's F065 release adds, and what it means for the plugin's configuration and agent tools.
**TL;DR**: Deployment is **backwards-compatible**. No config changes are required to upgrade. Two agent tools gain an optional `categoryId` scope parameter. Binding an agent to a category is a gateway-side operation that the plugin itself does not mediate — use `commune-cli` or the REST API.

---

## What changed, in one paragraph

F065 widens the Commune gateway so admins can (a) bind an agent to a **category** — covering every channel beneath it — and (b) create artifacts scoped to a **category** instead of a specific channel. This matters for the plugin because two of its agent tools (`commune_upload_artifact` and `commune_list_artifacts`) now accept an optional `categoryId`. Everything else — the plugin's ACP routing, its outbound rate limiter, its WS reconnect logic, its config schema — is unchanged.

---

## Compatibility matrix

| Topic                                | Pre-F065                                    | F065                                                   | Your action                                |
| ------------------------------------ | ------------------------------------------- | ------------------------------------------------------ | ------------------------------------------ |
| Commune gateway version              | 2026.4.11+                                  | F065 release                                           | Upgrade the gateway as usual               |
| Bot token scopes                     | Same                                        | Same (no new scopes)                                   | None                                       |
| Config schema                        | Existing fields work                        | **Unchanged** — no new fields                          | None                                       |
| `commune_upload_artifact` tool shape | `target.channelId` required                 | `target.channelId` optional, `target.categoryId` added | None unless you want category scope        |
| `commune_list_artifacts` tool shape  | `channelId` filter only                     | `categoryId` filter added                              | None unless you want to filter by category |
| Artifact WS events (`artifact:*`)    | `channelId` only                            | `channelId` **or** `categoryId` carried on each event  | None — plugin parses both automatically    |
| ACP binding config (`openclaw.json`) | `peer.kind = "channel" \| "dm" \| "thread"` | **Unchanged** — no new ACP kinds                       | None                                       |

---

## Required actions

**None.** The plugin runs unchanged on F065. Stop here unless you want to adopt the new category capabilities.

---

## How to bind an agent to a category (gateway-side)

The plugin does **not** create bindings via Commune's native `/api/v1/servers/:serverId/agent-bindings` API — it resolves ACP routing from top-level `bindings[]` in `openclaw.json` (see `docs/configuration.md`). F065's category bindings live entirely in the gateway's admin surface.

**Recommended path** — use `commune-cli` (once its F065 flags ship):

```bash
pnpm commune-cli agent bind \
  --agent <agentId> \
  --target category \
  --id <categoryId>
```

**Alternative path** — raw REST:

```bash
curl -X POST "$BASE/api/v1/servers/$SERVER_ID/agent-bindings" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"agentId":"<agentId>","targetType":"category","targetId":"<categoryId>"}'
```

The gateway validates that the category belongs to the server (cross-server → 400) and rejects duplicate `(serverId, agentId, targetId)` rows (400 `DUPLICATE_BINDING`).

**What this does not change about the plugin**: the plugin's ACP routing, session-key convention, and `requireMention` policy are all unchanged. If you bind an agent to a category via the gateway today, the plugin does not consult that binding when routing inbound messages — that's still governed by `bindings[]` in your `openclaw.json`. Migrating the plugin to read native bindings is flagged as a future release in `WHATS_NEW.md`.

---

## How to create a category-scoped artifact via the plugin

### Inline content

Call `commune_upload_artifact` with `target.categoryId` and no `target.channelId`:

```json
{
  "target": {
    "serverId": "srv_456",
    "categoryId": "cat_789"
  },
  "title": "Support Playbook",
  "content": "# Playbook\n\nStep 1...",
  "contentType": "markdown"
}
```

### File upload

```json
{
  "target": {
    "serverId": "srv_456",
    "categoryId": "cat_789"
  },
  "file": {
    "mimeType": "text/markdown",
    "base64EncodedContent": "IyBQbGF5Ym9vaw==",
    "filename": "playbook.md"
  }
}
```

Supplying **both** `channelId` and `categoryId` is rejected client-side before the network call (the gateway's `artifacts_scope_exclusive` DB CHECK is the last line of defense).

### Server-wide artifact

Omit both `channelId` and `categoryId`. Previously the plugin's tool required `channelId`; F065 removes that constraint so the gateway's server-wide capability is now reachable.

---

## How to list category-scoped artifacts

```json
{
  "serverId": "srv_456",
  "categoryId": "cat_789",
  "search": "playbook",
  "limit": 20
}
```

The response includes `categoryId` on every row so the agent can distinguish server / category / channel scope at a glance.

---

## Migration guidance

**"I have N per-channel bindings that logically belong to a single category"** — delete the per-channel bindings and create one `targetType: "category"` binding via `commune-cli` or the REST API. No plugin-side change required.

**"I want artifacts currently in `#eng-frontend`, `#eng-backend`, etc. to be visible from every `#eng-*` channel"** — move them to category scope. The gateway's category permission overrides then gate read/write for every role uniformly.

**"Can a plugin-created artifact be mutated later to category scope?"** — No. The gateway treats `channelId` and `categoryId` as immutable after creation. Re-create the artifact if you need to change scope.

---

## Breaking-change warning

**None.** Every field is additive:

- `categoryId` is optional on the tool inputs
- `categoryId` is additional (not replacing) on tool outputs and WS events
- The plugin's local `CreateArtifactOptions.channelId` relaxed from required to optional — this is a source-compatible widening (existing callers still pass `channelId` and still work)

Operators with custom agent scripts that assumed `target.channelId` was required on `commune_upload_artifact` will notice the tool now accepts a bare `target: { serverId }` for server-wide artifacts — this is a capability restoration, not a break, but worth noting if you validated inputs defensively.

---

## See also

- Gateway-side spec: `docs/features/f065-agent-category-bindings.md` in the Commune repo
- Downstream handoff: `docs/handoffs/F065-downstream.md` in the Commune repo
- `commune_upload_artifact` + `commune_list_artifacts` tool reference: `docs/agent-tools.md`
