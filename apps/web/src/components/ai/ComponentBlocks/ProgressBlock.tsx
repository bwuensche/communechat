import type { ProgressBlock as ProgressBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface ProgressBlockProps {
  block: ProgressBlockType;
}

function getProgressVariantClass(variant?: string): string {
  switch (variant) {
    case "success":
      return styles.progressFillSuccess ?? "";
    case "warning":
      return styles.progressFillWarning ?? "";
    case "error":
      return styles.progressFillError ?? "";
    default:
      return styles.progressFillDefault ?? "";
  }
}

export function ProgressBlock({ block }: ProgressBlockProps) {
  const clampedValue = Math.min(100, Math.max(0, block.value));
  const variantClass = getProgressVariantClass(block.variant);

  return (
    <div className={styles.progressBlock}>
      {block.label && <div className={styles.progressLabel}>{block.label}</div>}
      <div
        className={styles.progressBar}
        role="progressbar"
        aria-valuenow={clampedValue}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={block.label}
      >
        <div
          className={`${styles.progressFill} ${variantClass}`}
          style={{ width: `${clampedValue}%` }}
        />
      </div>
      {block.status && (
        <div className={styles.progressStatus}>{block.status}</div>
      )}
    </div>
  );
}
