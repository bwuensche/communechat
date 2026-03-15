import type { AlertBlock as AlertBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface AlertBlockProps {
  block: AlertBlockType;
}

function getSeverityClass(severity: string): string {
  switch (severity) {
    case "warning":
      return styles.alertWarning ?? "";
    case "success":
      return styles.alertSuccess ?? "";
    case "error":
      return styles.alertError ?? "";
    default:
      return styles.alertInfo ?? "";
  }
}

export function AlertBlock({ block }: AlertBlockProps) {
  const severityClass = getSeverityClass(block.severity);

  return (
    <div
      className={`${styles.alertBlock} ${severityClass}`}
      role="alert"
      aria-live="polite"
    >
      {block.title && <div className={styles.alertTitle}>{block.title}</div>}
      <div>{block.text}</div>
    </div>
  );
}
