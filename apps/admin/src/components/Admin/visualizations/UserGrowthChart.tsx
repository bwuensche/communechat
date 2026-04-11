/**
 * User Growth Chart Component
 * 30-day registration trend area chart
 *
 * @example
 * <UserGrowthChart data={growthData} />
 */

import { useState, useMemo, memo, useId } from "react";
import styles from "./Visualizations.module.css";

// ============================================================================
// Types
// ============================================================================

interface DailyGrowthData {
  date: string;
  registrations: number;
}

interface UserGrowthChartProps {
  /** 30-day growth data */
  data: DailyGrowthData[];
  /** Chart width */
  width?: number;
  /** Chart height */
  height?: number;
  /** Whether to animate on mount */
  animate?: boolean;
  /** Additional class name */
  className?: string;
}

// ============================================================================
// Component
// ============================================================================

export const UserGrowthChart = memo(function UserGrowthChart({
  data,
  width = 600,
  height = 200,
  animate = true,
  className = "",
}: UserGrowthChartProps) {
  const gradientId = useId();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  const padding = { top: 20, right: 20, bottom: 30, left: 50 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;

  const { linePath, areaPath, points, max, yLabels } = useMemo(() => {
    if (data.length === 0) {
      return { linePath: "", areaPath: "", points: [], max: 0, yLabels: [] };
    }

    const values = data.map((d) => d.registrations);
    const max = Math.max(...values, 1);

    const getX = (index: number) =>
      padding.left + (index / (data.length - 1)) * chartWidth;
    const getY = (value: number) =>
      padding.top + chartHeight - (value / max) * chartHeight;

    const points = data.map((d, i) => ({
      x: getX(i),
      y: getY(d.registrations),
    }));

    const linePath = points
      .map((p, i) => (i === 0 ? `M${p.x},${p.y}` : `L${p.x},${p.y}`))
      .join(" ");

    const lastPoint = points[points.length - 1];
    const areaPath = lastPoint
      ? `${linePath} L${lastPoint.x},${padding.top + chartHeight} L${padding.left},${padding.top + chartHeight} Z`
      : "";

    const yLabels = [0, Math.round(max / 2), max];

    return { linePath, areaPath, points, max, yLabels };
  }, [data, chartWidth, chartHeight, padding]);

  const handleHover = (index: number | null, event?: React.MouseEvent) => {
    setHoveredIndex(index);
    if (event && index !== null) {
      const rect = (event.target as HTMLElement).getBoundingClientRect();
      setTooltipPos({ x: rect.left + rect.width / 2, y: rect.top });
    }
  };

  return (
    <div className={`${styles.growthChart} ${className}`}>
      <h3 className={styles.growthChartTitle}>User Registrations (30 Days)</h3>

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={styles.growthChartSvg}
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop
              offset="0%"
              stopColor="var(--color-primary-500)"
              stopOpacity="0.4"
            />
            <stop
              offset="100%"
              stopColor="var(--color-primary-950)"
              stopOpacity="0.1"
            />
          </linearGradient>
        </defs>

        {/* Grid lines */}
        {yLabels.map((label) => {
          const y = padding.top + chartHeight - (label / max) * chartHeight;
          return (
            <g key={label}>
              <line
                x1={padding.left}
                y1={y}
                x2={width - padding.right}
                y2={y}
                stroke="var(--color-border-subtle)"
                strokeDasharray="4,4"
              />
              <text
                x={padding.left - 10}
                y={y + 4}
                textAnchor="end"
                fill="var(--color-text-secondary)"
                fontSize="11"
                fontFamily="var(--font-mono)"
              >
                {label}
              </text>
            </g>
          );
        })}

        {/* Area fill */}
        <path
          d={areaPath}
          fill={`url(#${gradientId})`}
          className={animate ? styles.growthChartArea : ""}
        />

        {/* Line */}
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-primary-500)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={animate ? styles.growthChartLine : ""}
          style={
            animate
              ? {
                  strokeDasharray: chartWidth * 2,
                  strokeDashoffset: chartWidth * 2,
                }
              : undefined
          }
        />

        {/* Interactive hitboxes and dots */}
        {data.map((d, i) => (
          <g key={i}>
            {/* Invisible hitbox */}
            <rect
              x={(points[i]?.x ?? 0) - chartWidth / data.length / 2}
              y={padding.top}
              width={chartWidth / data.length}
              height={chartHeight}
              fill="transparent"
              onMouseEnter={(e) => handleHover(i, e)}
              onMouseLeave={() => handleHover(null)}
              style={{ cursor: "pointer" }}
            />

            {/* Visible dot on hover */}
            {hoveredIndex === i && points[i] && (
              <>
                <line
                  x1={points[i].x}
                  y1={points[i].y}
                  x2={points[i].x}
                  y2={padding.top + chartHeight}
                  stroke="var(--color-primary-500)"
                  strokeWidth="1"
                  strokeDasharray="4,4"
                  opacity="0.5"
                />
                <circle
                  cx={points[i].x}
                  cy={points[i].y}
                  r="6"
                  fill="var(--color-bg-elevated)"
                  stroke="var(--color-primary-500)"
                  strokeWidth="2"
                />
              </>
            )}
          </g>
        ))}

        {/* X-axis labels (every 5 days) */}
        {data
          .filter((_, i) => i % 5 === 0 || i === data.length - 1)
          .map((d) => {
            const originalIndex = data.indexOf(d);
            const x = points[originalIndex]?.x;
            if (!x) return null;
            return (
              <text
                key={originalIndex}
                x={x}
                y={height - 8}
                textAnchor="middle"
                fill="var(--color-text-secondary)"
                fontSize="10"
                fontFamily="var(--font-body)"
              >
                {new Date(d.date).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })}
              </text>
            );
          })}
      </svg>

      {/* Tooltip */}
      {hoveredIndex !== null && data[hoveredIndex] && (
        <div
          className={styles.growthChartTooltip}
          style={{
            position: "fixed",
            left: tooltipPos.x,
            top: tooltipPos.y - 60,
            transform: "translateX(-50%)",
          }}
        >
          <div className={styles.growthChartTooltipDate}>
            {new Date(data[hoveredIndex].date).toLocaleDateString("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
          </div>
          <div className={styles.growthChartTooltipValue}>
            {data[hoveredIndex].registrations} new users
          </div>
        </div>
      )}
    </div>
  );
});

export default UserGrowthChart;
