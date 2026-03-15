import type { AccordionBlock as AccordionBlockType } from "@commune/types";
import { ChatMarkdown } from "../../chat/ChatMarkdown";
import styles from "./ComponentBlocks.module.css";

interface AccordionBlockProps {
  block: AccordionBlockType;
}

export function AccordionBlock({ block }: AccordionBlockProps) {
  return (
    <div className={styles.accordionBlock}>
      {block.sections.map((section, i) => (
        <details
          key={i}
          className={styles.accordionSection}
          open={section.defaultOpen}
        >
          <summary className={styles.accordionSummary}>{section.title}</summary>
          <div className={styles.accordionContent}>
            <ChatMarkdown content={section.content} />
          </div>
        </details>
      ))}
    </div>
  );
}
