---
name: commune
description: "Commune ops via the message tool (channel=commune) and dedicated Commune tools for artifacts, effects, and sounds."
metadata:
  {
    "openclaw":
      { "emoji": "🏠", "requires": { "config": ["channels.commune"] } },
  }
allowed-tools:
  [
    "message",
    "commune_upload_artifact",
    "commune_list_artifacts",
    "commune_trigger_effect",
    "commune_play_sound",
  ]
---

# Commune

Use the `message` tool with `channel: "commune"` for messaging, plus three dedicated tools for Commune-specific features.

## Musts

- Always: `channel: "commune"` for message tool actions.
- Targets use prefixed format: `channel:<id>`, `dm:<userId>`, `thread:<threadId>`.
- Bare UUIDs are treated as channel IDs.
- Multi-account: optional `accountId` (defaults to first connected account).
- Effects are rate-limited: one per 5 seconds per account.
- Artifact content max 5MB, title max 255 characters.
- Audio uploads max 25MB, must be `audio/*` MIME type.

## Targets

- Channel messages: `to: "channel:<channelId>"`
- Direct messages: `to: "dm:<userId>"`
- Thread replies: `to: "thread:<threadId>"`
- Message-specific actions: `channelId` + `messageId`

## Message Tool Actions

Supported actions via the `message` tool: `send`, `reply`, `edit`, `delete`, `react`, `unreact`, `pin`, `unpin`, `sendWithEffect`, `thread-create`, `thread-list`, `thread-reply`.

### Send a message

```json
{
  "action": "send",
  "channel": "commune",
  "to": "channel:ch_abc123",
  "message": "Hello from OpenClaw"
}
```

### Send with media

```json
{
  "action": "send",
  "channel": "commune",
  "to": "channel:ch_abc123",
  "message": "see attachment",
  "media": "file:///tmp/report.pdf"
}
```

### Reply in a thread

```json
{
  "action": "reply",
  "channel": "commune",
  "to": "thread:thr_def456",
  "message": "Thread reply here",
  "threadId": "thr_def456"
}
```

### React to a message

```json
{
  "action": "react",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789",
  "emoji": "✅"
}
```

### Remove a reaction

```json
{
  "action": "unreact",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789",
  "emoji": "✅"
}
```

### Edit a message

```json
{
  "action": "edit",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789",
  "message": "corrected text"
}
```

### Delete a message

```json
{
  "action": "delete",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789"
}
```

### Pin / Unpin

```json
{
  "action": "pin",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789"
}
```

```json
{
  "action": "unpin",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789"
}
```

### Send with visual effect

```json
{
  "action": "sendWithEffect",
  "channel": "commune",
  "to": "channel:ch_abc123",
  "message": "We shipped v2.0!",
  "serverId": "srv_xyz",
  "effect": "fireworks"
}
```

Sends the message and triggers a server-wide visual effect simultaneously. The `serverId` and `effect` params are required for the effect to fire. See the `commune_trigger_effect` tool for the list of available effects. The effect is best-effort — if it fails, the message still sends.

### Create a thread

```json
{
  "action": "thread-create",
  "channel": "commune",
  "channelId": "ch_abc123",
  "messageId": "msg_789",
  "message": "Starting a discussion on this.",
  "name": "Design review"
}
```

Creates a new thread on an existing message. Returns the new `threadId`. The `name` parameter is optional.

### List threads in a channel

```json
{
  "action": "thread-list",
  "channel": "commune",
  "channelId": "ch_abc123",
  "limit": 10,
  "includeArchived": false
}
```

Lists threads in a channel. Returns thread IDs, reply counts, and last activity timestamps.

### Reply to a thread

```json
{
  "action": "thread-reply",
  "channel": "commune",
  "threadId": "thr_def456",
  "message": "Here are my thoughts on this..."
}
```

Replies to an existing thread by thread ID.

## Dedicated Commune Tools

### `commune_upload_artifact` — Create a rich artifact

Upload HTML, Markdown, JSON, or plain text to Commune's artifact viewer. Artifacts render in a dedicated viewer pane and persist in an artifact list.

```json
{
  "target": {
    "channelId": "ch_abc123",
    "serverId": "srv_xyz"
  },
  "title": "Sprint Retrospective",
  "content": "<h1>Sprint 42</h1><p>Shipped 12 features...</p>",
  "contentType": "html",
  "summary": "Sprint 42 retrospective notes"
}
```

**Parameters:**

| Param              | Required | Values                              |
| ------------------ | -------- | ----------------------------------- |
| `target.channelId` | yes      | Channel to announce the artifact in |
| `target.serverId`  | yes      | Server the channel belongs to       |
| `title`            | yes      | Display title (max 255 chars)       |
| `content`          | yes      | Full content body (max 5MB)         |
| `contentType`      | yes      | `html`, `markdown`, `json`, `text`  |
| `summary`          | no       | Short description                   |

Returns the artifact ID and render URL on success.

### `commune_list_artifacts` — Search and list artifacts

Search and list artifacts in a server or channel. Supports full-text search across title and summary. Artifacts are channel-scoped.

```json
{
  "serverId": "srv_xyz",
  "channelId": "ch_abc123",
  "search": "sprint retrospective",
  "type": "html",
  "limit": 10
}
```

**Parameters:**

| Param       | Required | Values                                                      |
| ----------- | -------- | ----------------------------------------------------------- |
| `serverId`  | yes      | Server to search in                                         |
| `channelId` | no       | Channel to scope results (omit for all server artifacts)    |
| `search`    | no       | Full-text search query (matches title and summary)          |
| `type`      | no       | Filter by type: `html`, `markdown`, `json`, `image`, `text` |
| `limit`     | no       | Max results (default 10, max 100)                           |

Returns artifact summaries (id, title, type, authorId, channelId, createdAt) and a `hasMore` flag.

**Permissions:** Requires `VIEW_ARTIFACTS` permission or `agent:artifacts` scope.

### `commune_trigger_effect` — Trigger a visual effect

Broadcast a visual effect to all connected members of a server. Optionally send a text message in a channel before the effect fires.

```json
{
  "serverId": "srv_xyz",
  "channelId": "ch_abc123",
  "effect": "fireworks",
  "message": "We shipped v2.0!"
}
```

**Parameters:**

| Param       | Required | Values                                  |
| ----------- | -------- | --------------------------------------- |
| `serverId`  | yes      | Server to broadcast the effect to       |
| `channelId` | no       | Channel to send the optional message in |
| `effect`    | yes      | See effect list below                   |
| `message`   | no       | Text message sent before the effect     |

**Available effects:** `fireworks`, `confetti`, `hearts`, `sparkles`, `thumbsUp`, `spaghettiMonster`, `whaleAndPetunias`, `timeToPause`, `sparta`, `neversleeps`

Rate limit: one effect per 5 seconds per account (client-side cooldown).

### `commune_play_sound` — Play or upload a sound

Play an existing sound from the server soundboard by ID, or upload a new audio file from a URL and play it.

**Play existing:**

```json
{
  "channelId": "ch_abc123",
  "soundId": "snd_existing"
}
```

**Upload and play:**

```json
{
  "channelId": "ch_abc123",
  "serverId": "srv_xyz",
  "upload": {
    "name": "victory-fanfare",
    "audioUrl": "https://example.com/sounds/fanfare.mp3"
  }
}
```

**Parameters:**

| Param             | Required         | Notes                                                                   |
| ----------------- | ---------------- | ----------------------------------------------------------------------- |
| `channelId`       | yes              | Channel to play the sound in                                            |
| `soundId`         | if not uploading | ID of existing soundboard sound                                         |
| `serverId`        | if uploading     | Server to upload the sound to                                           |
| `upload.name`     | if uploading     | Name for the new sound                                                  |
| `upload.audioUrl` | if uploading     | URL to fetch audio from (http/https only, max 25MB, audio/\* MIME only) |

Provide `soundId` or `upload`, not both.

## GenUI Component Blocks (Streaming)

When streaming via SSE (`enableGenui: true`), agents can send structured UI blocks as part of messages. Blocks are sent via `pushComponent()` with `block:add` events during a stream, or attached to a static message via the `components` field.

### Available Block Types

| Type            | Purpose                                          |
| --------------- | ------------------------------------------------ |
| `text`          | Markdown text                                    |
| `section`       | Text + optional fields + accessory               |
| `actions`       | Buttons, selects, text inputs, checkboxes        |
| `code`          | Syntax-highlighted code block                    |
| `table`         | Tabular data with headers                        |
| `card`          | Title, subtitle, body, thumbnail, footer actions |
| `list`          | Ordered/unordered list with icons + descriptions |
| `progress`      | Progress bar with label and status               |
| `alert`         | Info/warning/success/error banner                |
| `badge-group`   | Colored badge chips                              |
| `accordion`     | Collapsible sections                             |
| `svg`           | SVG graphics, diagrams, animations               |
| `separator`     | Visual divider                                   |
| `media-gallery` | Image gallery                                    |

### SVG Blocks

SVG blocks let agents render diagrams, data visualizations, status dashboards, and animated graphics directly in chat. LLMs generate SVG natively — no extra dependencies needed.

```json
{
  "type": "svg",
  "content": "<svg viewBox='0 0 400 200'>...</svg>",
  "viewBox": "0 0 400 200",
  "width": "100%",
  "maxHeight": "500px",
  "animationBehavior": "autoplay",
  "alt": "System architecture diagram"
}
```

**Fields:**

| Field               | Required | Description                                     |
| ------------------- | -------- | ----------------------------------------------- |
| `content`           | Yes      | SVG markup (max 50,000 chars)                   |
| `viewBox`           | No       | Override viewBox (e.g. `"0 0 400 300"`)         |
| `width`             | No       | CSS width (default `"100%"`)                    |
| `maxHeight`         | No       | CSS max-height (default `"500px"`)              |
| `animationBehavior` | No       | `"autoplay"`, `"reduced-motion"`, or `"paused"` |
| `alt`               | No       | Accessibility description (max 500 chars)       |

**SVG capabilities:**

- Full SVG shape primitives (rect, circle, path, polygon, etc.)
- CSS animations via `<style>` with `@keyframes`
- SMIL animations (`<animate>`, `<animateTransform>`, `<animateMotion>`)
- Gradients, patterns, filters, clipping, masking
- Text with font styling
- Internal `#fragment` references (`<use href="#id"/>`)

**Limitations (sanitized away):**

- No `<script>`, `<foreignObject>`, `<image>`, `<feImage>` elements
- No `on*` event handlers
- No external URLs in `href` (only `#fragment` refs allowed)
- `@import` and other dangerous CSS patterns stripped from `<style>`

### Streaming SVG Example

```typescript
// Start stream
const handle = await runtime.streaming.startSSE({ target, account });

// Stream an SVG block progressively
handle.pushComponent({
  type: "block:add",
  data: {
    type: "svg",
    content:
      "<svg viewBox='0 0 200 200'><circle cx='100' cy='100' r='80' fill='#3b82f6'/></svg>",
    alt: "Blue circle",
  },
});

// End stream
await handle.end();
```

### Static SVG in Message

```json
{
  "action": "send",
  "channel": "commune",
  "to": "channel:ch_abc123",
  "message": "Here's the architecture diagram:",
  "components": {
    "blocks": [
      {
        "type": "svg",
        "content": "<svg viewBox='0 0 400 300'>...</svg>",
        "alt": "Architecture overview"
      }
    ]
  }
}
```

## Writing Style (Commune)

- Conversational, friendly tone.
- Commune supports full Markdown in messages.
- For long-form content (reports, documentation, code), prefer `commune_upload_artifact` over long messages.
- For diagrams, charts, and data visualizations, prefer SVG blocks over artifacts — they render inline in chat.
- Use effects sparingly for celebrations and milestones.
