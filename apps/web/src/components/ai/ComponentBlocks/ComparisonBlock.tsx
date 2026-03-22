import type { ComparisonBlock as ComparisonBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface ComparisonBlockProps {
  block: ComparisonBlockType;
  messageId: string;
  channelId: string;
}

export function ComparisonBlock({ block }: ComparisonBlockProps) {
  const totalForBar = (attr: {
    valueA: string | number;
    valueB: string | number;
  }) => {
    const a = Number(attr.valueA) || 0;
    const b = Number(attr.valueB) || 0;
    return a + b || 1;
  };

  return (
    <div className={styles.comparisonBlock}>
      <div className={styles.comparisonHeader}>
        <div className={styles.comparisonSubject}>
          {block.subjectA.avatar && (
            <div className={styles.comparisonAvatar}>
              {block.subjectA.avatar}
            </div>
          )}
          <span className={styles.comparisonSubjectName}>
            {block.subjectA.label}
          </span>
        </div>
        <div className={styles.comparisonVs}>vs</div>
        <div
          className={`${styles.comparisonSubject} ${styles.comparisonSubjectRight}`}
        >
          <span className={styles.comparisonSubjectName}>
            {block.subjectB.label}
          </span>
          {block.subjectB.avatar && (
            <div className={styles.comparisonAvatar}>
              {block.subjectB.avatar}
            </div>
          )}
        </div>
      </div>

      <div className={styles.comparisonRows}>
        {block.attributes.map((attr, i) => {
          if (attr.type === "bar") {
            const total = totalForBar(attr);
            const pctA = (Number(attr.valueA) / total) * 100;
            const pctB = (Number(attr.valueB) / total) * 100;
            return (
              <div key={i} className={styles.comparisonBarContainer}>
                <div
                  className={`${styles.comparisonBarTrack} ${styles.comparisonBarTrackLeft}`}
                >
                  <div
                    className={`${styles.comparisonBarFill} ${styles.comparisonBarFillA}`}
                    style={{ width: `${pctA}%` }}
                  />
                </div>
                <div className={styles.comparisonAttr}>{attr.label}</div>
                <div className={styles.comparisonBarTrack}>
                  <div
                    className={`${styles.comparisonBarFill} ${styles.comparisonBarFillB}`}
                    style={{ width: `${pctB}%` }}
                  />
                </div>
              </div>
            );
          }

          const aWins = attr.winner === "a";
          const bWins = attr.winner === "b";

          return (
            <div
              key={i}
              className={`${styles.comparisonRow} ${i % 2 === 0 ? styles.comparisonRowAlt : ""}`}
            >
              <div
                className={`${styles.comparisonCell} ${
                  aWins
                    ? styles.comparisonCellWinner
                    : attr.winner
                      ? styles.comparisonCellLoser
                      : ""
                }`}
              >
                {attr.valueA}
              </div>
              <div className={styles.comparisonAttr}>{attr.label}</div>
              <div
                className={`${styles.comparisonCell} ${styles.comparisonCellRight} ${
                  bWins
                    ? styles.comparisonCellWinner
                    : attr.winner
                      ? styles.comparisonCellLoser
                      : ""
                }`}
              >
                {attr.valueB}
              </div>
            </div>
          );
        })}
      </div>

      {block.verdict && (
        <div className={styles.comparisonVerdict}>{block.verdict}</div>
      )}
    </div>
  );
}
