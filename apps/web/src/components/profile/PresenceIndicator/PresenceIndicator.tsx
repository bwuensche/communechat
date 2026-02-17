// PresenceIndicator component (F008)
// Displays a colored dot indicating user's online status

import { useEffect, useRef, useState } from "react";
import type { PresenceStatus, PresenceActivity } from "@commune/types";
import { formatPresenceTooltip } from "../../../stores/presence";
import styles from "./PresenceIndicator.module.css";

interface PresenceIndicatorProps {
  status: PresenceStatus;
  size?: "sm" | "md" | "lg";
  showBorder?: boolean;
  className?: string;
  /** Custom status text (e.g., "🏖️ On vacation") */
  customStatus?: string | null;
  /** Current activity (e.g., "In #general voice") */
  activity?: PresenceActivity | null;
  /** Optional override for tooltip text */
  tooltipOverride?: string;
  /** Enable transition animations when status changes */
  animateChanges?: boolean;
}

export function PresenceIndicator({
  status,
  size = "md",
  showBorder = true,
  className = "",
  customStatus,
  activity,
  tooltipOverride,
  animateChanges = true,
}: PresenceIndicatorProps) {
  const [animationClass, setAnimationClass] = useState("");
  const prevStatusRef = useRef<PresenceStatus | null>(null);

  // Track status changes for animations
  useEffect(() => {
    if (!animateChanges || prevStatusRef.current === null) {
      prevStatusRef.current = status;
      return;
    }

    const prevStatus = prevStatusRef.current;
    prevStatusRef.current = status;

    // Determine animation type based on status transition
    if (prevStatus === "offline" && status !== "offline") {
      // Coming online
      setAnimationClass(styles.comingOnline ?? "");
    } else if (prevStatus !== "offline" && status === "offline") {
      // Going offline
      setAnimationClass(styles.goingOffline ?? "");
    } else if (prevStatus !== status) {
      // Status changed (e.g., online -> idle)
      setAnimationClass(styles.statusChanged ?? "");
    }

    // Clear animation class after animation completes
    const timer = setTimeout(() => setAnimationClass(""), 500);
    return () => clearTimeout(timer);
  }, [status, animateChanges]);

  const statusClass = styles[status] || styles.offline;
  const sizeClass = styles[size];
  const borderClass = showBorder ? styles.withBorder : "";

  const tooltip =
    tooltipOverride || formatPresenceTooltip(status, customStatus, activity);

  return (
    <span
      className={`${styles.indicator} ${statusClass} ${sizeClass} ${borderClass} ${animationClass} ${className}`}
      role="status"
      aria-label={tooltip}
      title={tooltip}
    />
  );
}
