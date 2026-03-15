import { useState } from "react";
import type { CheckboxElement as CheckboxElementType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface CheckboxElementProps {
  element: CheckboxElementType;
  messageId: string;
  channelId: string;
}

export function CheckboxElement({
  element,
  messageId,
  channelId,
}: CheckboxElementProps) {
  const [checked, setChecked] = useState(element.checked ?? false);
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newChecked = e.target.checked;
    setChecked(newChecked);
    sendComponentInteraction(messageId, channelId, element.action, "checkbox", [
      String(newChecked),
    ]);
  };

  const id = `checkbox-${element.action}-${messageId}`;

  return (
    <label className={styles.checkboxWrapper} htmlFor={id}>
      <input
        type="checkbox"
        id={id}
        className={styles.checkboxInput}
        checked={checked}
        onChange={handleChange}
      />
      <span className={styles.checkboxLabel}>{element.label}</span>
    </label>
  );
}
