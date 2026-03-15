import { useState } from "react";
import type { ButtonGroupElement as ButtonGroupElementType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface ButtonGroupElementProps {
  element: ButtonGroupElementType;
  messageId: string;
  channelId: string;
}

export function ButtonGroupElement({
  element,
  messageId,
  channelId,
}: ButtonGroupElementProps) {
  const [selected, setSelected] = useState(element.selected ?? null);
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleClick = (value: string) => {
    setSelected(value);
    sendComponentInteraction(
      messageId,
      channelId,
      element.action,
      "button-group",
      [value],
    );
  };

  return (
    <div className={styles.buttonGroup} role="group">
      {element.options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`${styles.buttonGroupOption} ${selected === option.value ? styles.buttonGroupSelected : ""}`}
          onClick={() => handleClick(option.value)}
          aria-pressed={selected === option.value}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
