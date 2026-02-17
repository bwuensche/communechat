import { ChatMarkdown } from "../../chat/ChatMarkdown";
import styles from "./ComponentBlocks.module.css";

interface TextBlockProps {
  text: string;
}

export function TextBlock({ text }: TextBlockProps) {
  return (
    <div className={styles.textBlock}>
      <ChatMarkdown content={text} />
    </div>
  );
}
