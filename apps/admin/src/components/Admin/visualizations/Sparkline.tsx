/**
 * Sparkline Component
 * Inline SVG trend chart for stat cards
 *
 * @example
 * <Sparkline
 *   data={[10, 15, 12, 18, 22, 25, 28]}
 *   trend="up"
 *   percentChange={12.5}
 * />
 */

import { useMemo, useId } from "react";
import styles from "./Visualizations.module.css";

// ============================================================================
// Types
// ============================================================================

interface SparklineProps {
  /** Array of values (7 days recommended) */
  data: number[];
  /** Width of the sparkline */
  width?: number;
  /** Height of the sparkline */
  height?: number;
  /** Trend direction */
  trend?: "up" | "down" | "flat";
  /** Percentage change to display */
  percentChange?: number;
  /** Whether to show the trend indicator */
  showTrend?: boolean;
  /** Whether to animate on mount */
  animate?: boolean;
  /** Additional class name */
  className?: string;
}

// ============================================================================
// Component
// ============================================================================

export function Sparkline({
  data,
  width = 120,
  height = 40,
  trend = "flat",
  percentChange = 0,
  showTrend = true,
  animate = true,
  className = "",
}: SparklineProps) {
  const gradientId = useId();

  // Calculate path and points
  const { linePath, areaPath, endPoint } = useMemo(() => {
    if (data.length === 0) {
      return { linePath: "", areaPath: "", endPoint: { x: 0, y: height / 2 } };
    }

    const max = Math.max(...data);
    const min = Math.min(...data);
    const range = max - min || 1;
    const padding = 4; // Padding from edges

    const points = data.map((value, index) => {
      const x = (index / (data.length - 1)) * width;
      const y =
        padding +
        (height - padding * 2) -
        ((value - min) / range) * (height - padding * 2);
      return { x, y };
    });

    // Create SVG path
    const linePath = points
      .map((p, i) => (i === 0 ? `M${p.x},${p.y}` : `L${p.x},${p.y}`))
      .join(" ");

    // Create area path (closed shape for gradient fill)
    const areaPath = `${linePath} L${width},${height} L0,${height} Z`;

    const endPoint = points[points.length - 1] || { x: 0, y: height / 2 };

    return { linePath, areaPath, endPoint };
  }, [data, width, height]);

  // Trend arrow and color
  const trendConfig = {
    up: { arrow: "↑", color: "var(--color-success-500)" },
    down: { arrow: "↓", color: "var(--color-error-500)" },
    flat: { arrow: "→", color: "var(--color-text-secondary)" },
  };

  const { arrow, color } = trendConfig[trend];

  return (
    <div className={`${styles.sparklineContainer} ${className}`}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={styles.sparklineSvg}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop
              offset="0%"
              stopColor="var(--color-primary-500)"
              stopOpacity="0.3"
            />
            <stop
              offset="100%"
              stopColor="var(--color-primary-500)"
              stopOpacity="0"
            />
          </linearGradient>
        </defs>

        {/* Area fill */}
        <path
          d={areaPath}
          fill={`url(#${gradientId})`}
          className={animate ? styles.sparklineArea : ""}
        />

        {/* Line */}
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-primary-500)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={animate ? styles.sparklineLine : ""}
          style={
            animate
              ? { strokeDasharray: width * 2, strokeDashoffset: width * 2 }
              : undefined
          }
        />

        {/* End dot */}
        <circle
          cx={endPoint.x}
          cy={endPoint.y}
          r="3"
          fill="var(--color-primary-500)"
          className={animate ? styles.sparklineDot : ""}
        />
      </svg>

      {/* Trend indicator */}
      {showTrend && (
        <div className={styles.sparklineTrend} style={{ color }}>
          <span className={styles.sparklineTrendArrow}>{arrow}</span>
          <span className={styles.sparklineTrendValue}>
            {Math.abs(percentChange).toFixed(1)}%
          </span>
        </div>
      )}
    </div>
  );
}

export default Sparkline;
