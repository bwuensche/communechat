import type { ChecklistBlock as ChecklistBlockType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface ChecklistBlockProps {
  block: ChecklistBlockType;
  messageId: string;
  channelId: string;
}

export function ChecklistBlock({
  block,
  messageId,
  channelId,
}: ChecklistBlockProps) {
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleCheck = (itemId: string) => {
    sendComponentInteraction(
      messageId,
      channelId,
      block.checkAction,
      "button",
      [itemId],
    );
  };

  const handleSubmit = () => {
    if (block.submitAction) {
      sendComponentInteraction(
        messageId,
        channelId,
        block.submitAction,
        "button",
      );
    }
  };

  const progress = block.progress ?? {
    completed: block.items.filter((it) => it.checked).length,
    total: block.items.length,
  };
  const progressPct =
    progress.total > 0 ? (progress.completed / progress.total) * 100 : 0;

  const allRequiredChecked = block.items
    .filter((it) => it.required)
    .every((it) => it.checked);

  return (
    <div className={styles.checklistBlock}>
      <div className={styles.checklistHeader}>
        <div className={styles.checklistTitle}>
          {block.title ?? "Checklist"}
        </div>
        <div className={styles.checklistProgressText}>
          {progress.completed} / {progress.total}
        </div>
      </div>

      <div className={styles.checklistProgressBar}>
        <div
          className={styles.checklistProgressFill}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className={styles.checklistItems}>
        {block.items.map((item) => (
          <div
            key={item.id}
            className={`${styles.checklistItem} ${item.checked ? styles.checklistItemDone : ""}`}
          >
            <button
              type="button"
              className={`${styles.checklistCheckbox} ${item.checked ? styles.checklistCheckboxChecked : ""}`}
              onClick={() => handleCheck(item.id)}
              aria-checked={item.checked}
              aria-label={item.label}
            />
            <span className={styles.checklistItemLabel}>
              {item.label}
              {item.required && (
                <span
                  className={styles.checklistItemRequired}
                  aria-label="required"
                >
                  *
                </span>
              )}
            </span>
            {item.assignee && (
              <span className={styles.checklistItemAssignee}>
                {item.assignee}
              </span>
            )}
          </div>
        ))}
      </div>

      {block.submitAction && (
        <button
          type="button"
          className={`${styles.checklistSubmit} ${
            allRequiredChecked
              ? styles.checklistSubmitReady
              : styles.checklistSubmitDisabled
          }`}
          onClick={handleSubmit}
          disabled={!allRequiredChecked}
        >
          {block.submitLabel ?? "Submit"}
        </button>
      )}
    </div>
  );
}
