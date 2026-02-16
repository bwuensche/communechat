# Concept: GenUI Component System

## Overview

GenUI is the structured UI block system for chat messages. Bots and agents attach a `ComponentMessage` to messages containing typed blocks (text, actions, tables, code, etc.) that the frontend renders as interactive UI. User interactions (button clicks, select changes, modal submissions) are relayed back via WebSocket.

## When to Use

- When a bot/agent needs to display structured data (tables, code blocks, form inputs)
- When a bot/agent needs interactive controls (buttons for confirmations, selects for choices)
- When a bot/agent needs multi-step workflows (modal forms triggered by buttons)
- When message content needs visual emphasis (container variants: info, warning, success, error)
- When stream finalization should attach rich output (e.g., tool call results after LLM streaming)

## How It Works

### Data Flow

```
Bot/Agent                     Chat Service                   Frontend
    │                              │                            │
    ├── POST /messages ──────────► │                            │
    │   { content, components }    │                            │
    │                              ├── validate components      │
    │                              ├── INSERT into messages      │
    │                              ├── publish to Redis ────────►│
    │                              │                            ├── render ComponentRenderer
    │                              │                            │
    │                              │   ◄── WS component:interaction
    │                              │       { action, kind, values }
    │                              ├── publish to Redis ────────►│
    │   ◄── webhook/event ────────┤                            │
    │                              │                            │
```

### Component Structure

Every `ComponentMessage` has a `blocks` array (max 20) and optional `container` styling and `modal` definition:

```typescript
// Sent by bot in message body
{
  components: {
    container: { accentColor: "#1cadb3", variant: "info" },
    blocks: [
      { type: "text", text: "**Deploy Summary**" },
      { type: "table", headers: ["Service", "Status"], rows: [["api", "✅"], ["web", "✅"]] },
      { type: "actions", elements: [
        { type: "button", action: "deploy-prod", label: "Deploy to Prod", style: "success" },
        { type: "button", action: "open-config", label: "Configure", style: "secondary" },
      ]},
    ],
    modal: {
      title: "Deploy Configuration",
      triggerAction: "open-config",
      fields: [
        { name: "env", label: "Environment", type: "select", options: [
          { label: "Staging", value: "staging" },
          { label: "Production", value: "production" },
        ]},
        { name: "notes", label: "Deploy Notes", type: "textarea", placeholder: "Optional notes..." },
      ],
    },
  }
}
```

### Interaction Events

When a user clicks a button or changes a select, a `component:interaction` WebSocket event is sent:

```typescript
// Button click → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "deploy-prod", kind: "button" }

// Select change → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "env-select", kind: "select", values: ["production"] }

// Modal submit → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "open-config", kind: "modal-submit",
  fields: { env: "staging", notes: "hotfix" } }
```

The interaction flows through: **Gateway WS handler → Chat Service → Redis pub/sub → all connected clients**. The bot receives the interaction via its WebSocket connection or webhook and can respond (e.g., update the message with new components).

### Modal System

Modals are defined in the `modal` field of `ComponentMessage`. A button whose `action` matches `modal.triggerAction` opens the modal overlay instead of sending a direct interaction. The modal renders form fields and sends `kind: "modal-submit"` with the field values on submit.

Modal state is purely ephemeral (React `useState`) — opening/closing is client-side only.

### Validation

Components are validated at the Chat Service route level before persistence. Key limits:

| Constraint                | Limit                        |
| ------------------------- | ---------------------------- |
| Blocks per message        | 20                           |
| Action elements per block | 10                           |
| Select options            | 25                           |
| Text length               | 4,000 chars                  |
| Code length               | 8,000 chars                  |
| Action ID                 | 1–100 chars, `[a-zA-Z0-9_-]` |
| Modal fields              | 10                           |

### Frontend Component Tree

```
MessageItem
  └── ComponentRenderer          # Container styling, block dispatch
       ├── TextBlock             # Renders via ChatMarkdown
       ├── SectionBlock          # Text + fields grid + accessory
       ├── ActionsBlock          # Horizontal row of:
       │    ├── ButtonElement    # Styled button, modal trigger
       │    └── SelectElement    # Dropdown select
       ├── MediaGallery          # Image grid
       ├── SeparatorBlock        # <hr> with spacing
       ├── CodeBlock             # Syntax-highlighted code
       ├── TableBlock            # HTML table, optional striping
       └── ModalOverlay          # Full-screen dialog with form fields
```

## Example Usage

### Bot Sending a Component Message (REST)

```typescript
await fetch("/api/v1/channels/{channelId}/messages", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    content: "Build completed successfully",
    components: {
      container: { variant: "success" },
      blocks: [
        { type: "text", text: "All 42 tests passed" },
        {
          type: "actions",
          elements: [
            { type: "button", action: "view-logs", label: "View Logs" },
            {
              type: "button",
              action: "deploy",
              label: "Deploy",
              style: "success",
            },
          ],
        },
      ],
    },
  }),
});
```

### Attaching Components After Streaming

```typescript
// Stream text content first...
await fetch(`/api/v1/messages/stream/${streamId}/end`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    components: {
      blocks: [
        {
          type: "code",
          language: "json",
          code: JSON.stringify(result, null, 2),
        },
        {
          type: "actions",
          elements: [
            {
              type: "button",
              action: "retry",
              label: "Retry",
              style: "secondary",
            },
          ],
        },
      ],
    },
  }),
});
```

## Related

- [ADR-010: JSONB Storage for Component Messages](../adr/010-genui-jsonb-components.md)
- [F044: GenUI Component Messages](../features/f044-genui-component-messages.md)
- [F037: Message Streaming API](../features/f037-message-streaming.md) — stream finalization with components
- [F024a: Bot Framework](../features/f024a-bot-framework.md) — primary consumer of component messages
- [Concept: WebSocket Lifecycle](websocket-lifecycle.md) — interaction event routing
