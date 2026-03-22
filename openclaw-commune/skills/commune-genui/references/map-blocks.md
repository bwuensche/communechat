# Map Block Reference

Interactive OpenStreetMap maps rendered inline in Commune chat via Leaflet.

## MapBlock Schema

```typescript
{
  type: "map",
  id?: string,              // required for blockUpdates
  center: [lat, lng],       // required, [-90..90, -180..180]
  zoom?: number,            // 1-20, default 13
  markers?: MapMarker[],    // max 50
  routes?: MapRoute[],      // max 10
  maxHeight?: string,       // CSS dimension, default "400px"
  interactive?: boolean,    // pan/zoom, default true
  tileLayer?: "osm",        // only "osm" currently supported
  fitBounds?: boolean       // auto-zoom to fit all markers/routes
}
```

## MapMarker Schema

```typescript
{
  id: string,               // required, max 100 chars
  lat: number,              // -90 to 90
  lng: number,              // -180 to 180
  label?: string,           // popup title, max 200 chars
  description?: string,     // popup body, max 500 chars
  color?: string,           // hex #RRGGBB — custom colored pin
  icon?: string,            // emoji shown in popup, max 50 chars
  clickAction?: string      // action ID → triggers map-click interaction
}
```

## MapRoute Schema

```typescript
{
  id: string,               // required, max 100 chars
  points: [lat, lng][],     // max 500 coordinate pairs
  color?: string,           // hex, defaults to teal (#1cadb3)
  weight?: number,          // line width 1-10, default 3
  dashed?: boolean,         // dashed line style
  label?: string            // route name, max 200 chars
}
```

## Usage Patterns

### Show locations with clickable markers

```json
{
  "type": "map",
  "id": "locations",
  "fitBounds": true,
  "center": [40.7128, -74.006],
  "markers": [
    {
      "id": "hq",
      "lat": 40.7128,
      "lng": -74.006,
      "label": "HQ Office",
      "description": "123 Main St",
      "color": "#1cadb3",
      "icon": "🏢",
      "clickAction": "select-office"
    },
    {
      "id": "branch",
      "lat": 40.758,
      "lng": -73.985,
      "label": "Midtown Branch",
      "description": "456 5th Ave",
      "color": "#f59e0b",
      "icon": "🏬",
      "clickAction": "select-office"
    }
  ]
}
```

### Show a route between two points

```json
{
  "type": "map",
  "id": "route-map",
  "fitBounds": true,
  "center": [51.51, -0.1],
  "markers": [
    {
      "id": "start",
      "lat": 51.505,
      "lng": -0.09,
      "label": "Start",
      "color": "#10b981"
    },
    {
      "id": "end",
      "lat": 51.52,
      "lng": -0.12,
      "label": "End",
      "color": "#ef4444"
    }
  ],
  "routes": [
    {
      "id": "walk",
      "points": [
        [51.505, -0.09],
        [51.51, -0.1],
        [51.515, -0.11],
        [51.52, -0.12]
      ],
      "color": "#1cadb3",
      "weight": 4,
      "label": "Walking route (15 min)"
    }
  ]
}
```

### Compare routes (solid vs dashed)

```json
{
  "type": "map",
  "id": "compare-routes",
  "fitBounds": true,
  "center": [51.51, -0.1],
  "routes": [
    {
      "id": "fast",
      "points": [
        [51.505, -0.09],
        [51.52, -0.12]
      ],
      "color": "#1cadb3",
      "weight": 4,
      "label": "Fast (12 min)"
    },
    {
      "id": "scenic",
      "points": [
        [51.505, -0.09],
        [51.5, -0.1],
        [51.51, -0.11],
        [51.52, -0.12]
      ],
      "color": "#f59e0b",
      "weight": 4,
      "dashed": true,
      "label": "Scenic (20 min)"
    }
  ]
}
```

### Update map live (add marker after user interaction)

```json
{
  "blockUpdates": [
    {
      "id": "locations",
      "markers": [
        {
          "id": "hq",
          "lat": 40.7128,
          "lng": -74.006,
          "label": "HQ",
          "color": "#1cadb3"
        },
        {
          "id": "new",
          "lat": 40.73,
          "lng": -73.995,
          "label": "New Selection",
          "color": "#ef4444"
        }
      ]
    }
  ]
}
```

Note: `markers` array is **replaced entirely** on update, not merged. Include all markers you want visible.

## Interaction Handling

When a marker with `clickAction` is clicked, the agent receives:

```
interactionKind: "map-click"
interactionAction: "<clickAction value>"
interactionValues: ["<marker.id>"]
```

Use this to respond contextually — show details, add routes, update the map.

## Tips

- Use `fitBounds: true` when showing multiple markers — auto-zooms to show all
- Set `interactive: false` for static map previews (no pan/zoom controls)
- Marker colors: use hex colors for semantic meaning (green = positive, red = important, amber = attention)
- Combine maps with text blocks above for context and action blocks below for choices
- When updating routes on an existing map, send the full routes array (shallow merge replaces)
