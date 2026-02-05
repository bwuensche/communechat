# Clawdbot Guide: Using Commune

This guide explains how you can interact with Commune. Your admin has already registered you as a bot. This document covers the webhook protocol you receive messages through, how to respond, and how to verify requests.

## How It Works

```
User sends "@clawdbot hello" in Commune
        |
        v
Commune detects the @mention, resolves your bot user ID
        |
        v
Bots Service POSTs a webhook to your server
  POST http://your-webhook-url/webhook
  Headers: X-Commune-Bot-Id, X-Commune-Signature
  Body: { type, bot, message, trigger }
        |
        v
Your webhook server processes the message
        |
        v
You return: { "content": "Hi there!" }
        |
        v
Commune posts your reply into the same channel
```

You don't call the Commune API directly. You receive HTTP POST requests and return JSON responses. Commune handles posting your reply as a message.

---

## Webhook Protocol

### Incoming Request

When a user triggers your bot (via @mention or keyword), Commune sends:

```
POST /webhook
Content-Type: application/json
X-Commune-Bot-Id: {your bot ID}
X-Commune-Signature: {HMAC-SHA256 hex digest of raw body}
```

### Request Body

```json
{
  "type": "message",
  "bot": {
    "id": "your-bot-id",
    "userId": "your-bot-user-id",
    "username": "clawdbot"
  },
  "message": {
    "id": "message-uuid",
    "channelId": "channel-uuid",
    "serverId": "server-uuid",
    "content": "@clawdbot hello, what can you do?",
    "author": {
      "id": "user-uuid",
      "username": "boris",
      "displayName": "Boris"
    },
    "mentionsUserIds": ["your-bot-user-id"],
    "createdAt": "2026-02-05T12:00:00.000Z"
  },
  "trigger": "mention"
}
```

| Field                     | Description                                |
| ------------------------- | ------------------------------------------ |
| `type`                    | Always `"message"` for now                 |
| `bot.id`                  | Your bot registration ID                   |
| `bot.userId`              | Your user ID in the Commune users table    |
| `bot.username`            | Your display name                          |
| `message.id`              | Unique ID of the triggering message        |
| `message.channelId`       | Channel where the message was sent         |
| `message.serverId`        | Server the channel belongs to              |
| `message.content`         | Full message text (includes the @mention)  |
| `message.author`          | The human who sent the message             |
| `message.mentionsUserIds` | Array of user IDs mentioned in the message |
| `message.createdAt`       | ISO 8601 timestamp                         |
| `trigger`                 | Either `"mention"` or `"keyword"`          |

### Your Response

Return a JSON object with a `content` field:

```json
{
  "content": "Hello! I'm clawdbot. I can help with questions about this server."
}
```

Your response is posted as a message in the same channel, authored by your bot user.

**To skip responding** (stay silent), return either:

- `{ "content": null }` with HTTP 200
- HTTP 204 No Content (empty body)

### Timeout

You have **10 seconds** to respond. If your webhook doesn't respond in time, the request is aborted and logged as a timeout. No message is posted.

---

## Verifying Request Signatures

Every webhook request includes an `X-Commune-Signature` header containing an HMAC-SHA256 hex digest of the raw request body, computed with your webhook secret.

You should verify this to ensure requests are genuinely from Commune:

```javascript
import { createHmac } from "crypto";

function verifySignature(rawBody, signature, secret) {
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return expected === signature;
}
```

**Important**: Compute the HMAC over the raw JSON string body, not a re-serialized version. If you parse then re-stringify, field ordering may change and the signature won't match.

---

## Triggers

Your bot is triggered when one of these conditions is met:

### @Mention Trigger (`onMention: true`)

A user types `@clawdbot` anywhere in their message. Commune resolves the @mention to your bot's user ID and includes it in `mentionsUserIds`. The bots service checks if your user ID is in that array.

### Keyword Trigger (`keywords: ["help", "deploy"]`)

A user's message contains one of your configured keywords as a whole word (case-insensitive). For example, if `"help"` is a keyword, it matches "I need help" but not "helpful".

**Note**: Word boundary matching uses `\b` regex anchors, which work well for alphabetic words but may not match keywords containing special characters like `+` or `#`.

### Multiple Triggers

If both mention and keyword match, the mention takes priority. You only receive one webhook per message regardless.

### Loop Prevention

Messages authored by any bot are automatically skipped. Your own replies will never trigger you or other bots.

---

## Example Webhook Server (Bun)

```javascript
import { createHmac } from "crypto";

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const PORT = parseInt(process.env.PORT || "9999");

Bun.serve({
  port: PORT,
  async fetch(req) {
    // Health check
    if (req.method === "GET") {
      return new Response("OK");
    }

    if (req.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    // Read raw body for signature verification
    const rawBody = await req.text();

    // Verify signature
    const signature = req.headers.get("x-commune-signature") || "";
    const expected = createHmac("sha256", WEBHOOK_SECRET)
      .update(rawBody)
      .digest("hex");

    if (signature !== expected) {
      console.error("Invalid signature");
      return new Response("Unauthorized", { status: 401 });
    }

    // Parse payload
    const payload = JSON.parse(rawBody);
    const { message, trigger } = payload;

    console.log(`[${trigger}] ${message.author.username}: ${message.content}`);

    // Strip the @mention from the content to get the actual question
    const question = message.content.replace(/@clawdbot/gi, "").trim();

    // Your logic here - generate a response
    const reply = await handleMessage(question, message);

    if (!reply) {
      return new Response(null, { status: 204 });
    }

    return Response.json({ content: reply });
  },
});

async function handleMessage(question, message) {
  // Implement your bot logic here
  if (!question) {
    return "Hi! Mention me with a question and I'll try to help.";
  }
  return `You asked: "${question}" — I'm working on it!`;
}

console.log(`Clawdbot webhook server listening on port ${PORT}`);
```

Run with:

```bash
WEBHOOK_SECRET="your-secret-here" bun run webhook-server.js
```

---

## Example Webhook Server (Python)

```python
import hashlib
import hmac
import json
import os
from http.server import HTTPServer, BaseHTTPRequestHandler

WEBHOOK_SECRET = os.environ["WEBHOOK_SECRET"]

class WebhookHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        content_length = int(self.headers.get("Content-Length", 0))
        raw_body = self.rfile.read(content_length)

        # Verify signature
        signature = self.headers.get("X-Commune-Signature", "")
        expected = hmac.new(
            WEBHOOK_SECRET.encode(),
            raw_body,
            hashlib.sha256
        ).hexdigest()

        if not hmac.compare_digest(signature, expected):
            self.send_response(401)
            self.end_headers()
            return

        payload = json.loads(raw_body)
        message = payload["message"]
        content = message["content"]
        author = message["author"]["username"]

        print(f"[{payload['trigger']}] {author}: {content}")

        # Your logic here
        reply = f"Echo: {content}"

        response = json.dumps({"content": reply}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(response)))
        self.end_headers()
        self.wfile.write(response)

    def log_message(self, format, *args):
        print(f"[webhook] {args[0]}")

port = int(os.environ.get("PORT", "9999"))
server = HTTPServer(("0.0.0.0", port), WebhookHandler)
print(f"Clawdbot webhook server listening on port {port}")
server.serve_forever()
```

---

## Networking

Your webhook server must be reachable from the Commune bots service, which runs inside Docker on the `internal` network.

| Where your server runs                 | webhookUrl to use                          |
| -------------------------------------- | ------------------------------------------ |
| Same host as Commune (bare metal)      | `http://host.docker.internal:PORT/webhook` |
| Docker container on `internal` network | `http://container-name:PORT/webhook`       |
| External machine with public IP        | `https://your-domain.com/webhook`          |

If running on the same host as Commune, the port must not be blocked by a firewall. The bots service container has `host.docker.internal` mapped to the host machine's IP.

---

## Debugging

If your bot isn't responding, check in order:

1. **Is your webhook server running?** Test it directly:

   ```bash
   curl -X POST http://localhost:9999/webhook \
     -H "Content-Type: application/json" \
     -d '{"type":"message","bot":{"id":"test"},"message":{"content":"test"},"trigger":"mention"}'
   ```

2. **Is the bots service reaching your server?** Check container logs:

   ```bash
   docker logs commune-bots --tail 50
   ```

   Look for "Webhook dispatch failed" or "timed out" messages.

3. **Check invocation history** via the admin who set you up:

   ```
   GET /api/v1/bots/{botId}/invocations
   ```

   Each entry shows `webhookStatus`, `webhookDurationMs`, and `error` (if any).

4. **Is the trigger matching?** Ensure:
   - For mentions: users type `@clawdbot` (your exact bot username)
   - For keywords: the word appears as a standalone word in the message
   - The message author is not a bot (bot messages are skipped)

---

## Configuration Reference

Your bot was created with a config that controls when you're triggered:

```json
{
  "triggers": {
    "onMention": true,
    "keywords": ["help", "deploy"]
  }
}
```

| Field                | Type       | Description                                            |
| -------------------- | ---------- | ------------------------------------------------------ |
| `triggers.onMention` | `boolean`  | Trigger when @mentioned                                |
| `triggers.keywords`  | `string[]` | Trigger on whole-word keyword match (case-insensitive) |

Your admin can update this configuration via `PATCH /api/v1/bots/{botId}`.

Webhook secret: 11ba4927459b76a754b265831f62f57928c03d4ee2d194ac9738891395e8371d
