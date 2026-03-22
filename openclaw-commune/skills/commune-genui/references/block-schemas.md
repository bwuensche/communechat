# GenUI Block Schemas Reference

Detailed field reference for all 25 GenUI block types. Load this only when you need exact field names and constraints.

## Validation Limits

| Constraint                | Limit                        |
| ------------------------- | ---------------------------- |
| Blocks per message        | 20                           |
| Action elements per block | 10                           |
| Select options            | 25                           |
| Text/section text         | 4,000 chars                  |
| Code                      | 8,000 chars                  |
| Card body                 | 2,000 chars                  |
| SVG content               | 50,000 chars                 |
| Action ID                 | 1-100 chars, `[a-zA-Z0-9_-]` |
| Trust cue                 | 200 chars                    |
| Modal fields              | 10                           |
| Map markers               | 50                           |
| Map routes                | 10                           |
| Route points              | 500                          |

## Content Blocks

### text

```json
{ "type": "text", "id?": "str", "text": "markdown content" }
```

### code

```json
{
  "type": "code",
  "id?": "str",
  "language?": "typescript",
  "code": "source code"
}
```

### section

```json
{
  "type": "section",
  "id?": "str",
  "text?": "main text",
  "fields?": ["Field 1", "Field 2"], // max 10, grid layout
  "accessory?": { "type": "thumbnail", "url": "https://...", "alt?": "desc" }
  // OR accessory: { "type": "button", "action": "...", "label": "..." }
}
```

### card

```json
{ "type": "card", "id?": "str",
  "title": "Card Title",
  "subtitle?": "Subtitle",
  "thumbnail?": { "url": "https://...", "alt?": "desc" },
  "body?": "markdown content (max 2000)",
  "footerActions?": [ButtonElement]  // max 5
}
```

### list

```json
{ "type": "list", "id?": "str",
  "style?": "ordered|unordered",
  "items": [{ "text": "Item", "description?": "desc", "icon?": "emoji", "accessory?": ButtonElement }]
  // max 20 items
}
```

### table

```json
{
  "type": "table",
  "id?": "str",
  "headers": ["Col A", "Col B"],
  "rows": [["cell", "cell"]],
  "striped?": true
}
```

### alert

```json
{
  "type": "alert",
  "id?": "str",
  "severity": "info|warning|success|error",
  "title?": "Alert Title",
  "text": "Alert message (max 2000)"
}
```

### accordion

```json
{
  "type": "accordion",
  "id?": "str",
  "sections": [
    {
      "title": "Section",
      "content": "markdown (max 4000)",
      "defaultOpen?": true
    }
  ]
  // max 10 sections
}
```

## Data Visualization Blocks (v3)

### stat-delta

```json
{ "type": "stat-delta", "id?": "str",
  "title?": "Dashboard", "period?": "vs. last week",
  "columns?": 2|3|4,
  "stats": [{
    "label": "Users", "value": 1240, "unit?": "users",
    "delta": 12.3, "deltaUnit?": "%", "deltaIsGood?": true,
    "subtext?": "Since Monday", "icon?": "emoji"
  }]  // max 12
}
```

### sparkline-row

```json
{
  "type": "sparkline-row",
  "id?": "str",
  "title?": "Metrics",
  "timeLabel?": "Last 7 days",
  "metrics": [
    {
      "label": "API Calls",
      "value": "2.1M",
      "unit?": "req",
      "values?": [1.2, 1.4, 1.8, 2.1], // sparkline data points (max 100)
      "trend?": "up|down|flat",
      "trendValue?": "+12%",
      "trendIsGood?": true,
      "color?": "primary|success|warning|error"
    }
  ] // max 6
}
```

### comparison

```json
{
  "type": "comparison",
  "id?": "str",
  "subjectA": { "label": "Plan A", "avatar?": "url" },
  "subjectB": { "label": "Plan B", "avatar?": "url" },
  "attributes": [
    {
      "label": "Price",
      "valueA": "$10",
      "valueB": "$25",
      "winner?": "a|b|tie",
      "type?": "text|score|bar"
    }
  ], // max 10
  "verdict?": "Plan A offers better value"
}
```

### timeline

```json
{
  "type": "timeline",
  "id?": "str",
  "title?": "Deploy Log",
  "direction?": "asc|desc",
  "compact?": true,
  "showLiveCursor?": true,
  "liveCursorLabel?": "Now",
  "events": [
    {
      "label": "Build started",
      "timestamp?": "14:30",
      "description?": "details",
      "actor?": "CI Bot",
      "status?": "success|warning|error|info|pending|active",
      "tags?": ["deploy", "prod"]
    }
  ] // max 20
}
```

### heatmap-calendar

```json
{
  "type": "heatmap-calendar",
  "id?": "str",
  "title?": "Activity",
  "unit?": "commits",
  "colorScheme?": "primary|success|warning|error",
  "summary?": "description",
  "data": [{ "date": "2026-03-22", "value": 5, "label?": "5 commits" }]
  // max 366
}
```

### diff-viewer

```json
{
  "type": "diff-viewer",
  "id?": "str",
  "filename?": "config.ts",
  "language?": "typescript",
  "additions?": 3,
  "deletions?": 1,
  "lines": [
    {
      "type": "context|added|removed|hunk",
      "content": "line content",
      "oldLineNo?": 10,
      "newLineNo?": 10
    }
  ] // max 100
}
```

## Interactive Blocks

### actions

```json
{
  "type": "actions",
  "id?": "str",
  "elements": [
    {
      "type": "button",
      "action": "id",
      "label": "Click",
      "style?": "primary|secondary|success|danger",
      "disabled?": false,
      "trustCue?": "hint"
    },
    {
      "type": "select",
      "action": "id",
      "placeholder?": "Choose...",
      "options": [{ "label": "A", "value": "a", "description?": "desc" }],
      "disabled?": false
    },
    {
      "type": "text-input",
      "action": "id",
      "placeholder?": "Type...",
      "maxLength?": 100
    },
    { "type": "checkbox", "action": "id", "label": "Agree", "checked?": false },
    {
      "type": "button-group",
      "action": "id",
      "options": [{ "label": "A", "value": "a" }],
      "selected?": "a"
    }
  ] // max 10
}
```

### stepper

```json
{
  "type": "stepper",
  "id?": "str",
  "currentStep?": 1,
  "steps": [
    {
      "label": "Build",
      "description?": "Compiling...",
      "status": "pending|active|completed|error"
    }
  ]
  // max 8
}
```

### approval

```json
{
  "type": "approval",
  "id?": "str",
  "title": "Deploy to prod?",
  "summary?": "Changes affect 3 services",
  "codePreview?": "diff or code snippet (max 8000)",
  "codeLanguage?": "diff",
  "requiredApprovals?": 1,
  "approvedBy?": ["alice"],
  "rejectedBy?": [],
  "status": "pending|approved|rejected|expired",
  "approveAction": "approve-id",
  "rejectAction": "reject-id"
}
```

### poll

```json
{
  "type": "poll",
  "id?": "str",
  "question": "Which framework? (max 500)",
  "multiSelect?": false,
  "totalVotes?": 42,
  "status?": "open|closed",
  "expiresLabel?": "Closes in 2h",
  "voteAction": "vote-id",
  "options": [
    {
      "id": "opt1",
      "label": "React",
      "emoji?": "emoji",
      "votes?": 25,
      "percentage?": 60,
      "selected?": false
    }
  ] // max 10
}
```

### checklist

```json
{
  "type": "checklist",
  "id?": "str",
  "title?": "Pre-deploy Checks",
  "progress?": { "completed": 2, "total": 5 },
  "submitLabel?": "Submit",
  "submitAction?": "submit-id",
  "checkAction": "check-id",
  "items": [
    {
      "id": "item1",
      "label": "Run tests",
      "checked": true,
      "required?": true,
      "assignee?": "alice"
    }
  ] // max 20
}
```

### progress

```json
{
  "type": "progress",
  "id?": "str",
  "label?": "Upload",
  "value": 75,
  "status?": "Uploading...",
  "variant?": "default|success|warning|error"
}
```

## Rich Media Blocks

### svg

```json
{
  "type": "svg",
  "id?": "str",
  "content": "<svg>...</svg>", // max 50KB, sanitized
  "viewBox?": "0 0 400 300",
  "width?": "100%",
  "maxHeight?": "500px",
  "animationBehavior?": "autoplay|reduced-motion|paused",
  "alt?": "Accessibility description"
}
```

### media-gallery

```json
{
  "type": "media-gallery",
  "id?": "str",
  "items": [{ "url": "https://...", "alt?": "desc", "title?": "name" }]
  // max 20
}
```

### badge-group

```json
{
  "type": "badge-group",
  "id?": "str",
  "badges": [{ "label": "Tag", "color?": "#hex" }]
  // max 20
}
```

### separator

```json
{
  "type": "separator",
  "id?": "str",
  "spacing?": "small|large",
  "divider?": true
}
```

## Modal Schema

Attach to `ComponentMessage.modal`. Triggered by button whose `action` matches `triggerAction`.

```json
{
  "title": "Modal Title",
  "triggerAction": "button-action-id",
  "submitLabel?": "Submit",
  "cancelLabel?": "Cancel",
  "fields": [
    {
      "name": "fieldKey",
      "label": "Field Label",
      "type": "text|textarea|select|toggle",
      "placeholder?": "hint",
      "required?": true,
      "defaultValue?": "default",
      "options?": [{ "label": "A", "value": "a" }], // for select type
      "minLength?": 1,
      "maxLength?": 500
    }
  ] // max 10 fields
}
```
