import type { StatDeltaBlock as StatDeltaBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface StatDeltaBlockProps {
  block: StatDeltaBlockType;
  messageId: string;
  channelId: string;
}

function getDeltaPillClass(delta: number, deltaIsGood?: boolean): string {
  const isPositive = delta >= 0;
  // If deltaIsGood is false, positive delta = bad (e.g. error rate went up)
  const isGood = deltaIsGood === false ? !isPositive : isPositive;
  return isGood
    ? (styles.statDeltaPillPositive ?? "")
    : (styles.statDeltaPillNegative ?? "");
}

function getDeltaArrow(delta: number): string {
  if (delta > 0) return "↑";
  if (delta < 0) return "↓";
  return "→";
}

export function StatDeltaBlock({ block }: StatDeltaBlockProps) {
  const columns = block.columns ?? 3;
  const gridStyle = { gridTemplateColumns: `repeat(${columns}, 1fr)` };

  return (
    <div className={styles.statDeltaBlock}>
      {block.title && (
        <div className={styles.statDeltaTitle}>{block.title}</div>
      )}
      <div className={styles.statDeltaGrid} style={gridStyle}>
        {block.stats.map((stat, i) => {
          const deltaUnit = stat.deltaUnit ?? "%";
          const absValue = Math.abs(stat.delta);
          const pillClass = getDeltaPillClass(stat.delta, stat.deltaIsGood);
          return (
            <div key={i} className={styles.statTile}>
              {stat.icon && (
                <span className={styles.statIcon}>{stat.icon}</span>
              )}
              <div className={styles.statLabel}>{stat.label}</div>
              <div className={styles.statValue}>
                {stat.value}
                {stat.unit && (
                  <span className={styles.statUnit}>{stat.unit}</span>
                )}
              </div>
              <div className={`${styles.statDeltaPill} ${pillClass}`}>
                {getDeltaArrow(stat.delta)}
                {absValue}
                {deltaUnit}
              </div>
              {stat.subtext && (
                <div className={styles.statSubtext}>{stat.subtext}</div>
              )}
            </div>
          );
        })}
      </div>
      {block.period && <div className={styles.statPeriod}>{block.period}</div>}
    </div>
  );
}
