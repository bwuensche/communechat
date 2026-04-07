# Agent Tools

The Commune plugin registers four agent tools, twelve message actions, and one hook that the OpenClaw LLM can use during conversations. Agent tools use [TypeBox](https://github.com/sinclairzx81/typebox) schemas; message actions are discovered via the `describeMessageTool` adapter; the `before_agent_reply` hook enables plugin-level slash commands.

Tools, hooks, and services are only registered in `full` registration mode. The channel adapter is always registered.

## commune_upload_artifact

Create a rich content artifact (HTML, Markdown, JSON, or text) in a Commune channel. The artifact renders in Commune's artifact viewer and persists in the artifact list.

### Parameters

| Parameter     | Type   | Required | Description                                   |
| ------------- | ------ | -------- | --------------------------------------------- |
| `target`      | object | Yes      | `{ channelId: string, serverId: string }`     |
| `title`       | string | Yes      | Artifact title (max 255 characters)           |
| `content`     | string | Yes      | Artifact content (max 5MB)                    |
| `contentType` | enum   | Yes      | `"html"`, `"markdown"`, `"json"`, or `"text"` |
| `summary`     | string | No       | Short summary of the artifact                 |

### Example

```json
{
  "target": { "channelId": "ch_123", "serverId": "srv_456" },
  "title": "Q1 Analysis Report",
  "content": "<h1>Q1 Results</h1><p>Revenue increased 15%...</p>",
  "contentType": "html",
  "summary": "Quarterly analysis showing 15% revenue growth"
}
```

### Response

```json
{
  "content": [
    {
      "type": "text",
      "text": "Artifact created: Q1 Analysis Report (html) — https://commune.example.com/artifacts/art_789/render"
    }
  ]
}
```

### Validation

- Title: 1-255 characters
- Content: max 5MB (checked via `TextEncoder.encode().byteLength`)
- Content type: must be one of the four valid types

---

## commune_list_artifacts

Search and list artifacts in a Commune server or channel. Supports full-text search across title and summary. Artifacts are channel-scoped when a `channelId` is provided.

### Parameters

| Parameter   | Type   | Required | Description                                                 |
| ----------- | ------ | -------- | ----------------------------------------------------------- |
| `serverId`  | string | Yes      | Server ID to search in                                      |
| `channelId` | string | No       | Channel ID to scope results (omit for server-wide)          |
| `search`    | string | No       | Full-text search query (matches title and summary)          |
| `type`      | enum   | No       | Filter by type: `html`, `markdown`, `json`, `image`, `text` |
| `limit`     | number | No       | Max results (default 10, max 100)                           |

### Example

```json
{
  "serverId": "srv_456",
  "channelId": "ch_123",
  "search": "retrospective",
  "type": "html",
  "limit": 5
}
```

### Response

```json
{
  "content": [
    {
      "type": "text",
      "text": "{\"artifacts\":[{\"id\":\"art_789\",\"title\":\"Sprint Retro\",\"type\":\"html\",\"authorId\":\"usr_abc\",\"channelId\":\"ch_123\",\"createdAt\":\"2026-03-15T...\"}],\"hasMore\":false,\"count\":1}"
    }
  ]
}
```

### Permissions

Requires `VIEW_ARTIFACTS` permission on the server (or channel if scoped). Agents with `agent:artifacts` scope also have access.

---

## commune_trigger_effect

Trigger a visual effect visible to all members in a Commune channel. Optionally send a text message before the effect.

### Parameters

| Parameter   | Type   | Required | Description                                  |
| ----------- | ------ | -------- | -------------------------------------------- |
| `serverId`  | string | Yes      | Server ID to trigger the effect on           |
| `channelId` | string | No       | Channel ID (for sending an optional message) |
| `effect`    | enum   | Yes      | Effect type (see below)                      |
| `message`   | string | No       | Text message to send before the effect       |

### Available Effects

| Effect             | Description                             |
| ------------------ | --------------------------------------- |
| `fireworks`        | Firework burst animation                |
| `confetti`         | Confetti shower                         |
| `hearts`           | Floating hearts                         |
| `sparkles`         | Sparkle particles                       |
| `thumbsUp`         | Thumbs up animation                     |
| `spaghettiMonster` | Flying spaghetti monster                |
| `whaleAndPetunias` | Whale and petunias (Hitchhiker's Guide) |
| `timeToPause`      | Time to take a break animation          |
| `sparta`           | THIS IS SPARTA!                         |
| `neversleeps`      | City that never sleeps                  |

### Example

```json
{
  "serverId": "srv_456",
  "channelId": "ch_123",
  "effect": "fireworks",
  "message": "Congratulations on shipping v2.0!"
}
```

### Rate Limiting

Effects are rate-limited to one per 5 seconds per account (client-side). The server also enforces its own rate limit.

---

## commune_play_sound

Play a sound from a server's soundboard, or upload a new sound and play it.

### Parameters

| Parameter   | Type   | Required    | Description                          |
| ----------- | ------ | ----------- | ------------------------------------ |
| `channelId` | string | Yes         | Channel ID to play the sound in      |
| `soundId`   | string | Conditional | ID of an existing soundboard sound   |
| `serverId`  | string | Conditional | Required when uploading a new sound  |
| `upload`    | object | Conditional | `{ name: string, audioUrl: string }` |

Provide either `soundId` (play existing) or `upload` (upload new), not both.

### Example: Play Existing Sound

```json
{
  "channelId": "ch_123",
  "soundId": "snd_789"
}
```

### Example: Upload and Play

```json
{
  "channelId": "ch_123",
  "serverId": "srv_456",
  "upload": {
    "name": "victory-fanfare",
    "audioUrl": "https://example.com/sounds/fanfare.mp3"
  }
}
```

### Security

- **URL validation**: `audioUrl` must use `http:` or `https:` scheme; RFC-1918, loopback, and link-local addresses are blocked
- **Content-Type check**: Response must be `audio/*`
- **Size limit**: 25MB maximum; enforced via streaming byte counter (no OOM risk)

### Playback

Sound playback is sent via WebSocket (`sound:play` event), requiring an active WebSocket connection for the account.

---

## Sending Maps via GenUI

Maps are sent as GenUI `map` blocks within component messages — no dedicated tool is needed. The agent includes a map block in its streamed or REST component payload, and Commune renders an interactive Leaflet map inline in the chat.

### Sending a Map with Markers

```typescript
// Via REST: POST /api/v1/channels/{channelId}/messages
{
  "content": "Here are nearby restaurants:",
  "components": {
    "blocks": [
      {
        "type": "map",
        "id": "restaurant-map",
        "center": [51.505, -0.09],
        "zoom": 14,
        "fitBounds": true,
        "markers": [
          {
            "id": "r1", "lat": 51.508, "lng": -0.088,
            "label": "Dishoom", "description": "Indian, 4.5 stars",
            "color": "#f59e0b", "icon": "🍛",
            "clickAction": "select-restaurant"
          },
          {
            "id": "r2", "lat": 51.503, "lng": -0.092,
            "label": "Padella", "description": "Italian, 4.7 stars",
            "color": "#10b981", "icon": "🍝",
            "clickAction": "select-restaurant"
          }
        ]
      }
    ]
  }
}
```

### Adding Routes

```typescript
// Update existing map to add a walking route
// PATCH /api/v1/messages/{messageId}
{
  "content": "Here are nearby restaurants:",
  "blockUpdates": [
    {
      "id": "restaurant-map",
      "routes": [
        {
          "id": "walk-route",
          "points": [[51.505, -0.09], [51.507, -0.089], [51.508, -0.088]],
          "color": "#1cadb3",
          "weight": 4,
          "label": "12 min walk"
        }
      ]
    }
  ]
}
```

### Handling Map Interactions

When a user clicks a marker with a `clickAction`, the agent receives a `component:interaction` event:

```typescript
// Normalized InboundMessage fields:
{
  isComponentInteraction: true,
  interactionAction: "select-restaurant",
  interactionKind: "map-click",
  interactionValues: ["r1"],          // marker ID
  interactionMessageId: "msg_123",
  mentionsAgent: true                  // always accepted
}
```

### Map Block Limits

| Constraint         | Limit     |
| ------------------ | --------- |
| Markers per map    | 50        |
| Routes per map     | 10        |
| Points per route   | 500       |
| Marker label       | 200 chars |
| Marker description | 500 chars |
| Marker/route ID    | 100 chars |
| Zoom range         | 1-20      |

---

## Plugin-Level Slash Commands (`before_agent_reply` hook)

The plugin registers a `before_agent_reply` hook that intercepts messages matching `/commune <subcommand>` before they reach the LLM. This returns synthetic replies without consuming LLM tokens.

| Command            | Response                              |
| ------------------ | ------------------------------------- |
| `/commune effects` | Lists all 10 available visual effects |
| `/commune status`  | Reports plugin connection status      |

The hook only fires in `full` registration mode and is extensible for future subcommands.

---

## Message Actions

The plugin's `actions` adapter exposes twelve message actions via `describeMessageTool()` and `handleAction()`. These are available to agents through OpenClaw's standard message tool interface.

### Discovery

The `describeMessageTool` adapter returns:

```json
{
  "actions": [
    "send",
    "reply",
    "edit",
    "delete",
    "react",
    "unreact",
    "pin",
    "unpin",
    "sendWithEffect",
    "thread-create",
    "thread-list",
    "thread-reply"
  ],
  "capabilities": ["blocks", "components", "interactive"]
}
```

`supportsAction()` validates action names against the supported set.

### Basic Actions

| Action    | Parameters                   | Description           |
| --------- | ---------------------------- | --------------------- |
| `send`    | `to`, `content`              | Send a text message   |
| `reply`   | `to`, `content`, `threadId?` | Reply to a thread     |
| `edit`    | `messageId`, `content`       | Edit a message        |
| `delete`  | `messageId`                  | Delete a message      |
| `react`   | `messageId`, `emoji`         | Add an emoji reaction |
| `unreact` | `messageId`, `emoji`         | Remove a reaction     |
| `pin`     | `messageId`                  | Pin a message         |
| `unpin`   | `messageId`                  | Unpin a message       |

### sendWithEffect

Send a message and trigger a visual effect simultaneously.

| Parameter  | Type   | Required | Description                                          |
| ---------- | ------ | -------- | ---------------------------------------------------- |
| `to`       | string | Yes      | Target (e.g. `channel:id`, `dm:userId`)              |
| `content`  | string | Yes      | Message text                                         |
| `serverId` | string | Yes      | Server ID (needed for effect broadcast)              |
| `effect`   | string | Yes      | Effect type (see commune_trigger_effect for options) |

The message is sent first via REST, then the effect is triggered via WebSocket. Effect triggering is best-effort — if it fails (cooldown, no WS connection), the message still succeeds.

### Thread Actions

| Action          | Parameters                                   | Description                  |
| --------------- | -------------------------------------------- | ---------------------------- |
| `thread-create` | `channelId`, `messageId`, `content`, `name?` | Create a thread on a message |
| `thread-list`   | `channelId`, `limit?`, `includeArchived?`    | List threads in a channel    |
| `thread-reply`  | `threadId`, `content`                        | Reply to a thread            |

**thread-list** returns a summary of threads with reply counts and last activity timestamps. Uses `GET /api/v1/channels/{channelId}/threads` (max 50 threads per request).

---

## ACP Binding Configuration

ACP (Agent Communication Protocol) bindings map specific Commune conversations to dedicated agent sessions. This is configured in the top-level `bindings[]` array in `~/.openclaw/openclaw.json`, not through agent tools.

### Configuration

```json
{
  "bindings": [
    {
      "type": "acp",
      "agentId": "coding",
      "match": {
        "channel": "commune",
        "accountId": "default",
        "peer": { "kind": "channel", "id": "CHANNEL_ID" }
      },
      "acp": {
        "mode": "persistent",
        "label": "Code Help Channel",
        "cwd": "/projects/myapp",
        "backend": "acpx"
      }
    }
  ]
}
```

### Binding Properties

| Property      | Type   | Default        | Description                                         |
| ------------- | ------ | -------------- | --------------------------------------------------- |
| `type`        | string | Required       | Must be `"acp"`                                     |
| `agentId`     | string | Required       | Agent ID that owns this binding                     |
| `match`       | object | Required       | Matching criteria (channel, accountId, peer)        |
| `acp.mode`    | enum   | `"persistent"` | `"persistent"` (long-lived) or `"oneshot"` (single) |
| `acp.label`   | string | —              | Human-readable label for the binding                |
| `acp.cwd`     | string | —              | Working directory for the ACP session               |
| `acp.backend` | string | —              | ACP runtime backend override                        |

### Peer Kinds

| Kind      | Description       | Match ID   |
| --------- | ----------------- | ---------- |
| `channel` | A Commune channel | Channel ID |
| `dm`      | A DM conversation | User ID    |
| `thread`  | A thread          | Thread ID  |

### Behavior

- ACP-bound conversations bypass `requireMention` — all messages are accepted
- Session keys use the format: `agent:{agentId}:acp:binding:commune:{accountId}:{hash16}`
- The OpenClaw core ACP runtime handles session lifecycle, turn dispatch, and delivery
- The plugin is responsible only for binding resolution and session key routing

---

## Approval System

The plugin implements the `ChannelApprovalAdapter` interface, enabling approval requests (tool execution confirmations, plugin-level gating) to render as native `ApprovalBlock` components in Commune chat. This is handled automatically by the OpenClaw SDK — no agent tool invocation is needed.

### Three-Layer Architecture

| Layer    | File                   | Purpose                                                                |
| -------- | ---------------------- | ---------------------------------------------------------------------- |
| Delivery | `approval-delivery.ts` | Routing decisions — checks if DM route is configured                   |
| Render   | `approval-render.ts`   | Builds native `ApprovalBlock` payloads for pending and resolved states |
| Native   | `approval-native.ts`   | Resolves delivery targets (origin channel, approver DMs)               |

### Pending Approval Card

When an agent requests tool execution, the SDK calls the render adapter to build a native `ApprovalBlock` block (`{ type: "approval" }`). The Commune web app's existing `ApprovalBlock` component (`apps/web/src/components/ai/ComponentBlocks/ApprovalBlock.tsx`) handles all rendering, styling, and interaction. The block includes:

- Command preview (backtick-escaped for safety)
- Agent and session identifiers
- Expiry countdown
- **Approve** and **Deny** buttons with plain action ID strings: `approval-approve`, `approval-deny` (no embedded approval IDs — the approval ID is correlated via message context by the OpenClaw SDK)

Container variants map severity to visual style: `critical` maps to `error`, `warning` maps to `warning`, and `default` maps to `info`.

### Resolved Card

After a user clicks Approve or Deny:

- Shows the decision (Approved/Denied) and who resolved it
- Timestamp of resolution
- Buttons are removed (empty elements array)
- Status updated to `approved`, `rejected`, or `expired`
- Style changes to `success` (approved) or `danger` (denied/expired)

### Approval Kinds

| Kind     | Trigger                         | Card Content                 |
| -------- | ------------------------------- | ---------------------------- |
| `exec`   | Agent requests code execution   | Command preview, severity    |
| `plugin` | Plugin requests custom approval | Title, description, severity |

### Delivery Targets

The native adapter determines where approval cards are sent:

- **Origin surface** — the channel/thread where the agent is active (extracted from `turnSourceTo`)
- **Approver DMs** — all users listed in configured server `users` arrays (deduplicated)
- When DM policy is `disabled`, only origin surface is used

### Security

- Command previews are backtick-escaped to prevent markdown injection
- Title, description, agent ID, and session key are sanitized against markdown special characters (`*`, `_`, `` ` ``, `~`, `[`, `]`)
