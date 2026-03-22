import { useRef, useEffect, useState, useCallback, useMemo } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { MapBlock as MapBlockType } from "@commune/types";
import { useIntersectionObserver } from "../../../hooks/useIntersectionObserver";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./MapBlock.module.css";

// Fix Leaflet's default icon paths (broken by bundlers)
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

// Only allow safe CSS dimension values
// eslint-disable-next-line security/detect-unsafe-regex
const SAFE_CSS_DIMENSION = /^\d+(\.\d+)?(%|px|em|rem|vw|vh)?$/;

function safeDimension(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  return SAFE_CSS_DIMENSION.test(value) ? value : fallback;
}

// Defense-in-depth: validate hex color before interpolating into SVG
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const OSM_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// Resolve primary color from CSS variable at module load (Leaflet can't resolve CSS vars)
const PRIMARY_COLOR = (() => {
  if (typeof document === "undefined") return "#1cadb3";
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue("--color-primary-500")
    .trim();
  return val || "#1cadb3";
})();

// Module-level icon cache to avoid re-creating on every render (ARCH-002)
const iconCache = new Map<string, L.Icon>();
const defaultIcon = new L.Icon.Default();

function getOrCreateIcon(color?: string): L.Icon | L.Icon.Default {
  if (!color || !HEX_COLOR_RE.test(color)) return defaultIcon;

  const cached = iconCache.get(color);
  if (cached) return cached;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="24" height="36">
    <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="${color}" stroke="#fff" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="5" fill="#fff" opacity="0.9"/>
  </svg>`;

  const icon = L.icon({
    iconUrl: `data:image/svg+xml;base64,${btoa(svg)}`,
    iconSize: [24, 36],
    iconAnchor: [12, 36],
    popupAnchor: [0, -36],
  });

  iconCache.set(color, icon);
  return icon;
}

/** Syncs the map view when agent updates center/zoom */
function MapViewController({
  center,
  zoom,
  fitBounds,
  markers,
  routes,
}: {
  center: [number, number];
  zoom: number;
  fitBounds?: boolean;
  markers?: MapBlockType["markers"];
  routes?: MapBlockType["routes"];
}) {
  const map = useMap();
  const initializedRef = useRef(false);

  // Serialize to detect actual data changes (ARCH-005)
  const markersKey = useMemo(
    () => JSON.stringify(markers?.map((m) => [m.lat, m.lng])),
    [markers],
  );
  const routesKey = useMemo(
    () => JSON.stringify(routes?.map((r) => r.points)),
    [routes],
  );

  const centerLat = center[0];
  const centerLng = center[1];

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }

    // If fitBounds is set, calculate bounds from all points
    if (fitBounds) {
      const allPoints: [number, number][] = [];
      markers?.forEach((m) => allPoints.push([m.lat, m.lng]));
      routes?.forEach((r) => r.points.forEach((p) => allPoints.push(p)));

      if (allPoints.length >= 2) {
        const bounds = L.latLngBounds(
          allPoints.map(([lat, lng]) => L.latLng(lat, lng)),
        );
        map.fitBounds(bounds, { padding: [40, 40] });
        return;
      }
    }

    map.setView([centerLat, centerLng], zoom);
  }, [
    centerLat,
    centerLng,
    zoom,
    fitBounds,
    markersKey,
    routesKey,
    markers,
    routes,
    map,
  ]);

  return null;
}

interface MapBlockProps {
  block: MapBlockType;
  messageId: string;
  channelId: string;
}

export function MapBlock({ block, messageId, channelId }: MapBlockProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isVisible = useIntersectionObserver(containerRef, { threshold: 0.1 });
  const [mounted, setMounted] = useState(false);

  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  // Mount Leaflet only after first visibility
  useEffect(() => {
    if (isVisible && !mounted) {
      // Use requestAnimationFrame to avoid synchronous setState in effect
      requestAnimationFrame(() => setMounted(true));
    }
  }, [isVisible, mounted]);

  const center: [number, number] = block.center ?? [51.505, -0.09];
  const zoom = block.zoom ?? 13;
  const maxHeight = safeDimension(block.maxHeight, "400px");
  const interactive = block.interactive !== false;

  const handleMarkerClick = useCallback(
    (markerId: string, clickAction: string) => {
      sendComponentInteraction(messageId, channelId, clickAction, "map-click", [
        markerId,
      ]);
    },
    [messageId, channelId, sendComponentInteraction],
  );

  // Calculate initial bounds if fitBounds is set
  const initialBounds = useMemo(() => {
    if (!block.fitBounds) return undefined;
    const allPoints: [number, number][] = [];
    block.markers?.forEach((m) => allPoints.push([m.lat, m.lng]));
    block.routes?.forEach((r) => r.points.forEach((p) => allPoints.push(p)));
    if (allPoints.length >= 2) {
      return L.latLngBounds(allPoints.map(([lat, lng]) => L.latLng(lat, lng)));
    }
    return undefined;
  }, [block.fitBounds, block.markers, block.routes]);

  return (
    <div
      ref={containerRef}
      className={styles.mapBlock}
      style={{ maxHeight }}
      role={interactive ? "region" : "img"}
      aria-label="Interactive map"
    >
      {mounted && (
        <MapContainer
          center={initialBounds ? undefined : center}
          zoom={initialBounds ? undefined : zoom}
          bounds={initialBounds}
          boundsOptions={{ padding: [40, 40] }}
          className={styles.mapContainer}
          scrollWheelZoom={interactive}
          dragging={interactive}
          zoomControl={interactive}
          doubleClickZoom={interactive}
          touchZoom={interactive}
          attributionControl={true}
        >
          <TileLayer url={OSM_TILE_URL} attribution={OSM_ATTRIBUTION} />

          <MapViewController
            center={center}
            zoom={zoom}
            fitBounds={block.fitBounds}
            markers={block.markers}
            routes={block.routes}
          />

          {block.markers?.map((marker) => (
            <Marker
              key={marker.id}
              position={[marker.lat, marker.lng]}
              icon={getOrCreateIcon(marker.color)}
              eventHandlers={
                marker.clickAction
                  ? {
                      click: () =>
                        handleMarkerClick(marker.id, marker.clickAction!),
                    }
                  : undefined
              }
            >
              {(marker.label || marker.description) && (
                <Popup>
                  {marker.label && (
                    <strong className={styles.popupTitle}>
                      {marker.icon && (
                        <span className={styles.popupIcon}>{marker.icon}</span>
                      )}
                      {marker.label}
                    </strong>
                  )}
                  {marker.description && (
                    <p className={styles.popupDescription}>
                      {marker.description}
                    </p>
                  )}
                </Popup>
              )}
            </Marker>
          ))}

          {block.routes?.map((route) => (
            <Polyline
              key={route.id}
              positions={route.points.map(([lat, lng]) => [lat, lng])}
              pathOptions={{
                color: route.color ?? PRIMARY_COLOR,
                weight: route.weight ?? 3,
                dashArray: route.dashed ? "8 4" : undefined,
              }}
            />
          ))}
        </MapContainer>
      )}

      {!mounted && (
        <div className={styles.skeleton}>
          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" />
            <circle cx="12" cy="9" r="2.5" />
          </svg>
          <span>Loading map...</span>
        </div>
      )}
    </div>
  );
}
