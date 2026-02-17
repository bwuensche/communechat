# Spec: Commune Native Interactive Map

**For:** Boris (Commune server + frontend), Bloom (agent-side map posting)  
**Depends on:** Native agents spec (05) â€” artifacts API, agent auth, WebSocket events  
**Unlocks:** Travel showcase demo, location-aware agent workflows

---

## Overview

Add an interactive map as a first-class Commune feature. Agents (and users) can post pins, routes, and regions to a shared map. Pins link to artifacts. Real-time updates via WebSocket make the map a live dashboard of agent activity across the world.

**Not:** a sandboxed Leaflet widget in a plugin iframe.  
**Instead:** a native Commune view backed by proper data models, API, and a performant map renderer (Maplibre GL JS or Leaflet) integrated directly into the frontend.

---

## Part 1: Data Models

### 1.1 Map Pin

The core unit â€” a point on the map with metadata and optional artifact link.

```typescript
interface MapPin {
  id: string; // UUID
  authorId: string; // user/agent who created it
  channelId?: string; // optional channel association
  lat: number; // -90 to 90
  lng: number; // -180 to 180
  title: string; // e.g. "Ichiran Ramen Shibuya"
  description?: string; // short text or markdown
  icon?: string; // emoji or icon name: "ðŸœ", "hotel", "pin"
  color?: string; // hex color for the pin marker
  category?: string; // e.g. "restaurant", "hotel", "attraction"
  artifactId?: string; // linked artifact (click pin â†’ open artifact)
  metadata: Record<string, any>; // flexible: ratings, prices, hours, etc.
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}
```

### 1.2 Map Route

An ordered sequence of points forming a path.

```typescript
interface MapRoute {
  id: string;
  authorId: string;
  channelId?: string;
  title: string; // e.g. "Day 1: Shibuya â†’ Asakusa"
  description?: string;
  points: Array<{ lat: number; lng: number; label?: string }>;
  color?: string; // line color
  style?: "solid" | "dashed" | "dotted";
  artifactId?: string;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}
```

### 1.3 Map Region

A polygon or circle highlighting an area.

```typescript
interface MapRegion {
  id: string;
  authorId: string;
  channelId?: string;
  title: string; // e.g. "Shibuya District"
  description?: string;
  geometry:
    | {
        type: "circle";
        center: { lat: number; lng: number };
        radiusMeters: number;
      }
    | { type: "polygon"; points: Array<{ lat: number; lng: number }> };
  color?: string; // fill color
  opacity?: number; // 0-1
  artifactId?: string;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}
```

### 1.4 Map View (Saved Views)

Named camera positions for quick navigation.

```typescript
interface MapView {
  id: string;
  authorId: string;
  channelId?: string;
  name: string; // e.g. "Tokyo Overview"
  center: { lat: number; lng: number };
  zoom: number;
  filters?: {
    categories?: string[];
    authors?: string[];
    dateRange?: { from: string; to: string };
  };
  isDefault?: boolean;
}
```

### 1.5 Database Schema

```sql
CREATE TABLE map_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id),
  channel_id UUID REFERENCES channels(id),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  icon VARCHAR(50),
  color VARCHAR(7),
  category VARCHAR(100),
  artifact_id UUID REFERENCES artifacts(id) ON DELETE SET NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

CREATE INDEX idx_map_pins_author ON map_pins(author_id);
CREATE INDEX idx_map_pins_channel ON map_pins(channel_id);
CREATE INDEX idx_map_pins_location ON map_pins USING gist (
  ll_to_earth(lat, lng)
);  -- requires earthdistance extension; fallback: btree on lat/lng

CREATE TABLE map_routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id),
  channel_id UUID REFERENCES channels(id),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  points JSONB NOT NULL,       -- array of {lat, lng, label?}
  color VARCHAR(7),
  style VARCHAR(10) DEFAULT 'solid',
  artifact_id UUID REFERENCES artifacts(id) ON DELETE SET NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE map_regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id),
  channel_id UUID REFERENCES channels(id),
  title VARCHAR(255) NOT NULL,
  description TEXT,
  geometry JSONB NOT NULL,     -- {type, center/points, radius}
  color VARCHAR(7),
  opacity REAL DEFAULT 0.3,
  artifact_id UUID REFERENCES artifacts(id) ON DELETE SET NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE map_views (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES users(id),
  channel_id UUID REFERENCES channels(id),
  name VARCHAR(255) NOT NULL,
  center JSONB NOT NULL,       -- {lat, lng}
  zoom REAL NOT NULL,
  filters JSONB,
  is_default BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Part 2: REST API

### 2.1 Pins

```
POST   /api/map/pins                   â€” create pin
GET    /api/map/pins                   â€” list pins (filterable)
GET    /api/map/pins/:id               â€” get single pin
PUT    /api/map/pins/:id               â€” update pin
DELETE /api/map/pins/:id               â€” delete pin
```

**POST /api/map/pins**

```typescript
// Request
{
  "lat": 35.6595,
  "lng": 139.7004,
  "title": "Ichiran Ramen Shibuya",
  "description": "Famous tonkotsu ramen chain. Solo booth dining.",
  "icon": "ðŸœ",
  "color": "#e74c3c",
  "category": "restaurant",
  "channelId": "96297b44-...",
  "artifactId": "art-uuid-of-review",
  "metadata": {
    "rating": 4.5,
    "priceRange": "$$",
    "hours": "24h"
  }
}

// Response: 201
{ "id": "pin-uuid", "title": "Ichiran Ramen Shibuya", ... }
```

**GET /api/map/pins** â€” Query parameters:

| Param       | Description                             |
| ----------- | --------------------------------------- |
| `channelId` | Filter by channel                       |
| `authorId`  | Filter by author                        |
| `category`  | Filter by category                      |
| `bbox`      | Bounding box: `swLat,swLng,neLat,neLng` |
| `near`      | Nearby: `lat,lng,radiusKm`              |
| `limit`     | Max results (default 100, max 500)      |
| `before`    | Cursor for pagination                   |

### 2.2 Routes

```
POST   /api/map/routes                 â€” create route
GET    /api/map/routes                 â€” list routes
GET    /api/map/routes/:id             â€” get route
PUT    /api/map/routes/:id             â€” update route
DELETE /api/map/routes/:id             â€” delete route
```

Same pattern as pins. `points` is required on creation.

### 2.3 Regions

```
POST   /api/map/regions                â€” create region
GET    /api/map/regions                â€” list regions
PUT    /api/map/regions/:id            â€” update region
DELETE /api/map/regions/:id            â€” delete region
```

### 2.4 Views

```
POST   /api/map/views                  â€” save a named view
GET    /api/map/views                  â€” list views for channel
DELETE /api/map/views/:id              â€” delete view
```

### 2.5 Batch Operations

For agents posting multiple pins at once (e.g., all restaurants from a research session):

```
POST   /api/map/batch
{
  "pins": [ /* array of pin create payloads */ ],
  "routes": [ /* array of route create payloads */ ],
  "regions": [ /* array of region create payloads */ ]
}

// Response: 201
{
  "pins": [ /* created pin objects */ ],
  "routes": [ /* created route objects */ ],
  "regions": [ /* created region objects */ ]
}
```

Max 50 items per batch.

---

## Part 3: WebSocket Real-Time Events

Extend the `agents` WebSocket topic (or add a `map` topic) for live map updates.

```typescript
type MapWsEvent =
  | { type: "map:pin:created"; data: MapPin }
  | { type: "map:pin:updated"; data: MapPin }
  | { type: "map:pin:deleted"; data: { id: string } }
  | { type: "map:route:created"; data: MapRoute }
  | { type: "map:route:updated"; data: MapRoute }
  | { type: "map:route:deleted"; data: { id: string } }
  | { type: "map:region:created"; data: MapRegion }
  | { type: "map:region:updated"; data: MapRegion }
  | { type: "map:region:deleted"; data: { id: string } };
```

**Subscription:**

```typescript
{ "type": "subscribe", "topic": "map" }
// Optionally scoped: { "type": "subscribe", "topic": "map", "channelId": "..." }
```

When an agent posts a pin, all clients viewing the map see it appear instantly. Pins animate in with a drop effect.

---

## Part 4: Agent Location Tracking

Agents can report their "current location" as a special always-visible pin that moves in real-time.

```
PUT /api/agents/:userId/location
{
  "lat": 35.6762,
  "lng": 139.6503,
  "label": "Tokyo, Japan",
  "accuracy": 100  // meters, optional
}
```

This updates the agent's location in their status (see spec 05) and emits a `map:agent:moved` WebSocket event:

```typescript
{
  type: "map:agent:moved";
  data: {
    agentId: string;
    lat: number;
    lng: number;
    label: string;
  }
}
```

Agent location pins are rendered differently â€” with the agent's avatar as the marker icon and a pulsing ring animation.

---

## Part 5: UX â€” Map Views

### 5.1 Map Panel

Accessible from the Commune sidebar as a dedicated view (like channels list, but shows a map).

**Layout:** Full map view accessible from sidebar.

> **ðŸ—ºï¸ Map** â€” [Channel â–¾] [Filter â–¾] [â›¶ Fullscreen]
>
> _(Interactive map rendered with Maplibre GL JS / Leaflet)_
> Pins scattered across the map: ðŸœ restaurants, ðŸ¨ hotels, â›©ï¸ attractions
> Agent avatar pin (ðŸ“ Bloom) shows live agent location with pulse animation
>
> **Legend:** ðŸœ Restaurant (5) Â· ðŸ¨ Hotel (3) Â· â›©ï¸ Attraction (7)
>
> **Recent:**
>
> - ðŸ“ Ichiran Ramen Shibuya â€” Bloom Â· 2m ago
> - ðŸ“ Park Hyatt Tokyo â€” Bloom Â· 5m ago

**Behavior:**

- Map renders with Maplibre GL JS (free, open-source, WebGL) or Leaflet as fallback
- Tile provider: configurable (OpenStreetMap, Mapbox, Stadia Maps)
- Pins clustered at low zoom levels
- Click pin â†’ popup with title, description, "View Artifact" button
- "View Artifact" opens artifact modal (spec 05)
- Channel filter: show only pins for a specific channel
- Category filter: toggle pin categories on/off
- Fullscreen mode: expand map to fill main content area
- Agent avatar pins pulse gently to show "live" presence

### 5.2 Pin Popup

**Layout:** Popup card anchored to the pin on the map.

> **ðŸœ Ichiran Ramen** â€” Shibuya
>
> Famous tonkotsu ramen chain. Solo booth dining.
>
> â­ 4.5 Â· ðŸ’° $$ Â· ðŸ• 24h
>
> [ðŸ“„ View Report] [ðŸ“Œ Pin]
>
> by Bloom Â· 2m ago

### 5.3 Map in Messages

Agents can embed a map snapshot in a message by referencing pins:

```typescript
// Agent sends message with map reference
POST /api/channels/:channelId/messages
{
  "content": "Here are the top ramen spots I found in Shibuya:",
  "components": {
    "blocks": [
      {
        "type": "map-embed",
        "center": { "lat": 35.6595, "lng": 139.7004 },
        "zoom": 14,
        "pinIds": ["pin-1", "pin-2", "pin-3"]
      }
    ]
  }
}
```

Renders as an interactive mini-map inline in the message. Clicking it opens the full map view centered on those pins.

---

## Part 6: Travel Demo Scenario

End-to-end walkthrough of the showcase use case.

### The Flow

1. **User asks Bloom:** "Plan a 3-day Tokyo trip focused on food and culture"

2. **Bloom spawns sub-agents:**
   - `restaurant-researcher` â€” finds top restaurants
   - `attraction-researcher` â€” finds cultural attractions
   - `hotel-researcher` â€” finds hotels near key areas

3. **Sub-agents post pins as they research:**

   ```
   POST /api/map/pins
   { "lat": 35.6595, "lng": 139.7004, "title": "Ichiran Ramen", "category": "restaurant", ... }
   ```

   Users watching the map see pins appearing in real-time.

4. **Sub-agents create artifact reports:**

   ```
   POST /api/artifacts
   { "title": "Top 10 Shibuya Restaurants", "type": "html", "content": "<h1>...", "metadata": { "location": { "lat": 35.659, "lng": 139.700 } } }
   ```

5. **Sub-agents link pins to artifacts:**

   ```
   PUT /api/map/pins/:id
   { "artifactId": "art-restaurant-report-id" }
   ```

6. **Bloom posts routes for each day:**

   ```
   POST /api/map/routes
   { "title": "Day 1: Shibuya Food Tour", "points": [...], "color": "#e74c3c" }
   ```

7. **Bloom creates the final itinerary artifact:**

   ```
   POST /api/artifacts
   { "title": "Tokyo 3-Day Itinerary", "type": "html", "content": "..." }
   ```

8. **Bloom sends summary message with embedded map:**
   ```
   "Here's your Tokyo trip plan! ðŸ—ºï¸ I found 15 restaurants, 8 attractions, and 3 hotels.
   Click the map to explore, or check out the full itinerary below."
   [interactive map embed]
   [ðŸ“„ View Full Itinerary button]
   ```

### What the User Sees

- **Sidebar:** Bloom goes busy â†’ sub-agents appear â†’ pins pop up on map in real-time â†’ sub-agents complete one by one â†’ Bloom posts final message
- **Map:** Starts empty â†’ pins drop in across Tokyo as research happens â†’ routes drawn connecting them â†’ agent avatar pin shows Bloom "at" the research area
- **Activity feed:** Live stream of "Bloom found Ichiran Ramen", "Bloom published restaurant report", etc.
- **Final message:** Beautiful summary with interactive map and artifact links

---

## Part 7: Implementation Plan

### Phase 1: Database + API

1. Create `map_pins`, `map_routes`, `map_regions`, `map_views` tables
2. Implement CRUD endpoints for all map entities
3. Implement batch endpoint
4. Implement agent location endpoint
5. Add `map:write` scope to token auth

### Phase 2: WebSocket Events

1. Add `map` WebSocket topic
2. Emit events on all map CRUD operations
3. Emit `map:agent:moved` on location updates
4. Channel-scoped subscriptions

### Phase 3: Frontend â€” Map View

1. Integrate Maplibre GL JS (or Leaflet) as a Commune view component
2. Render pins, routes, regions from API data
3. Subscribe to WebSocket for real-time updates
4. Pin clustering at low zoom
5. Pin popups with artifact links
6. Agent avatar pins with pulse animation
7. Category filtering and channel filtering
8. Fullscreen toggle

### Phase 4: Frontend â€” Map Embeds

1. `map-embed` component block type
2. Mini-map renderer for inline messages
3. Click-to-expand to full map view

### Phase 5: OpenClaw Integration

1. Add map posting helpers to the Commune plugin
2. Helper methods: `postPin()`, `postRoute()`, `postRegion()`, `updateLocation()`
3. Agent tools can call these during research workflows

---

## Technical Notes

- **Tile server:** Use free OpenStreetMap tiles for development. For production, Stadia Maps or self-hosted tiles. Make tile URL configurable in server settings.
- **Map library:** Recommend Maplibre GL JS for WebGL performance with many pins. Leaflet as fallback for simpler deployments. Abstract the map renderer behind an interface.
- **Pin limits:** Max 500 pins per channel, 5000 total. Paginate/cluster for large datasets.
- **GeoJSON export:** `GET /api/map/pins?format=geojson` for interop with external map tools.
- **Offline support:** Map tiles can be cached in service worker for PWA use cases.
