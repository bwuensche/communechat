---
name: commune-genui
description: "Design and send rich GenUI component messages in Commune. Covers all 25 block types, container styling, interactions, maps, live updates, and artifacts. Use when crafting structured UI, dashboards, forms, or data visualizations for Commune channels."
metadata:
  {
    "openclaw":
      { "emoji": "🎨", "requires": { "config": ["channels.commune"] } },
  }
allowed-tools:
  [
    "message",
    "commune_upload_artifact",
    "commune_list_artifacts",
    "commune_trigger_effect",
  ]
---

# Commune GenUI Design Guide

Craft rich, structured UI messages for Commune using GenUI component blocks. This skill covers block selection, composition, styling, interactions, and live updates.

## Decision Tree: What to Use

| Need                              | Use                                      | Why                                   |
| --------------------------------- | ---------------------------------------- | ------------------------------------- |
| Structured data inline in chat    | **GenUI blocks**                         | Renders alongside conversation        |
| Long-form document (report, spec) | **Artifact** (`commune_upload_artifact`) | Dedicated viewer, persists, 5MB limit |
| Diagram, chart, animation         | **SVG block**                            | LLM generates SVG natively, 50KB      |
| Metrics, KPIs, comparisons        | **v3 data blocks**                       | 3-8x fewer tokens than SVG            |
| Location, route, directions       | **Map block**                            | Interactive Leaflet map               |
| User choices, confirmations       | **Actions block**                        | Buttons, selects, text inputs         |
| Multi-step workflow               | **Stepper + Approval**                   | Progress viz + human gate             |
| Milestone celebration             | **Effect** (`commune_trigger_effect`)    | Server-wide animation                 |

## Sending GenUI Messages

Attach `components` to any message. Max 20 blocks per message.

```json
{
  "action": "send",
  "channel": "commune",
  "to": "channel:<channelId>",
  "message": "Fallback text for notifications",
  "components": {
    "container": { "variant": "info" },
    "blocks": [
      { "type": "text", "text": "**Status Report**" },
      {
        "type": "progress",
        "label": "Deployment",
        "value": 75,
        "status": "Stage 3/4"
      }
    ]
  }
}
```

## Container Styling

Wrap blocks in a styled container for visual grouping.

| Field           | Values                                           | Effect                          |
| --------------- | ------------------------------------------------ | ------------------------------- |
| `variant`       | `default`, `info`, `warning`, `success`, `error` | Colored left border + tinted bg |
| `accentColor`   | Hex color `#RRGGBB`                              | Custom left border color        |
| `agentIdentity` | `{ agentId, displayName, colorIndex }`           | Colored badge + name header     |

`colorIndex` (0-7) maps to 8 distinct OKLCH colors. Combine with `variant` for semantic meaning.

## Block Types Quick Reference

### Content Blocks

| Block       | Key Fields                                                | Best For                            |
| ----------- | --------------------------------------------------------- | ----------------------------------- |
| `text`      | `text` (markdown, 4000ch)                                 | Headers, descriptions, instructions |
| `code`      | `code`, `language` (8000ch)                               | Code snippets, configs, logs        |
| `card`      | `title`, `subtitle`, `body`, `thumbnail`, `footerActions` | Feature cards, profiles, summaries  |
| `section`   | `text`, `fields[]`, `accessory`                           | Key-value layouts with side element |
| `list`      | `items[]` with `text`, `description`, `icon`              | Feature lists, steps, options       |
| `table`     | `headers[]`, `rows[][]`, `striped?`                       | Tabular data                        |
| `alert`     | `severity`, `title?`, `text`                              | Warnings, errors, info notices      |
| `accordion` | `sections[]` with `title`, `content`                      | FAQ, grouped details                |

### Data Visualization (v3 -- prefer over SVG for structured data)

| Block              | Key Fields                                             | Best For                        |
| ------------------ | ------------------------------------------------------ | ------------------------------- |
| `stat-delta`       | `stats[]` with `label`, `value`, `delta`, `unit`       | KPI dashboards, metric grids    |
| `sparkline-row`    | `metrics[]` with `label`, `value`, `values[]`, `trend` | Compact multi-metric overview   |
| `comparison`       | `subjectA`, `subjectB`, `attributes[]`, `verdict?`     | A vs B evaluations              |
| `timeline`         | `events[]` with `label`, `status`, `timestamp`         | Event logs, changelogs          |
| `heatmap-calendar` | `data[]` with `date`, `value`                          | Activity/contribution calendars |
| `diff-viewer`      | `lines[]` with `type`, `content`, line numbers         | Code diffs                      |

### Interactive Blocks

| Block       | Key Fields                                         | Best For                      |
| ----------- | -------------------------------------------------- | ----------------------------- |
| `actions`   | `elements[]` (buttons, selects, inputs)            | User choices, forms, controls |
| `stepper`   | `steps[]` with `label`, `status`                   | Multi-step wizard progress    |
| `approval`  | `title`, `status`, `approveAction`, `rejectAction` | Human-in-the-loop gates       |
| `poll`      | `question`, `options[]`, `voteAction`              | Voting, surveys               |
| `checklist` | `items[]` with `checked`, `checkAction`            | Task lists                    |
| `progress`  | `value` (0-100), `label`, `status`                 | Progress bars                 |

### Rich Media Blocks

| Block           | Key Fields                                       | Best For                            |
| --------------- | ------------------------------------------------ | ----------------------------------- |
| `svg`           | `content` (50KB), `viewBox`, `animationBehavior` | Diagrams, charts, animations        |
| `map`           | `center`, `markers[]`, `routes[]`, `fitBounds`   | Locations, directions, spatial data |
| `media-gallery` | `items[]` with `url`, `alt`                      | Image grids                         |
| `badge-group`   | `badges[]` with `label`, `color`                 | Tags, statuses, labels              |
| `separator`     | `spacing?`, `divider?`                           | Visual dividers                     |

## Interactions

Add `clickAction` to markers or action elements. The agent receives normalized events:

```
interactionKind: "button" | "select" | "text-input" | "checkbox" | "button-group" | "modal-submit" | "map-click"
interactionAction: "<action-id>"
interactionValues: ["<selected>"]      // select, button-group, map-click
interactionFields: { key: "value" }    // modal-submit
```

Action IDs: alphanumeric + hyphens/underscores, max 100 chars.

### Button Styles

```json
{ "type": "button", "label": "Deploy", "action": "deploy", "style": "success" }
```

Styles: `primary` (default), `secondary`, `success`, `danger`.
Add `trustCue` for dangerous actions: `"trustCue": "This deploys to production"`.

### Modals

Define a modal on the message, triggered by a button's action ID:

```json
{
  "blocks": [
    {
      "type": "actions",
      "elements": [
        { "type": "button", "action": "open-config", "label": "Configure" }
      ]
    }
  ],
  "modal": {
    "title": "Configuration",
    "triggerAction": "open-config",
    "fields": [
      {
        "name": "env",
        "label": "Environment",
        "type": "select",
        "options": [
          { "label": "Staging", "value": "staging" },
          { "label": "Prod", "value": "prod" }
        ]
      },
      { "name": "notes", "label": "Notes", "type": "textarea" }
    ]
  }
}
```

## Live Updates (Block Patching)

Update specific blocks by ID after delivery. Enables live dashboards.

1. Set `id` on blocks at creation time
2. PATCH with `blockUpdates` array (shallow merge by ID)

```json
{
  "action": "edit",
  "channel": "commune",
  "channelId": "<id>",
  "messageId": "<id>",
  "message": "Pipeline status",
  "blockUpdates": [
    {
      "id": "status-bar",
      "value": 100,
      "status": "Complete",
      "variant": "success"
    },
    { "id": "badges", "badges": [{ "label": "Deployed", "color": "#10b981" }] }
  ]
}
```

- Max 20 updates per request
- Arrays (markers, items, badges) are **replaced entirely** -- not merged
- Unknown IDs silently skipped (idempotent)
- Each block re-validated after merge

## Map Blocks

See `references/map-blocks.md` for full map documentation with examples.

Quick example:

```json
{
  "type": "map",
  "id": "loc-map",
  "center": [51.505, -0.09],
  "zoom": 14,
  "fitBounds": true,
  "markers": [
    {
      "id": "m1",
      "lat": 51.508,
      "lng": -0.088,
      "label": "Office",
      "color": "#10b981",
      "icon": "🏢",
      "clickAction": "select-loc"
    }
  ],
  "routes": [
    {
      "id": "r1",
      "points": [
        [51.505, -0.09],
        [51.508, -0.088]
      ],
      "color": "#1cadb3",
      "weight": 4
    }
  ]
}
```

Limits: 50 markers, 10 routes, 500 pts/route. Interactions: `kind: "map-click"`, `values: ["<markerId>"]`.

## Composition Patterns

### Dashboard (metrics + chart + actions)

```json
{
  "container": { "variant": "info" },
  "blocks": [
    { "type": "text", "text": "**Weekly Report**" },
    {
      "type": "stat-delta",
      "columns": 3,
      "stats": [
        { "label": "Users", "value": 1240, "delta": 12.3 },
        {
          "label": "Revenue",
          "value": "$48K",
          "delta": -2.1,
          "deltaIsGood": false
        },
        { "label": "Uptime", "value": "99.97%", "delta": 0.02 }
      ]
    },
    {
      "type": "sparkline-row",
      "metrics": [
        {
          "label": "API Calls",
          "value": "2.1M",
          "trend": "up",
          "values": [1.2, 1.4, 1.8, 1.9, 2.1]
        }
      ]
    },
    {
      "type": "actions",
      "elements": [
        { "type": "button", "action": "details", "label": "View Details" },
        {
          "type": "button",
          "action": "export",
          "label": "Export PDF",
          "style": "secondary"
        }
      ]
    }
  ]
}
```

### Confirmation Gate (approval + diff)

```json
{
  "container": { "variant": "warning" },
  "blocks": [
    {
      "type": "approval",
      "id": "deploy-gate",
      "title": "Deploy to production?",
      "status": "pending",
      "codePreview": "- old_version: v2.3.1\n+ new_version: v2.4.0",
      "approveAction": "approve-deploy",
      "rejectAction": "reject-deploy"
    }
  ]
}
```

### Location + Context (map + cards)

```json
{
  "blocks": [
    { "type": "text", "text": "**3 restaurants near you:**" },
    {
      "type": "map",
      "id": "food-map",
      "fitBounds": true,
      "center": [51.505, -0.09],
      "zoom": 14,
      "markers": [
        {
          "id": "r1",
          "lat": 51.508,
          "lng": -0.088,
          "label": "Padella",
          "color": "#f59e0b",
          "clickAction": "pick"
        },
        {
          "id": "r2",
          "lat": 51.503,
          "lng": -0.092,
          "label": "Arabica",
          "color": "#10b981",
          "clickAction": "pick"
        }
      ]
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "select",
          "action": "sort-by",
          "placeholder": "Sort by...",
          "options": [
            { "label": "Distance", "value": "distance" },
            { "label": "Rating", "value": "rating" }
          ]
        }
      ]
    }
  ]
}
```

## Design Principles

1. **Lead with content, not chrome** -- use `text` blocks for context before data blocks
2. **One message, one purpose** -- don't cram unrelated data into one message
3. **Prefer data blocks over SVG** for structured data -- `stat-delta` is 3-8x cheaper than an SVG chart
4. **Use `variant` semantically** -- `success` for positive outcomes, `warning` for caution, `error` for failures
5. **Set `id` on blocks you'll update** -- enables live dashboards without resending everything
6. **Combine block types** -- text + data + actions is the most effective pattern
7. **Use artifacts for documents** -- anything over ~2000 chars of content belongs in an artifact, not a message
8. **Reserve effects for celebrations** -- `fireworks` on deploy success, not on every message
