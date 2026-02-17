import type { SectionBlock as SectionBlockType } from "@commune/types";
import { ChatMarkdown } from "../../chat/ChatMarkdown";
import { ButtonElement } from "./ButtonElement";
import styles from "./ComponentBlocks.module.css";

interface SectionBlockProps {
  block: SectionBlockType;
  messageId: string;
  channelId: string;
}

export function SectionBlock({
  block,
  messageId,
  channelId,
}: SectionBlockProps) {
  return (
    <div className={styles.sectionBlock}>
      <div className={styles.sectionContent}>
        {block.text && (
          <div className={styles.sectionText}>
            <ChatMarkdown content={block.text} />
          </div>
        )}
        {block.fields && block.fields.length > 0 && (
          <div className={styles.sectionFields}>
            {block.fields.map((field, i) => (
              <div key={i} className={styles.sectionField}>
                {field}
              </div>
            ))}
          </div>
        )}
      </div>
      {block.accessory && (
        <div className={styles.sectionAccessory}>
          {block.accessory.type === "thumbnail" ? (
            <img
              src={block.accessory.url}
              alt={block.accessory.alt || ""}
              className={styles.sectionThumbnail}
            />
          ) : (
            <ButtonElement
              element={block.accessory}
              messageId={messageId}
              channelId={channelId}
            />
          )}
        </div>
      )}
    </div>
  );
}
