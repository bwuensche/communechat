import { useState, useCallback } from "react";
import type { TextInputElement as TextInputElementType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface TextInputElementProps {
  element: TextInputElementType;
  messageId: string;
  channelId: string;
}

export function TextInputElement({
  element,
  messageId,
  channelId,
}: TextInputElementProps) {
  const [value, setValue] = useState("");
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const submit = useCallback(() => {
    if (!value.trim()) return;
    sendComponentInteraction(
      messageId,
      channelId,
      element.action,
      "text-input",
      [value],
    );
    setValue("");
  }, [value, messageId, channelId, element.action, sendComponentInteraction]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  return (
    <input
      type="text"
      className={styles.textInput}
      value={value}
      placeholder={element.placeholder}
      maxLength={element.maxLength}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={submit}
      aria-label={element.placeholder ?? element.action}
    />
  );
}
