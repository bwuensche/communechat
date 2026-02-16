import type { ComponentMessage } from "@commune/types";
import { TextBlock } from "./TextBlock";
import { SectionBlock } from "./SectionBlock";
import { ActionsBlock } from "./ActionsBlock";
import { MediaGallery } from "./MediaGallery";
import { SeparatorBlock } from "./SeparatorBlock";
import { CodeBlock } from "./CodeBlock";
import { TableBlock } from "./TableBlock";
import styles from "./ComponentRenderer.module.css";

interface ComponentRendererProps {
  components: ComponentMessage;
  messageId: string;
  channelId: string;
}

function getVariantClass(variant?: string): string {
  switch (variant) {
    case "info":
      return styles.variantInfo ?? "";
    case "warning":
      return styles.variantWarning ?? "";
    case "success":
      return styles.variantSuccess ?? "";
    case "error":
      return styles.variantError ?? "";
    default:
      return styles.variantDefault ?? "";
  }
}

export function ComponentRenderer({
  components,
  messageId,
  channelId,
}: ComponentRendererProps) {
  const variantClass = getVariantClass(components.container?.variant);
  const accentColor = components.container?.accentColor;

  return (
    <div
      className={`${styles.container} ${variantClass}`}
      style={accentColor ? { borderLeftColor: accentColor } : undefined}
    >
      {components.blocks.map((block, i) => {
        switch (block.type) {
          case "text":
            return <TextBlock key={i} text={block.text} />;
          case "section":
            return (
              <SectionBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "actions":
            return (
              <ActionsBlock
                key={i}
                elements={block.elements}
                messageId={messageId}
                channelId={channelId}
                modal={components.modal}
              />
            );
          case "media-gallery":
            return <MediaGallery key={i} block={block} />;
          case "separator":
            return <SeparatorBlock key={i} block={block} />;
          case "code":
            return (
              <CodeBlock key={i} language={block.language} code={block.code} />
            );
          case "table":
            return <TableBlock key={i} block={block} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
