/**
 * Activity Heatmap Component
 * GitHub-style grid showing activity by hour and day
 *
 * @example
 * <ActivityHeatmap data={heatmapData} maxCount={100} />
 */

import { useState, useMemo, memo } from "react";
import styles from "./Visualizations.module.css";

// ============================================================================
// Types
// ============================================================================

interface HeatmapCell {
  dayOfWeek: number; // 0 = Sunday, 6 = Saturday
  hour: number; // 0-23
  count: number;
}

interface ActivityHeatmapProps {
  /** Heatmap data */
  data: HeatmapCell[];
  /** Maximum count for color scaling */
  maxCount?: number;
  /** Whether to animate cells */
  animate?: boolean;
  /** Additional class name */
  className?: string;
}

// ============================================================================
// Constants
// ============================================================================

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

// ============================================================================
// Component
// ============================================================================

export const ActivityHeatmap = memo(function ActivityHeatmap({
  data,
  maxCount: maxCountProp,
  animate = true,
  className = "",
}: ActivityHeatmapProps) {
  const [hoveredCell, setHoveredCell] = useState<HeatmapCell | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  // Calculate max count from data if not provided
  const maxCount = useMemo(() => {
    if (maxCountProp) return maxCountProp;
    return Math.max(...data.map((c) => c.count), 1);
  }, [data, maxCountProp]);

  // Create lookup map for O(1) access
  const dataMap = useMemo(() => {
    const map = new Map<string, HeatmapCell>();
    data.forEach((cell) => {
      map.set(`${cell.dayOfWeek}-${cell.hour}`, cell);
    });
    return map;
  }, [data]);

  // Get intensity color based on count
  const getColor = (count: number): string => {
    if (count === 0) return "var(--color-neutral-800)";
    const intensity = count / maxCount;
    if (intensity < 0.25) return "var(--color-primary-950)";
    if (intensity < 0.5) return "var(--color-primary-800)";
    if (intensity < 0.75) return "var(--color-primary-600)";
    return "var(--color-primary-500)";
  };

  const handleCellHover = (
    cell: HeatmapCell | null,
    event?: React.MouseEvent,
  ) => {
    setHoveredCell(cell);
    if (event && cell) {
      const rect = (event.target as HTMLElement).getBoundingClientRect();
      setTooltipPos({ x: rect.left + rect.width / 2, y: rect.top });
    }
  };

  return (
    <div className={`${styles.heatmap} ${className}`}>
      {/* Header */}
      <div className={styles.heatmapHeader}>
        <h3 className={styles.heatmapTitle}>Activity Heatmap</h3>

        {/* Legend */}
        <div className={styles.heatmapLegend}>
          <span className={styles.heatmapLegendLabel}>Less</span>
          {[0, 0.25, 0.5, 0.75, 1].map((intensity, i) => (
            <div
              key={i}
              className={styles.heatmapLegendCell}
              style={{ backgroundColor: getColor(intensity * maxCount) }}
            />
          ))}
          <span className={styles.heatmapLegendLabel}>More</span>
        </div>
      </div>

      {/* Grid container */}
      <div className={styles.heatmapGridContainer}>
        <div className={styles.heatmapGrid}>
          {/* Hour labels (top) */}
          <div className={styles.heatmapHourLabels}>
            <div className={styles.heatmapCorner} /> {/* Empty corner */}
            {HOURS.filter((h) => h % 3 === 0).map((hour) => (
              <div
                key={`hour-${hour}`}
                className={styles.heatmapHourLabel}
                style={{ gridColumn: hour + 2 }}
              >
                {hour.toString().padStart(2, "0")}
              </div>
            ))}
          </div>

          {/* Day rows with cells */}
          {DAYS.map((day, dayIndex) => (
            <div key={day} className={styles.heatmapRow}>
              {/* Day label */}
              <div className={styles.heatmapDayLabel}>{day}</div>

              {/* Hour cells */}
              {HOURS.map((hour) => {
                const cell = dataMap.get(`${dayIndex}-${hour}`);
                const count = cell?.count ?? 0;

                return (
                  <div
                    key={`${dayIndex}-${hour}`}
                    className={`${styles.heatmapCell} ${animate ? styles.heatmapCellAnimated : ""}`}
                    style={{
                      backgroundColor: getColor(count),
                      animationDelay: animate
                        ? `${(dayIndex * 24 + hour) * 5}ms`
                        : undefined,
                    }}
                    onMouseEnter={(e) =>
                      handleCellHover({ dayOfWeek: dayIndex, hour, count }, e)
                    }
                    onMouseLeave={() => handleCellHover(null)}
                    role="gridcell"
                    aria-label={`${day} at ${hour}:00 - ${count} actions`}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {/* Tooltip */}
        {hoveredCell && (
          <div
            className={styles.heatmapTooltip}
            style={{
              position: "fixed",
              left: tooltipPos.x,
              top: tooltipPos.y - 50,
              transform: "translateX(-50%)",
            }}
          >
            <div className={styles.heatmapTooltipTime}>
              {DAYS[hoveredCell.dayOfWeek]} at{" "}
              {hoveredCell.hour.toString().padStart(2, "0")}:00
            </div>
            <div className={styles.heatmapTooltipCount}>
              {hoveredCell.count.toLocaleString()} actions
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export default ActivityHeatmap;
