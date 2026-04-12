---
name: genui
description: Design and implement GenUI ComponentMessage structures for rich chat messages. Covers all 26+ block types, validation constraints, adaptive layout patterns, and webhook/agent output. Use when creating webhook formatters, agent response templates, or any ComponentMessage content.
---

Design GenUI component messages — the structured UI system for rich chat content in Commune. This skill embeds the full block type catalog, validation constraints, and proven layout patterns so you don't need to look them up each time.

## Arguments

Optional free-text describing what you need:

- `"design a webhook formatter for Datadog alerts"` — design mode, produces ComponentMessage JSON
- `"what blocks work best for showing CI pipeline status?"` — advisory mode
- `"review this formatter for block limit compliance"` — review mode
- No arguments — interactive, asks what you're building

## Execution Steps

### 1. Understand the Use Case

Determine the category:

- **Webhook formatter**: Transforms external service payload → ComponentMessage (runs server-side, no interactivity)
- **Agent response**: Interactive message with buttons/forms (agent receives interactions via WebSocket)
- **Streaming content**: Progressive rendering via SSE/NDJSON protocol
- **Design review**: Check existing GenUI output for compliance

### 2. Select Blocks for the Content Type

Use this decision matrix:

| Content Type                          | Primary Blocks                             | Why                                                            |
| ------------------------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| Status/alert notification             | AlertBlock + SectionBlock + ActionsBlock   | Clear severity signal, key-value metadata, action buttons      |
| Entity detail (PR, issue, ticket)     | CardBlock + SectionBlock + BadgeGroupBlock | Title/body/footer structure, metadata fields, label tags       |
| List of items (commits, events)       | TableBlock or AccordionBlock               | Table for 6+ uniform items; accordion for 2-5 with rich detail |
| Metric values                         | StatDeltaBlock                             | KPI grid with delta indicators, 2/3/4 column layout            |
| Sequential process (pipeline, deploy) | StepperBlock                               | Visual step progression with status per step                   |
| Event history                         | TimelineBlock                              | Chronological events with status, actors, tags                 |
| Code/diff content                     | CodeComponentBlock or DiffViewerBlock      | Syntax highlighting; line-by-line diff with add/remove         |
| Comparison                            | ComparisonBlock                            | Head-to-head with attributes and winner indicators             |
| Data visualization                    | SparklineRowBlock or HeatmapCalendarBlock  | Inline trend charts; GitHub-style contribution calendar        |
| User input/voting                     | PollBlock, ChecklistBlock, ApprovalBlock   | Interactive blocks requiring agent backing                     |
| Rich diagrams                         | SvgBlock                                   | Custom SVG with animation support                              |
| Geographic data                       | MapBlock                                   | OpenStreetMap with markers and routes                          |

### 3. Apply the Adaptive Layout Pattern

For content with variable item counts, use this proven pattern:

```
if items.length === 0 or all_resolved:
  → Minimal: 1-2 blocks (AlertBlock success + optional ActionsBlock)

if items.length === 1:
  → Detailed: 3-5 blocks (AlertBlock/CardBlock + SectionBlock + BadgeGroupBlock + ActionsBlock)

if items.length 2-5:
  → Accordion: 3-4 blocks (AlertBlock summary + BadgeGroupBlock common + AccordionBlock + ActionsBlock)

if items.length 6+:
  → Table: 3-4 blocks (AlertBlock summary + BadgeGroupBlock common + TableBlock + ActionsBlock)
```

This pattern keeps block count at 3-5 regardless of item count.

### 4. Design the ComponentMessage

Structure every message as:

```typescript
{
  content: string,          // One-line plain text summary (for notifications/search)
  components: {
    version: 1,
    container: {
      accentColor: "#hex",  // Brand color of the source service
      variant: "error" | "warning" | "success" | "info" | "default",
    },
    blocks: [...]           // Max 20 blocks
  }
}
```

### 5. Validate Against Constraints

Check all limits before finalizing:

**Hard limits (will fail validation):**

- Max 20 blocks per message
- Action IDs: alphanumeric + hyphens/underscores, max 100 chars
- URLs: must be http:// or https://, max 2048 chars
- Colors: hex format only (#RRGGBB)

**Per-block limits:**

| Block                | Field           | Max          |
| -------------------- | --------------- | ------------ |
| TextBlock            | text            | 4,000 chars  |
| SectionBlock         | fields          | 10 items     |
| ActionsBlock         | elements        | 10 elements  |
| CardBlock            | body            | 2,000 chars  |
| CardBlock            | footerActions   | 5 elements   |
| AlertBlock           | text            | 2,000 chars  |
| BadgeGroupBlock      | badges          | 20 items     |
| AccordionBlock       | sections        | 10 sections  |
| AccordionBlock       | section.content | 4,000 chars  |
| CodeComponentBlock   | code            | 8,000 chars  |
| SvgBlock             | content         | 50,000 chars |
| StatDeltaBlock       | stats           | 12 items     |
| ComparisonBlock      | attributes      | 10 items     |
| TimelineBlock        | events          | 20 events    |
| StepperBlock         | steps           | 8 steps      |
| DiffViewerBlock      | lines           | 100 lines    |
| SparklineRowBlock    | metrics         | 6 items      |
| PollBlock            | options         | 10 options   |
| PollBlock            | question        | 500 chars    |
| ChecklistBlock       | items           | 20 items     |
| HeatmapCalendarBlock | data            | 366 points   |
| MapBlock             | markers         | 50 markers   |
| MapBlock             | routes          | 10 routes    |
| ListBlock            | items           | 20 items     |
| MediaGalleryBlock    | items           | 20 items     |
| SelectElement        | options         | 25 items     |
| ButtonGroupElement   | options         | 10 items     |
| ModalSpec            | fields          | 10 fields    |
| ApprovalBlock        | codePreview     | 8,000 chars  |

---

## Complete Block Type Reference

### Content Blocks

**TextBlock** — Markdown text

```typescript
{ type: "text", id?: string, text: string }
```

**CodeComponentBlock** — Syntax-highlighted code

```typescript
{ type: "code", id?: string, language?: string, code: string }
```

**SeparatorBlock** — Visual divider

```typescript
{ type: "separator", id?: string, spacing?: "small" | "large", divider?: boolean }
```

### Layout Blocks

**CardBlock** — Structured card with title, body, footer

```typescript
{
  type: "card", id?: string,
  title: string,                    // Required
  subtitle?: string,
  thumbnail?: { url: string, alt?: string },
  body?: string,                    // Markdown, max 2000 chars
  footerActions?: ActionElement[]   // Max 5
}
```

**SectionBlock** — Key-value field grid with optional accessory

```typescript
{
  type: "section", id?: string,
  text?: string,                    // Markdown
  fields?: string[],               // Markdown strings, max 10
  accessory?: { type: "thumbnail", url: string, alt?: string } | ButtonElement
}
```

**ListBlock** — Ordered/unordered list with icons

```typescript
{
  type: "list", id?: string,
  style?: "ordered" | "unordered",
  items: Array<{                   // Max 20
    text: string,
    description?: string,
    icon?: string,
    accessory?: ButtonElement
  }>
}
```

**AccordionBlock** — Collapsible sections

```typescript
{
  type: "accordion", id?: string,
  sections: Array<{               // Max 10
    title: string,
    content: string,              // Markdown, max 4000 chars
    defaultOpen?: boolean
  }>
}
```

### Status & Notification Blocks

**AlertBlock** — Severity-colored banner

```typescript
{
  type: "alert", id?: string,
  severity: "info" | "warning" | "success" | "error",  // Required
  title?: string,
  text: string                     // Required, max 2000 chars
}
```

**BadgeGroupBlock** — Colored tag chips

```typescript
{
  type: "badge-group", id?: string,
  badges: Array<{                 // Max 20
    label: string,
    color?: string                // Hex (#RRGGBB)
  }>
}
```

**ProgressBlock** — Progress bar

```typescript
{
  type: "progress", id?: string,
  label?: string,
  value: number,                  // 0-100, required
  status?: string,
  variant?: "default" | "success" | "warning" | "error"
}
```

### Data Visualization Blocks

**TableBlock** — Data table

```typescript
{
  type: "table", id?: string,
  headers: string[],
  rows: string[][],
  striped?: boolean
}
```

**StatDeltaBlock** — KPI metrics grid

```typescript
{
  type: "stat-delta", id?: string,
  title?: string,
  period?: string,                // e.g., "vs. last week"
  columns?: 2 | 3 | 4,
  stats: Array<{                  // Max 12
    label: string,
    value: string | number,
    unit?: string,
    delta: number,                // Required, signed (+14.2, -3.4)
    deltaUnit?: string,           // Default "%"
    deltaIsGood?: boolean,        // false inverts color
    subtext?: string,
    icon?: string
  }>
}
```

**SparklineRowBlock** — Compact metrics with inline charts

```typescript
{
  type: "sparkline-row", id?: string,
  title?: string,
  timeLabel?: string,
  metrics: Array<{                // Max 6
    label: string,
    value: string | number,
    unit?: string,
    values?: number[],            // Sparkline data, max 100 points
    trend?: "up" | "down" | "flat",
    trendValue?: string,
    trendIsGood?: boolean,
    color?: "primary" | "success" | "warning" | "error"
  }>
}
```

**HeatmapCalendarBlock** — GitHub-style contribution calendar

```typescript
{
  type: "heatmap-calendar", id?: string,
  title?: string,
  unit?: string,
  data: Array<{                   // Max 366
    date: string,                 // YYYY-MM-DD
    value: number,
    label?: string
  }>,
  colorScheme?: "primary" | "success" | "warning" | "error",
  summary?: string
}
```

### Process & Timeline Blocks

**StepperBlock** — Multi-step wizard/pipeline

```typescript
{
  type: "stepper", id?: string,
  steps: Array<{                  // Max 8
    label: string,
    description?: string,
    status: "pending" | "active" | "completed" | "error"  // Required
  }>,
  currentStep?: number            // 0-based index
}
```

**TimelineBlock** — Chronological event sequence

```typescript
{
  type: "timeline", id?: string,
  title?: string,
  events: Array<{                 // Max 20
    timestamp?: string,
    label: string,
    description?: string,
    status?: "success" | "warning" | "error" | "info" | "pending" | "active",
    actor?: string,
    tags?: string[]
  }>,
  direction?: "asc" | "desc",
  compact?: boolean,
  showLiveCursor?: boolean,
  liveCursorLabel?: string
}
```

### Comparison & Review Blocks

**ComparisonBlock** — Head-to-head comparison

```typescript
{
  type: "comparison", id?: string,
  subjectA: { label: string, avatar?: string },
  subjectB: { label: string, avatar?: string },
  attributes: Array<{            // Max 10
    label: string,
    valueA: string | number,
    valueB: string | number,
    winner?: "a" | "b" | "tie",
    type?: "text" | "score" | "bar"
  }>,
  verdict?: string               // Max 500 chars
}
```

**DiffViewerBlock** — Code diff with line numbers

```typescript
{
  type: "diff-viewer", id?: string,
  filename?: string,
  language?: string,
  lines: Array<{                 // Max 100
    type: "context" | "added" | "removed" | "hunk",
    content: string,
    oldLineNo?: number,
    newLineNo?: number
  }>,
  additions?: number,
  deletions?: number
}
```

**ApprovalBlock** — Human-in-the-loop gate

```typescript
{
  type: "approval", id?: string,
  title: string,
  summary?: string,
  codePreview?: string,          // Max 8000 chars
  codeLanguage?: string,
  requiredApprovals?: number,
  approvedBy?: string[],
  rejectedBy?: string[],
  status: "pending" | "approved" | "rejected" | "expired",
  approveAction: string,         // Action ID, required
  rejectAction: string           // Action ID, required
}
```

### Interactive Blocks (require agent backing)

**PollBlock** — Voting UI

```typescript
{
  type: "poll", id?: string,
  question: string,              // Max 500 chars
  options: Array<{               // Max 10
    id: string, label: string, emoji?: string,
    votes?: number, percentage?: number, selected?: boolean
  }>,
  multiSelect?: boolean,
  totalVotes?: number,
  status?: "open" | "closed",
  voteAction: string             // Action ID, required
}
```

**ChecklistBlock** — Task list

```typescript
{
  type: "checklist", id?: string,
  title?: string,
  items: Array<{                 // Max 20
    id: string, label: string, checked: boolean,
    required?: boolean, assignee?: string
  }>,
  progress?: { completed: number, total: number },
  submitLabel?: string,
  submitAction?: string,
  checkAction: string            // Action ID, required
}
```

### Media & Map Blocks

**MediaGalleryBlock** — Image grid

```typescript
{
  type: "media-gallery", id?: string,
  items: Array<{ url: string, alt?: string, title?: string }>  // Max 20
}
```

**SvgBlock** — SVG diagrams/animations

```typescript
{
  type: "svg", id?: string,
  content: string,               // SVG markup, max 50KB
  viewBox?: string,
  width?: string,
  maxHeight?: string,
  animationBehavior?: "autoplay" | "reduced-motion" | "paused",
  alt?: string
}
```

**MapBlock** — Interactive OpenStreetMap (lazy-loaded)

```typescript
{
  type: "map", id?: string,
  center: [number, number],      // [lat, lng], required
  zoom?: number,                 // 1-20, default 13
  markers?: Array<{              // Max 50
    id: string, lat: number, lng: number,
    label?: string, description?: string,
    color?: string, icon?: string, clickAction?: string
  }>,
  routes?: Array<{               // Max 10
    id: string, points: [number, number][],
    color?: string, weight?: number, dashed?: boolean, label?: string
  }>,
  maxHeight?: string,
  interactive?: boolean,
  tileLayer?: "osm" | "satellite",
  fitBounds?: boolean
}
```

---

## Action Elements

Used in ActionsBlock.elements, CardBlock.footerActions, SectionBlock.accessory, ListBlock.item.accessory:

**ButtonElement** — Click action or link-out

```typescript
{
  type: "button",
  label: string,
  action: string,                // Alphanumeric + hyphens, max 100 chars
  style?: "primary" | "secondary" | "success" | "danger",
  disabled?: boolean,
  trustCue?: string,             // Hint text below button, max 200 chars
  url?: string                   // Opens in new tab (no WS event sent)
}
```

**Key**: If `url` is set, the button is a link — opens in new tab. If not, it sends a `component:interaction` WebSocket event. Webhook messages (no agent) should always use `url` buttons.

**SelectElement** — Dropdown

```typescript
{
  type: "select",
  action: string,
  placeholder?: string,
  options: Array<{ label: string, value: string, description?: string }>,  // Max 25
  disabled?: boolean
}
```

**TextInputElement** — Text field

```typescript
{ type: "text-input", action: string, placeholder?: string, maxLength?: number }
```

**CheckboxElement** — Toggle

```typescript
{ type: "checkbox", action: string, label: string, checked?: boolean }
```

**ButtonGroupElement** — Segmented control

```typescript
{
  type: "button-group",
  action: string,
  options: Array<{ label: string, value: string }>,  // Max 10
  selected?: string
}
```

---

## Modal Specification

Attached to ComponentMessage.modal, triggered by a button with matching action:

```typescript
{
  title: string,
  triggerAction: string,           // Must match a button's action field
  submitLabel?: string,
  cancelLabel?: string,
  fields: Array<{                  // Max 10
    name: string,                  // Key in submitted data
    label: string,
    type: "text" | "textarea" | "select" | "toggle",
    placeholder?: string,
    required?: boolean,
    defaultValue?: string,
    options?: SelectOption[],      // For type: "select"
    minLength?: number,
    maxLength?: number
  }>
}
```

---

## Container Styling

```typescript
{
  accentColor?: string,            // Hex color for left border accent
  variant?: "default" | "info" | "warning" | "success" | "error",
  agentIdentity?: {
    agentId: string,
    displayName: string,
    colorIndex?: number            // 0-7, OKLCH palette
  }
}
```

**Common accent colors by service:**
| Service | Accent Color |
|---|---|
| GitHub | `#24292f` |
| GitLab | `#fc6d26` |
| Prometheus/Alertmanager | `#e6522c` |
| Grafana | `#ff6600` |

**Variant mapping pattern:**
| Outcome | Variant |
|---|---|
| Success / resolved / merged / passed | `"success"` |
| Error / failure / firing | `"error"` |
| Warning / cancelled / closed | `"warning"` |
| Info / opened / pending / in progress | `"info"` |
| Neutral / comment / update | `"default"` |

---

## Implementation Helpers (vcs-utils.ts)

When implementing formatters, import from `apps/gateway/src/modules/webhooks/formatters/vcs-utils.ts`:

```typescript
// String safety
truncate(str, max)                    // Ellipsis truncation
formatRelativeTime(isoString)         // "2h 15m ago", "yesterday", "3d ago"
formatDuration(seconds)               // "3m 42s", "1h 5m"
durationBetween(startIso, endIso)     // Duration between two timestamps

// Link buttons (open in new tab, no WS event)
linkButton(label, url, style?)        // Returns ButtonElement with url field

// Label/badge builders
buildLabelBadges(labels)              // From [{name, color}] (GitHub/GitLab labels)
buildLabelBadgesFromMap(record, opts) // From Record<string,string> (Alertmanager/Grafana)

// Data extraction (safe nested access on unknown objects)
getString(obj, ...path)
getNumber(obj, ...path)
getBool(obj, ...path)
getArray(obj, key)

// Git-specific
shortSha(sha)                        // First 7 chars
branchFromRef(ref)                   // Strip refs/heads/

// Commit display
buildCommitTable(commits, maxRows?)   // Returns TableBlock + optional overflow TextBlock

// Constants
MAX_TITLE = 256, MAX_BODY = 500, MAX_DESCRIPTION = 1024
MAX_RELEASE_BODY = 1500, MAX_COMMIT_MSG = 120, MAX_BRANCH = 80
MAX_URL = 512, MAX_LABEL = 64, MAX_COMMITS = 10, MAX_LABELS = 20
MAX_TABLE_ROWS = 10, MAX_ACCORDION_SECTIONS = 10, MAX_REVIEWERS = 5
```

### The wrap() Pattern

Every formatter should use this pattern for consistent output:

```typescript
function wrap(
  blocks: Array<Record<string, unknown>>,
  content: string,
  variant: ContainerVariant,
): WebhookFormatterResult {
  return {
    content,
    components:
      blocks.length > 0
        ? { version: 1, container: { accentColor: ACCENT, variant }, blocks }
        : undefined,
  };
}
```

---

## Interactivity Note

- **Webhook messages** have no backing agent — use `url` buttons only (link-out to external service). Never use action buttons that expect WS responses.
- **Agent messages** can use full interactivity — buttons, selects, modals, polls, checklists. The agent receives `component:interaction` events via WebSocket.
- **Streaming** uses NDJSON protocol with `block:add`, `block:delta`, `block:end` events for progressive rendering with skeleton placeholders.

---

## Existing Formatter Examples

| Formatter    | File                         | Key Patterns                                                                                                              |
| ------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| GitHub       | `formatters/github.ts`       | CardBlock + TableBlock (commits) + BadgeGroupBlock (labels) + SectionBlock + ActionsBlock. Per-event dispatch via switch. |
| GitLab       | `formatters/gitlab.ts`       | Same as GitHub + StepperBlock for pipeline stages. `object_kind` dispatch.                                                |
| Alertmanager | `formatters/alertmanager.ts` | Adaptive layout (1/2-5/6+). AccordionBlock for multi-alert. CommonLabels as shared badges.                                |
| Grafana      | `formatters/grafana.ts`      | Dual-format (legacy + unified). StatDeltaBlock for metric values. Format auto-detection.                                  |
| Generic      | `formatters/generic.ts`      | Pass-through (content + optional components).                                                                             |
