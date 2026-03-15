import type { BadgeGroupBlock } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface BadgeGroupProps {
  block: BadgeGroupBlock;
}

export function BadgeGroup({ block }: BadgeGroupProps) {
  return (
    <div className={styles.badgeGroup}>
      {block.badges.map((badge, i) => (
        <span
          key={i}
          className={styles.badge}
          style={
            badge.color
              ? {
                  backgroundColor: badge.color,
                  color: "var(--color-text-inverse)",
                }
              : undefined
          }
        >
          {badge.label}
        </span>
      ))}
    </div>
  );
}
