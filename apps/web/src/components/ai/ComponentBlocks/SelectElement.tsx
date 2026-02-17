import type { SelectElement as SelectElementType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface SelectElementProps {
  element: SelectElementType;
  messageId: string;
  channelId: string;
}

export function SelectElement({
  element,
  messageId,
  channelId,
}: SelectElementProps) {
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (value) {
      sendComponentInteraction(messageId, channelId, element.action, "select", [
        value,
      ]);
    }
  };

  return (
    <div className={styles.selectWrapper}>
      <select
        className={styles.select}
        onChange={handleChange}
        disabled={element.disabled}
        defaultValue=""
      >
        <option value="" disabled>
          {element.placeholder || "Select..."}
        </option>
        {element.options.map((opt) => (
          <option key={opt.value} value={opt.value} title={opt.description}>
            {opt.label}
          </option>
        ))}
      </select>
      <span className={styles.selectArrow}>
        <svg width="10" height="6" viewBox="0 0 10 6" fill="currentColor">
          <path d="M0 0l5 6 5-6z" />
        </svg>
      </span>
    </div>
  );
}
