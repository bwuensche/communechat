# F054: Interactive Maps (GenUI Map Block)

**Status**: In Progress (Phase 1 complete, Phase 2 pending)
**Dependencies**: F044 (GenUI Components), F050 (GenUI Overhaul)

## Summary

Adds a `map` block type to the GenUI component system, allowing agents to display interactive OpenStreetMap maps inline in chat messages. Maps support markers with popups, routes (polylines), viewport control, and user interactions via the existing `component:interaction` WebSocket pipeline.

## Motivation

Agents discussing locations, routes, or spatial data need a way to show maps contextually alongside their messages. Three approaches were evaluated:

- **Artifact-based**: Blocked by CSP restrictions (no JS in sandboxed iframes), no interaction feedback
- **GenUI block** (chosen): Reuses existing blockUpdates, interactions, and SSE streaming infrastructure
- **Overlay/split panel**: Best sustained UX but highest implementation cost; deferred to Phase 2 as "pop-out" enhancement

## Phase 1: Core Map Block (Complete)

### Types

```typescript
interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label?: string; // popup title (max 200 chars)
  description?: string; // popup body (max 500 chars)
  color?: string; // hex color for marker
  icon?: string; // emoji
  clickAction?: string; // triggers component:interaction with kind "map-click"
}

interface MapRoute {
  id: string;
  points: [number, number][]; // [lat, lng] pairs (max 500)
  color?: string;
  weight?: number;
  dashed?: boolean;
  label?: string;
}

interface MapBlock {
  type: "map";
  id?: string;
  center: [number, number]; // [lat, lng]
  zoom?: number; // 1-20, default 13
  markers?: MapMarker[]; // max 50
  routes?: MapRoute[]; // max 10
  maxHeight?: string; // CSS dimension, default "400px"
  interactive?: boolean; // pan/zoom enabled, default true
  tileLayer?: "osm" | "satellite";
  fitBounds?: boolean; // auto-fit to show all markers/routes
}
```

### Agent Usage

```typescript
// Send a map with markers
POST /api/v1/channels/{channelId}/messages
{
  "content": "Here are 3 restaurants near you:",
  "components": {
    "blocks": [
      {
        "type": "map",
        "id": "restaurant-map",
        "center": [51.505, -0.09],
        "zoom": 14,
        "fitBounds": true,
        "markers": [
          { "id": "r1", "lat": 51.508, "lng": -0.088, "label": "Dishoom", "description": "Indian, 4.5 stars", "color": "#f59e0b", "clickAction": "select-restaurant" },
          { "id": "r2", "lat": 51.503, "lng": -0.092, "label": "Padella", "description": "Italian, 4.7 stars", "color": "#10b981", "clickAction": "select-restaurant" }
        ]
      }
    ]
  }
}

// Update: add a route to selected restaurant
PATCH /api/v1/messages/{messageId}
{
  "content": "Here are 3 restaurants near you:",
  "blockUpdates": [
    {
      "id": "restaurant-map",
      "routes": [{ "id": "walk-route", "points": [[51.505, -0.09], [51.508, -0.088]], "color": "#1cadb3", "weight": 4 }]
    }
  ]
}
```

### Interaction Flow

Marker clicks with `clickAction` send:

```typescript
{ type: "component:interaction", messageId: "...", channelId: "...",
  action: "select-restaurant", kind: "map-click", values: ["r1"] }
```

### Frontend Implementation

- **Lazy-loaded**: `React.lazy()` — Leaflet (~70KB) only loads when a map block appears
- **Intersection Observer**: Leaflet mounts only when visible in viewport
- **Viewport state**: Agent-declared center/zoom are initial values; user pan/zoom is local state; blockUpdates with center/zoom snap viewport, without them user view is preserved
- **Colored markers**: Custom SVG marker icons when `color` is specified
- **Design system integration**: Leaflet controls, popups, and attribution restyled with CSS custom properties

### Validation

| Constraint         | Limit       |
| ------------------ | ----------- |
| Markers per map    | 50          |
| Routes per map     | 10          |
| Points per route   | 500         |
| Marker label       | 200 chars   |
| Marker description | 500 chars   |
| Route label        | 200 chars   |
| Zoom range         | 1-20        |
| Lat range          | -90 to 90   |
| Lng range          | -180 to 180 |

## Phase 2: Pop-Out Panel (Planned)

Add an "expand" button to inline map blocks that opens the map in a right-side panel (following ThreadPanel/ArtifactBrowser pattern). The panel subscribes to the source message's blockUpdates for live data. This solves the "scroll-away" problem for sustained map interactions.

### Planned Files

- `apps/web/src/components/ai/MapPanel/MapPanel.tsx`
- `apps/web/src/components/ai/MapPanel/MapPanel.module.css`
- UI store: `mapPanelOpen`, `mapPanelSourceMessageId`, `mapPanelSourceBlockId`

## Files Modified (Phase 1)

| File                                                               | Change                                                            |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `packages/types/src/components/index.ts`                           | MapMarker, MapRoute, MapBlock types; `map-click` interaction kind |
| `apps/gateway/src/modules/messages/component-validation.ts`        | `validateMapBlock()`                                              |
| `apps/web/src/components/ai/ComponentBlocks/MapBlock.tsx`          | New: Leaflet map component                                        |
| `apps/web/src/components/ai/ComponentBlocks/MapBlock.module.css`   | New: map block styles                                             |
| `apps/web/src/components/ai/ComponentBlocks/ComponentRenderer.tsx` | Lazy import + `case "map"`                                        |
| `apps/web/package.json`                                            | react-leaflet, leaflet, @types/leaflet deps                       |

## Acceptance Criteria

### Phase 1

- [x] Agent can send a message with `type: "map"` block containing markers and routes
- [x] Map renders inline in chat with OpenStreetMap tiles
- [x] Markers display with optional colored icons and popups
- [x] Routes render as polylines with configurable color/weight/dash
- [x] `fitBounds` auto-zooms to show all markers/routes
- [x] Marker clicks with `clickAction` send `component:interaction` events
- [x] Agent can update map via `blockUpdates` (add markers, change routes)
- [x] Leaflet is lazy-loaded (no bundle cost for non-map messages)
- [x] Map controls and popups styled to match Commune design system

### Phase 2

- [ ] Pop-out button opens map in right-side panel
- [ ] Panel receives live updates from source message
- [ ] Panel follows existing slide-in animation pattern

## Related

- [Concept: GenUI Components](../concepts/genui-components.md)
- [F050: GenUI Overhaul](../features/f050-genui-overhaul.md)
- [F052: GenUI v3 Blocks](../features/f052-genui-v3-blocks.md)
