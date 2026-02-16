# Feature: GenUI Component Messages

**ID**: F044 | **Status**: ✅ Done | **Priority**: P1 | **Size**: L

## What

Messages can contain structured interactive UI blocks (buttons, selects, tables, code, media galleries, modals) alongside or instead of plain text. Bots and agents send rich interactive content via a `components` JSONB field on messages. Users interact with these components via WebSocket, and interactions are relayed back to the bot/agent.

## Why

- Bots/agents currently can only send plain text — no structured data, no interactivity
- Common bot patterns (confirmations, multi-step workflows, data tables, code output) need richer UI
- Slack's Block Kit and Discord's message components prove this model works at scale
- Commune's agent ecosystem (OpenClaw, custom bots) needs first-class structured output

## Acceptance Criteria

- [x] Messages can include an optional `components` JSONB field with structured blocks
- [x] Supported block types: text, section, actions, media-gallery, separator, code, table
- [x] Action elements: button (4 style variants) and select (dropdown with options)
- [x] Container styling: accent color (left border) and variant backgrounds (info, warning, success, error)
- [x] Modal system: button triggers modal overlay with form fields (text, textarea, select, toggle)
- [x] Modal submit sends `component:interaction` with `kind: "modal-submit"` and field values
- [x] Button/select interactions sent via WebSocket `component:interaction` event
- [x] Interactions relayed through Chat Service → Redis pub/sub → all connected clients
- [x] Stream finalization (`POST /messages/stream/:streamId/end`) can attach components
- [x] Message create and update endpoints accept optional `components` field
- [x] Server-side validation: max 20 blocks, max 10 action elements, max 25 select options, etc.
- [x] Frontend renders all block types with design system tokens (no hardcoded styles)
- [x] Existing messages without components render exactly as before (backward compatible)

## Technical Approach

### Architecture

Components use a JSONB storage pattern (matching `link_previews`) — no separate tables or normalization. The component structure is validated server-side before persistence and rendered client-side via a modular React component tree.

Interactions flow: **User click → WebSocket → Gateway → Chat Service → Redis pub/sub → all clients**. This reuses the existing event broadcast infrastructure without new transport mechanisms.

### Components Affected

| Component      | Change | Details                                                              |
| -------------- | ------ | -------------------------------------------------------------------- |
| packages/types | New    | `components/index.ts` — all GenUI type definitions                   |
| packages/db    | Modify | Migration 0023 — `components jsonb` column on messages               |
| services/chat  | New    | `component-validation.ts` — server-side validation                   |
| services/chat  | Modify | pubsub, message-service, stream-service, routes — components support |
| apps/gateway   | New    | `component-handlers.ts` — WS interaction handler                     |
| apps/gateway   | Modify | chat-client, routes, ws-validation, websocket-handler, pubsub        |
| apps/web       | New    | 15 ComponentBlocks files — full rendering pipeline                   |
| apps/web       | Modify | messages store (interaction action, streaming end), MessageItem      |

### Interface Contract

```typescript
// ComponentMessage (stored as JSONB on messages)
interface ComponentMessage {
  text?: string;                    // fallback text for notifications/search
  container?: {
    accentColor?: string;           // hex color for left border
    variant?: "default" | "info" | "warning" | "success" | "error";
  };
  blocks: ComponentBlock[];         // max 20
  modal?: ModalSpec;                // optional modal definition
}

// Block types
type ComponentBlock =
  | { type: "text"; text: string }
  | { type: "section"; text?: string; fields?: string[]; accessory?: SectionAccessory }
  | { type: "actions"; elements: ActionElement[] }
  | { type: "media-gallery"; items: MediaItem[] }
  | { type: "separator"; spacing?: "small" | "large"; divider?: boolean }
  | { type: "code"; language?: string; code: string }
  | { type: "table"; headers: string[]; rows: string[][]; striped?: boolean }

// REST API additions
POST   /channels/:id/messages         → Message   // Body now accepts optional `components`
PATCH  /messages/:id                  → Message   // Body now accepts optional `components`
POST   /messages/stream/:id/end       → Message   // Body now accepts optional `components`

// WebSocket (Client → Server)
"component:interaction": {
  messageId: string;
  channelId: string;
  action: string;                    // action ID from button/select
  kind: "button" | "select" | "modal-submit";
  values?: string[];                 // for select
  fields?: Record<string, string>;   // for modal-submit
}

// WebSocket (Server → Client)
"component:interaction": {
  type: "component:interaction";
  messageId: string;
  channelId: string;
  userId: string;
  username: string;
  action: string;
  kind: "button" | "select" | "modal-submit";
  values?: string[];
  fields?: Record<string, string>;
}
```

### Data Changes

**Migration 0023** (`0023_add_message_components.sql`):

```sql
ALTER TABLE messages ADD COLUMN components jsonb;
```

Additive only. `NULL` = no components (default for all existing messages). No new tables, no new indexes (JSONB querying not needed — components are always read as part of the full message).

### Validation Rules

Enforced at the Chat Service route level before DB persistence:

| Rule                       | Limit                                           |
| -------------------------- | ----------------------------------------------- |
| Blocks per message         | 20                                              |
| Elements per actions block | 10                                              |
| Options per select         | 25                                              |
| Text block length          | 4,000 chars                                     |
| Code block length          | 8,000 chars                                     |
| Action ID                  | 1–100 chars, alphanumeric + hyphens/underscores |
| Modal fields               | 10                                              |
| Section fields             | 10                                              |
| Accent color               | Valid hex (#RRGGBB)                             |
| Container variant          | default, info, warning, success, error          |

### Frontend Rendering

Component blocks are rendered after message content, before link previews in MessageItem. The `ComponentRenderer` dispatches blocks to specialized components:

- **TextBlock**: Renders via existing ChatMarkdown
- **SectionBlock**: Text + fields grid + optional accessory (thumbnail/button)
- **ActionsBlock**: Horizontal flex row of buttons and selects
- **ButtonElement**: Styled button with primary/secondary/success/danger variants; triggers modal if `action === modal.triggerAction`
- **SelectElement**: Dropdown select, onChange fires interaction
- **MediaGallery**: Grid of images
- **SeparatorBlock**: `<hr>` with spacing variants
- **CodeBlock**: Syntax-highlighted code
- **TableBlock**: HTML table with optional striped rows
- **ModalOverlay**: Full-screen dialog with form fields, focus trap, keyboard handling

All styles use CSS modules with design system tokens (`var(--color-*)`, `var(--space-*)`, etc.).

## Test Cases

| Scenario                   | Given                                       | When                          | Then                                                     |
| -------------------------- | ------------------------------------------- | ----------------------------- | -------------------------------------------------------- |
| Create with components     | Bot sends message                           | POST with `components` field  | Message stored with components, rendered in UI           |
| Update with components     | Existing message                            | PATCH with `components` field | Components replaced, UI updates                          |
| Stream end with components | Active stream                               | POST end with `components`    | Final message has components                             |
| Button click               | User sees button                            | Clicks button                 | `component:interaction` sent via WS, broadcast to all    |
| Select change              | User sees select                            | Selects option                | Interaction with `kind: "select"` and `values` sent      |
| Modal trigger              | Button action matches `modal.triggerAction` | Clicks button                 | Modal overlay opens instead of direct interaction        |
| Modal submit               | Modal open with form                        | Fills form, clicks Submit     | Interaction with `kind: "modal-submit"` and field values |
| Modal cancel               | Modal open                                  | Clicks Cancel or Escape       | Modal closes, no event sent                              |
| Validation error           | Bot sends > 20 blocks                       | POST message                  | 400 error with validation details                        |
| No components              | Existing plain text message                 | Loaded in UI                  | Renders exactly as before                                |
| Container styling          | Message with accentColor                    | Rendered                      | Left border in specified color                           |
| Variant background         | Message with variant: "warning"             | Rendered                      | Warning background tint                                  |

## Implementation Notes

### JSONB Storage Pattern

Matches the existing `link_previews` JSONB column pattern. No schema migration needed beyond a single `ALTER TABLE ADD COLUMN`. The full component tree is stored as a single JSON document — no normalization, no joins. This trades query flexibility for simplicity and read performance.

### Interaction Routing

Interactions are proxied through the Chat Service (not handled in the Gateway alone) so the chat service can look up the message's `serverId` for Redis pub/sub routing. The flow: Gateway WS handler → `component-handlers.ts` → `chatClient.sendComponentInteraction()` → Chat Service route → `publishComponentInteraction()` → Redis → all clients.

### Modal State

Modal state is entirely ephemeral (React `useState`) — it's per-user, per-session, and not persisted anywhere. Opening a modal is a pure client-side action; only the submit/cancel has server-side effects.

## Files Created/Modified

**New Files:**

- `packages/types/src/components/index.ts` — All component type definitions
- `packages/db/migrations/0023_add_message_components.sql` — JSONB column migration
- `services/chat/src/lib/component-validation.ts` — Server-side validation
- `apps/gateway/src/ws/component-handlers.ts` — WS interaction handler
- `apps/web/src/components/ComponentBlocks/` — 15 files (renderer, blocks, elements, modal, styles)

**Modified Files:**

- `packages/types/src/index.ts` — Barrel export
- `packages/types/src/entities/index.ts` — `components` field on Message
- `packages/types/src/events/index.ts` — Interaction event types
- `packages/db/src/schema.ts` — Components column
- `packages/db/migrations/meta/_journal.json` — Journal entry
- `services/chat/src/lib/pubsub.ts` — Event types + publish functions
- `services/chat/src/services/message-service.ts` — Create/update with components
- `services/chat/src/services/stream-service.ts` — End stream with components
- `services/chat/src/routes/message-routes.ts` — Routes + component-interaction endpoint
- `apps/gateway/src/lib/chat-client.ts` — Proxy functions
- `apps/gateway/src/lib/pubsub.ts` — RedisMessageEvent types
- `apps/gateway/src/routes/message-routes.ts` — Pass components through
- `apps/gateway/src/routes/message-stream-routes.ts` — End-stream with components
- `apps/gateway/src/ws/ws-validation.ts` — Zod schema for interaction
- `apps/gateway/src/ws/websocket-handler.ts` — Switch case
- `apps/web/src/stores/messages.ts` — Interaction action, streaming end handler
- `apps/web/src/components/MessageItem/MessageItem.tsx` — Render integration

## Dependencies

- **Requires**: F004 (Real-time Messaging), F024a (Bot Framework), F037 (Message Streaming — for stream finalization with components)
- **Enables**: Bot workflow UIs, agent tool-call result displays, interactive dashboards, form-based bot configuration

## v1 Scope Boundaries

**Included:** All 7 block types, buttons, selects, modals, container styling, stream finalization, full frontend rendering
**Not included (v2):** multiSelect on select elements, spoiler on media items, component-level permissions, component update animations, DM component messages
