import type { CardBlock as CardBlockType } from "@commune/types";
import { ChatMarkdown } from "../../chat/ChatMarkdown";
import { ActionsBlock } from "./ActionsBlock";
import styles from "./ComponentBlocks.module.css";

interface CardBlockProps {
  block: CardBlockType;
  messageId: string;
  channelId: string;
}

export function CardBlock({ block, messageId, channelId }: CardBlockProps) {
  return (
    <div className={styles.cardBlock}>
      {block.thumbnail && (
        <img
          className={styles.cardThumbnail}
          src={block.thumbnail.url}
          alt={block.thumbnail.alt ?? ""}
        />
      )}
      <div className={styles.cardTitle}>{block.title}</div>
      {block.subtitle && (
        <div className={styles.cardSubtitle}>{block.subtitle}</div>
      )}
      {block.body && (
        <div className={styles.cardBody}>
          <ChatMarkdown content={block.body} />
        </div>
      )}
      {block.footerActions && block.footerActions.length > 0 && (
        <div className={styles.cardFooter}>
          <ActionsBlock
            elements={block.footerActions}
            messageId={messageId}
            channelId={channelId}
          />
        </div>
      )}
    </div>
  );
}
