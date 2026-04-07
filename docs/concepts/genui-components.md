# Concept: GenUI Component System

## Overview

GenUI is the structured UI block system for chat messages. Agents attach a `ComponentMessage` to messages containing typed blocks (text, actions, tables, code, etc.) that the frontend renders as interactive UI. User interactions (button clicks, select changes, text input, checkbox toggles, modal submissions) are relayed back via WebSocket.

## When to Use

- When an agent needs to display structured data (tables, code blocks, form inputs)
- When an agent needs interactive controls (buttons for confirmations, selects for choices)
- When an agent needs multi-step workflows (modal forms triggered by buttons)
- When message content needs visual emphasis (container variants: info, warning, success, error)
- When streaming structured UI progressively (SSE/NDJSON mode with block-level deltas)
- When stream finalization should attach rich output (e.g., tool call results after LLM streaming)

## How It Works

### Data Flow

There are two delivery modes for GenUI components:

**Mode A: REST (static attachment)** — Components are sent as part of a message or attached at stream end:

```
Agent                         Chat Service                   Frontend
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

**Mode B: SSE/NDJSON (progressive streaming)** — Components stream block-by-block via a single duplex connection:

```
Agent (NDJSON writer)          Gateway (SSE processor)         Frontend
    │                              │                            │
    ├── stream:start ────────────► │                            │
    │   ◄── SSE stream:started ── │ (streamId, messageId)      │
    │                              │                            │
    ├── component:start ─────────► │                            │
    │                              ├── WS streaming:component  ►│
    │                              │                            ├── render skeleton
    ├── block:add ───────────────► │                            │
    │                              ├── WS streaming:block ─────►│
    │                              │                            ├── render block
    ├── block:delta ─────────────► │                            │
    │                              ├── WS streaming:block ─────►│
    │                              │                            ├── update block content
    ├── block:end ───────────────► │                            │
    │                              ├── WS streaming:block ─────►│
    │                              │                            ├── finalize block
    ├── component:end ───────────► │                            │
    │                              ├── finalize component       │
    ├── stream:end ──────────────► │                            │
    │                              ├── INSERT final message ────►│
    │                              │                            ├── replace skeleton with final
```

SSE mode enables progressive rendering — the frontend shows a skeleton placeholder when `component:start` arrives, fills in blocks as `block:add`/`block:delta` events stream in, and finalizes on `component:end`. This gives users immediate visual feedback during long-running agent responses.

### Component Structure

Every `ComponentMessage` has a `blocks` array (max 20) and optional `container` styling, `agentIdentity`, and `modal` definition:

```typescript
// Sent by agent in message body
{
  components: {
    container: { accentColor: "#1cadb3", variant: "info" },
    agentIdentity: { agentId: "bot-123", displayName: "DeployBot", colorIndex: 2 },
    blocks: [
      { type: "text", text: "**Deploy Summary**" },
      { type: "table", headers: ["Service", "Status"], rows: [["api", "✅"], ["web", "✅"]] },
      { type: "actions", elements: [
        { type: "button", action: "deploy-prod", label: "Deploy to Prod", style: "success", trustCue: "This will deploy to production" },
        { type: "button", action: "open-config", label: "Configure", style: "secondary" },
        { type: "text-input", action: "deploy-notes", placeholder: "Add deploy notes..." },
        { type: "checkbox", action: "notify-team", label: "Notify team on Slack" },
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

### Block Types

**Original blocks (F044):**

- `text` — Markdown text via ChatMarkdown
- `section` — Text + fields grid + accessory
- `actions` — Horizontal row of interactive elements
- `media-gallery` — Image grid
- `separator` — `<hr>` with spacing
- `code` — Syntax-highlighted code
- `table` — HTML table, optional striping

**New blocks (F050):**

- `card` — Titled card with content and optional footer
- `list` — Ordered/unordered list with items
- `progress` — Progress bar with label and percentage
- `alert` — Styled alert box (info, warning, success, error)
- `badge-group` — Row of colored badges/tags
- `accordion` — Collapsible sections with title and content
- `svg` — SVG diagrams, visualizations, and animations (sanitized, 50KB limit)

**New blocks (F052 — GenUI v3):**

- `stat-delta` — Grid of KPI tiles with delta indicators (3-8x more token-efficient than SVG charts)
- `comparison` — Head-to-head evaluation of two subjects with scored attributes
- `timeline` — Chronological event log with colored status nodes and live cursor
- `stepper` — Multi-step wizard with progress visualization
- `approval` — Human-in-the-loop gate with nested code diffs
  The ApprovalBlock is also used by the OpenClaw channel plugin for tool execution approvals. When an OpenClaw agent requests permission to run a command, the plugin emits an ApprovalBlock with `status: "pending"` and action IDs `approval-approve` / `approval-deny`. User button clicks trigger `component:interaction` events that the OpenClaw SDK processes to approve or deny the action, then the block is updated to `status: "approved"` or `"rejected"` via a message edit.
- `diff-viewer` — Unified code diff with line numbers
- `sparkline-row` — Compact multi-metric view with inline SVG sparklines
- `poll` — Interactive voting with animated result bars
- `checklist` — Gated task list with progress tracking
- `heatmap-calendar` — GitHub-style contribution/activity calendar

**Interactive map (F054):**

- `map` — OpenStreetMap/Leaflet interactive map with markers, routes, and popups (lazy-loaded)

### Action Element Types

- `button` — Styled button with optional `trustCue` hint text, modal trigger
- `select` — Dropdown select menu (max 25 options)
- `text-input` — Text input field with submit (F050)
- `checkbox` — Toggle checkbox (F050)
- `button-group` — Multi-button selector, single/multi-select (F050)

### Interaction Events

When a user interacts with an element, a `component:interaction` WebSocket event is sent:

```typescript
// Button click → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "deploy-prod", kind: "button" }

// Select change → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "env-select", kind: "select", values: ["production"] }

// Text input submit → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "deploy-notes", kind: "text-input", value: "hotfix for auth" }

// Checkbox toggle → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "notify-team", kind: "checkbox", value: true }

// Button group selection → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "env-picker", kind: "button-group", values: ["staging"] }

// Modal submit → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "open-config", kind: "modal-submit",
  fields: { env: "staging", notes: "hotfix" } }

// Map marker click → WS message
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "restaurant-1", kind: "map-click", values: ["marker-id"] }
```

The interaction flows through: **Gateway WS handler → Redis pub/sub → all connected clients** (including the agent's WebSocket connection).

**OpenClaw Plugin Handling**: The Commune plugin normalizes `component:interaction` events into `InboundMessage` objects with these fields:

- `isComponentInteraction: true` — flags this as an interaction, not a regular message
- `interactionAction` — the action ID from the element (also set as `content` for easy routing)
- `interactionKind` — `"button"` | `"select"` | `"text-input"` | `"checkbox"` | `"button-group"` | `"modal-submit"`
- `interactionValues` — values array (for select, button-group)
- `interactionFields` — field map (for modal-submit)
- `interactionMessageId` — the message ID containing the component
- `mentionsAgent: true` — interactions always trigger the agent (bypass `requireMention`)

The agent can then respond by sending a new message or updating the original message with new components.

### Block-Level Updates (Post-Delivery Patching)

Agents can update specific blocks in an already-delivered message without re-sending all blocks. This enables live dashboards — e.g., a CI/CD pipeline SVG that updates stage-by-stage.

```typescript
// PATCH /api/v1/messages/:messageId
{
  "content": "Pipeline status",  // content is still required
  "blockUpdates": [
    { "id": "pipeline-svg", "content": "<svg>...updated SVG...</svg>" },
    { "id": "status-badge", "badges": [{ "label": "Deployed", "color": "#10b981" }] }
  ]
}
```

**How it works:**

- Each update targets a block by its `id` field (set when the message was created)
- Only specified fields are shallow-merged into the matched block — unspecified fields remain unchanged
- Unknown IDs are silently skipped (idempotent)
- Each updated block is re-validated after merge (e.g., SVG content still within 50KB)
- The existing `message:updated` WebSocket event delivers the full updated message to all subscribers
- The frontend re-renders automatically — no new event types needed

**Key constraints:**

- Requires the block to have an `id` set at creation time
- Uses existing message edit permissions (author-only or admin)
- Maximum 20 block updates per PATCH request
- Shallow merge only — replaces top-level fields on the block, not deep merge

### SVG Animation Recording

Users can record animated SVGs as WebM video files for sharing outside Commune. When a message contains SVG blocks, a "Record Animation" button appears in the message actions bar.

**Recording flow:**

1. User clicks "Record Animation" → recording modal opens
2. User selects duration (3s / 5s / 10s, max 30s)
3. Click Record → SVG is captured frame-by-frame to a canvas via `XMLSerializer` + `drawImage`
4. Canvas stream → `MediaRecorder` → WebM blob (VP9 or VP8 codec)
5. User downloads the WebM file

**Technical details:**

- Zero external dependencies — uses browser-native `MediaRecorder` and `canvas.captureStream()`
- Records at 30fps by default
- All processing happens client-side, no backend involved
- The recording modal renders its own copy of the SVG for independent animation capture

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
| SVG content               | 50,000 chars (50KB)          |
| Map markers               | 50                           |
| Map routes                | 10                           |
| Map route points          | 500 per route                |
| Map marker label          | 200 chars                    |
| Map marker description    | 500 chars                    |

### Frontend Component Tree

```
MessageItem
  └── ComponentRenderer          # Container styling, agent identity badge, block dispatch
       ├── TextBlock             # Renders via ChatMarkdown
       ├── SectionBlock          # Text + fields grid + accessory
       ├── ActionsBlock          # Horizontal row of:
       │    ├── ButtonElement    # Styled button, trustCue hint, modal trigger
       │    ├── SelectElement    # Dropdown select
       │    ├── TextInputElement # Text input with submit
       │    ├── CheckboxElement  # Toggle checkbox
       │    └── ButtonGroupElement # Multi-button selector
       ├── MediaGallery          # Image grid
       ├── SeparatorBlock        # <hr> with spacing
       ├── CodeBlock             # Syntax-highlighted code
       ├── TableBlock            # HTML table, optional striping
       ├── CardBlock             # Titled card with content
       ├── ListBlock             # Ordered/unordered list
       ├── ProgressBlock         # Progress bar
       ├── AlertBlock            # Styled alert box
       ├── BadgeGroup            # Row of badges/tags
       ├── AccordionBlock        # Collapsible sections
       ├── SvgBlock              # Sanitized SVG with animation control
       ├── SvgRecordingModal    # Record animated SVGs as WebM video
       ├── StatDeltaBlock        # KPI metrics grid with delta indicators
       ├── ComparisonBlock       # Head-to-head evaluation
       ├── TimelineBlock         # Chronological event log
       ├── StepperBlock          # Multi-step wizard
       ├── ApprovalBlock         # Human-in-the-loop gate
       ├── DiffViewerBlock       # Unified code diff
       ├── SparklineRowBlock     # Compact metrics with sparklines
       ├── PollBlock             # Interactive voting
       ├── ChecklistBlock        # Gated task list
       ├── HeatmapCalendarBlock  # Activity calendar
       ├── MapBlock (lazy)       # Interactive Leaflet map with markers/routes
       └── ModalOverlay          # Full-screen dialog with form fields

StreamingComponentRenderer       # Progressive rendering during SSE streaming
  └── skeleton → filling → complete transition
```

## Example Usage

### Agent Sending a Component Message (REST)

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

### Attaching Components After Streaming (REST mode)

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

### Streaming Components Progressively (SSE/NDJSON mode)

```typescript
// In SSE mode, components stream block-by-block via NDJSON events:
handle.pushComponent({
  type: "component:start",
  data: { container: { variant: "info" } },
});
handle.pushComponent({
  type: "block:add",
  data: { type: "text", text: "Processing..." },
});
handle.pushComponent({
  type: "block:delta",
  data: { delta: " Step 1 complete." },
});
handle.pushComponent({ type: "block:end", data: {} });
handle.pushComponent({ type: "component:end", data: {} });
await handle.end();
```

### Updating Blocks After Delivery

Agents can update specific blocks by ID without re-sending the full component payload:

```typescript
// Initial message with identified blocks
await fetch("/api/v1/channels/{channelId}/messages", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    content: "Pipeline status",
    components: {
      blocks: [
        {
          type: "svg",
          id: "pipeline-svg",
          content: "<svg>...stage 1...</svg>",
        },
        {
          type: "badge-group",
          id: "status",
          badges: [{ label: "Building", color: "#f59e0b" }],
        },
      ],
    },
  }),
});

// Later: update just the SVG and badge
await fetch("/api/v1/messages/{messageId}", {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    content: "Pipeline status",
    blockUpdates: [
      { id: "pipeline-svg", content: "<svg>...stage 2 complete...</svg>" },
      { id: "status", badges: [{ label: "Deployed", color: "#10b981" }] },
    ],
  }),
});
```

## Related

- [ADR-010: JSONB Storage for Component Messages](../adr/010-genui-jsonb-components.md)
- [F050: GenUI Overhaul — SSE Streaming](../features/f050-genui-overhaul.md) — SSE protocol, new blocks, progressive rendering, block updates, animation recording
- [F044: GenUI Component Messages](../features/f044-genui-component-messages.md) — original static component system
- [F037: Message Streaming API](../features/f037-message-streaming.md) — REST stream finalization with components
- [Concept: WebSocket Lifecycle](websocket-lifecycle.md) — interaction event routing
