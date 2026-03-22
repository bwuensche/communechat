import { useMemo } from "react";
import type { HeatmapCalendarBlock as HeatmapCalendarBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface HeatmapCalendarBlockProps {
  block: HeatmapCalendarBlockType;
  messageId: string;
  channelId: string;
}

const DAY_LABELS = ["", "M", "", "W", "", "F", ""];
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function getIntensityClass(value: number, max: number): string {
  if (value === 0) return styles.heatmapCellL0 ?? "";
  const pct = value / max;
  if (pct <= 0.25) return styles.heatmapCellL1 ?? "";
  if (pct <= 0.5) return styles.heatmapCellL2 ?? "";
  if (pct <= 0.75) return styles.heatmapCellL3 ?? "";
  return styles.heatmapCellL4 ?? "";
}

interface WeekData {
  days: Array<{ date: string; value: number; label?: string } | null>;
  monthLabel?: string;
}

function buildWeeks(data: HeatmapCalendarBlockType["data"]): {
  weeks: WeekData[];
  monthPositions: Array<{ label: string; weekIndex: number }>;
} {
  if (data.length === 0) return { weeks: [], monthPositions: [] };

  const dateMap = new Map(data.map((d) => [d.date, d]));

  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const firstDate = new Date(sorted[0]!.date);
  const lastDate = new Date(sorted[sorted.length - 1]!.date);

  // Start from the Sunday before the first date
  const start = new Date(firstDate);
  start.setDate(start.getDate() - start.getDay());

  const weeks: WeekData[] = [];
  const monthPositions: Array<{ label: string; weekIndex: number }> = [];
  let seenMonth = -1;

  const cursor = new Date(start);
  while (cursor <= lastDate || cursor.getDay() !== 0) {
    const week: WeekData = { days: [] };

    for (let d = 0; d < 7; d++) {
      const iso = cursor.toISOString().slice(0, 10);
      const point = dateMap.get(iso);
      const isInRange = cursor >= firstDate && cursor <= lastDate;

      if (isInRange) {
        week.days.push({
          date: iso,
          value: point?.value ?? 0,
          label: point?.label,
        });
      } else {
        week.days.push(null);
      }

      // Track month label for first week that has a day in a new month
      const month = cursor.getMonth();
      if (d === 0 && month !== seenMonth && isInRange) {
        seenMonth = month;
        monthPositions.push({
          label: MONTH_NAMES[month] ?? "",
          weekIndex: weeks.length,
        });
      }

      cursor.setDate(cursor.getDate() + 1);
      if (d === 6) break;
    }

    weeks.push(week);
  }

  return { weeks, monthPositions };
}

export function HeatmapCalendarBlock({ block }: HeatmapCalendarBlockProps) {
  const { weeks, monthPositions } = useMemo(
    () => buildWeeks(block.data),
    [block.data],
  );

  const maxValue = useMemo(
    () => Math.max(...block.data.map((d) => d.value), 1),
    [block.data],
  );

  if (block.data.length === 0) {
    return (
      <div className={styles.heatmapBlock}>
        {block.title && (
          <div className={styles.heatmapTitle}>{block.title}</div>
        )}
        <div className={styles.heatmapEmpty}>No activity data available.</div>
      </div>
    );
  }

  return (
    <div className={styles.heatmapBlock}>
      {block.title && <div className={styles.heatmapTitle}>{block.title}</div>}

      {/* Month labels */}
      {monthPositions.length > 0 && (
        <div className={styles.heatmapMonths} style={{ paddingLeft: "28px" }}>
          {monthPositions.map((mp, i) => {
            const nextIndex = monthPositions[i + 1]?.weekIndex ?? weeks.length;
            const span = nextIndex - mp.weekIndex;
            return (
              <span
                key={i}
                className={styles.heatmapMonth}
                style={{ width: `${span * 14}px`, display: "inline-block" }}
              >
                {mp.label}
              </span>
            );
          })}
        </div>
      )}

      <div className={styles.heatmapBody}>
        {/* Day of week labels */}
        <div className={styles.heatmapDayLabels}>
          {DAY_LABELS.map((label, i) => (
            <div key={i} className={styles.heatmapDayLabel}>
              {label}
            </div>
          ))}
        </div>

        {/* Grid of weeks */}
        <div className={styles.heatmapGrid}>
          {weeks.map((week, wi) => (
            <div key={wi} className={styles.heatmapWeek}>
              {week.days.map((day, di) =>
                day ? (
                  <div
                    key={di}
                    className={`${styles.heatmapCell} ${getIntensityClass(day.value, maxValue)}`}
                    title={
                      day.label ??
                      `${day.date}: ${day.value} ${block.unit ?? ""}`
                    }
                  />
                ) : (
                  <div
                    key={di}
                    className={`${styles.heatmapCell} ${styles.heatmapCellEmpty}`}
                  />
                ),
              )}
            </div>
          ))}
        </div>
      </div>

      <div className={styles.heatmapFooter}>
        <span className={styles.heatmapSummary}>{block.summary ?? ""}</span>
        <div className={styles.heatmapLegend}>
          <span>Less</span>
          <div className={`${styles.heatmapCell} ${styles.heatmapCellL0}`} />
          <div className={`${styles.heatmapCell} ${styles.heatmapCellL1}`} />
          <div className={`${styles.heatmapCell} ${styles.heatmapCellL2}`} />
          <div className={`${styles.heatmapCell} ${styles.heatmapCellL3}`} />
          <div className={`${styles.heatmapCell} ${styles.heatmapCellL4}`} />
          <span>More</span>
        </div>
      </div>
    </div>
  );
}
