import type { SparklineRowBlock as SparklineRowBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface SparklineRowBlockProps {
  block: SparklineRowBlockType;
  messageId: string;
  channelId: string;
}

function buildSparklinePath(
  values: number[],
  width: number,
  height: number,
): { line: string; area: string } {
  if (values.length < 2) return { line: "", area: "" };

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const padding = 2;

  const pts = values.map((v, i) => {
    const x = padding + (i / (values.length - 1)) * (width - padding * 2);
    const y = padding + ((max - v) / range) * (height - padding * 2);
    return { x, y };
  });

  const firstPt = pts[0]!;
  const lastPt = pts[pts.length - 1]!;

  const line = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const area = `${line} L ${lastPt.x.toFixed(1)} ${height} L ${firstPt.x.toFixed(1)} ${height} Z`;

  return { line, area };
}

function getTrendClass(isGood?: boolean, trend?: string): string {
  if (isGood === undefined) {
    if (trend === "up") return styles.sparklineTrendGood ?? "";
    if (trend === "down") return styles.sparklineTrendBad ?? "";
    return "";
  }
  return isGood
    ? (styles.sparklineTrendGood ?? "")
    : (styles.sparklineTrendBad ?? "");
}

function getSparklineColor(color?: string): string {
  switch (color) {
    case "success":
      return "var(--color-success-500)";
    case "warning":
      return "var(--color-warning-500)";
    case "error":
      return "var(--color-error-500)";
    default:
      return "var(--color-primary-500)";
  }
}

const SVG_W = 80;
const SVG_H = 32;

export function SparklineRowBlock({ block }: SparklineRowBlockProps) {
  return (
    <div className={styles.sparklineRowBlock}>
      {block.title && (
        <div className={styles.sparklineRowTitle}>{block.title}</div>
      )}
      <div
        className={styles.sparklineRow}
        style={{ gridTemplateColumns: `repeat(${block.metrics.length}, 1fr)` }}
      >
        {block.metrics.map((metric, i) => {
          const sparkColor = getSparklineColor(metric.color);
          const paths =
            metric.values && metric.values.length >= 2
              ? buildSparklinePath(metric.values, SVG_W, SVG_H)
              : null;

          return (
            <div key={i} className={styles.sparklineCell}>
              <div className={styles.sparklineTop}>
                <span className={styles.sparklineLabel}>{metric.label}</span>
                {metric.trendValue && (
                  <span
                    className={`${styles.sparklineTrend} ${getTrendClass(metric.trendIsGood, metric.trend)}`}
                  >
                    {metric.trendValue}
                  </span>
                )}
              </div>
              <div className={styles.sparklineValue}>
                {metric.value}
                {metric.unit && (
                  <span className={styles.sparklineUnit}>{metric.unit}</span>
                )}
              </div>
              {paths && (
                <svg
                  className={styles.sparklineSvg}
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path d={paths.area} fill={sparkColor} opacity="0.1" />
                  <path
                    d={paths.line}
                    fill="none"
                    stroke={sparkColor}
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </div>
          );
        })}
      </div>
      {block.timeLabel && (
        <div className={styles.sparklineTimeLabel}>{block.timeLabel}</div>
      )}
    </div>
  );
}
