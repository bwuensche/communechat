# Agent Tools

The Commune plugin registers four agent tools that the OpenClaw LLM can call during conversations. All tools use [TypeBox](https://github.com/sinclairzx81/typebox) schemas for parameter validation.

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
