import type { SeparatorBlock as SeparatorBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface SeparatorBlockProps {
  block: SeparatorBlockType;
}

export function SeparatorBlock({ block }: SeparatorBlockProps) {
  const spacingClass =
    block.spacing === "small"
      ? styles.separatorSmall
      : block.spacing === "large"
        ? styles.separatorLarge
        : "";

  const visibleClass = block.divider !== false ? styles.separatorVisible : "";

  return (
    <hr className={`${styles.separator} ${spacingClass} ${visibleClass}`} />
  );
}
