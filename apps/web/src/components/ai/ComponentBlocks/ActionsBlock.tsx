import type { ActionElement, ModalSpec } from "@commune/types";
import { ButtonElement } from "./ButtonElement";
import { SelectElement } from "./SelectElement";
import { TextInputElement } from "./TextInputElement";
import { CheckboxElement } from "./CheckboxElement";
import { ButtonGroupElement } from "./ButtonGroupElement";
import styles from "./ComponentBlocks.module.css";

interface ActionsBlockProps {
  elements: ActionElement[];
  messageId: string;
  channelId: string;
  modal?: ModalSpec;
}

export function ActionsBlock({
  elements,
  messageId,
  channelId,
  modal,
}: ActionsBlockProps) {
  return (
    <div className={styles.actionsBlock}>
      {elements.map((element, i) => {
        if (element.type === "button") {
          return (
            <ButtonElement
              key={i}
              element={element}
              messageId={messageId}
              channelId={channelId}
              modal={modal}
            />
          );
        }
        if (element.type === "select") {
          return (
            <SelectElement
              key={i}
              element={element}
              messageId={messageId}
              channelId={channelId}
            />
          );
        }
        if (element.type === "text-input") {
          return (
            <TextInputElement
              key={i}
              element={element}
              messageId={messageId}
              channelId={channelId}
            />
          );
        }
        if (element.type === "checkbox") {
          return (
            <CheckboxElement
              key={i}
              element={element}
              messageId={messageId}
              channelId={channelId}
            />
          );
        }
        if (element.type === "button-group") {
          return (
            <ButtonGroupElement
              key={i}
              element={element}
              messageId={messageId}
              channelId={channelId}
            />
          );
        }
        return null;
      })}
    </div>
  );
}
