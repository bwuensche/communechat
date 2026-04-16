// F031: Feedback Trigger Component
// Floating button to open the feedback modal

import { useShallow } from "zustand/react/shallow";
import { useFeedbackStore } from "../../../stores/feedback";
import styles from "./FeedbackTrigger.module.css";

export function FeedbackTrigger() {
  const { openModal, isModalOpen } = useFeedbackStore(
    useShallow((s) => ({ openModal: s.openModal, isModalOpen: s.isModalOpen })),
  );

  // Don't show trigger when modal is open
  if (isModalOpen) return null;

  return (
    <button
      className={styles.trigger}
      onClick={() => openModal()}
      aria-label="Send feedback"
      title="Send feedback"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        <path d="M12 7v4" />
        <path d="M12 15h.01" />
      </svg>
      <span className={styles.label}>Feedback</span>
    </button>
  );
}
