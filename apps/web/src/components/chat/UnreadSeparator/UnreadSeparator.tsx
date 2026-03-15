// UnreadSeparator component (F035: Unread Messages Separator)
// Displays a Discord-style "NEW" line between read and unread messages

import styles from "./UnreadSeparator.module.css";

interface UnreadSeparatorProps {
  /**
   * Optional ref to scroll to when separator is rendered
   */
  separatorRef?: React.RefObject<HTMLDivElement | null>;
}

export function UnreadSeparator({ separatorRef }: UnreadSeparatorProps) {
  return (
    <div
      ref={separatorRef}
      className={styles.container}
      role="separator"
      aria-label="New messages below"
    >
      <span className={styles.line} />
      <span className={styles.label}>NEW</span>
      <span className={styles.line} />
    </div>
  );
}
