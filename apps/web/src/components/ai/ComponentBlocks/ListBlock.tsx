import type { ListBlock as ListBlockType } from "@commune/types";
import { ButtonElement } from "./ButtonElement";
import styles from "./ComponentBlocks.module.css";

interface ListBlockProps {
  block: ListBlockType;
  messageId: string;
  channelId: string;
}

export function ListBlock({ block, messageId, channelId }: ListBlockProps) {
  const Tag = block.style === "ordered" ? "ol" : "ul";

  return (
    <Tag className={styles.listBlock}>
      {block.items.map((item, i) => (
        <li key={i} className={styles.listItem}>
          {item.icon && (
            <span className={styles.listItemIcon} aria-hidden="true">
              {item.icon}
            </span>
          )}
          <div className={styles.listItemContent}>
            <span>{item.text}</span>
            {item.description && (
              <span className={styles.listItemDescription}>
                {item.description}
              </span>
            )}
          </div>
          {item.accessory && (
            <div className={styles.listItemAccessory}>
              <ButtonElement
                element={item.accessory}
                messageId={messageId}
                channelId={channelId}
              />
            </div>
          )}
        </li>
      ))}
    </Tag>
  );
}
