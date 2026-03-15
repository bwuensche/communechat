import type { ComponentBlock, ContainerStyle } from "@commune/types";
import { ComponentRenderer } from "./ComponentRenderer";
import { SkeletonBlock } from "./skeletons/SkeletonBlock";
import skeletonStyles from "./skeletons/Skeleton.module.css";
import styles from "./ComponentRenderer.module.css";

export interface StreamingBlock {
  type: string;
  phase: "skeleton" | "partial" | "complete";
  data: Partial<ComponentBlock> | null;
}

export interface StreamingComponentState {
  phase: "skeleton" | "filling" | "complete";
  container?: ContainerStyle;
  blocks: StreamingBlock[];
}

interface StreamingComponentRendererProps {
  streaming: StreamingComponentState;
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

export function StreamingComponentRenderer({
  streaming,
  messageId,
  channelId,
}: StreamingComponentRendererProps) {
  const variantClass = getVariantClass(streaming.container?.variant);
  const accentColor = streaming.container?.accentColor;

  return (
    <div
      className={`${styles.container} ${variantClass}`}
      style={accentColor ? { borderLeftColor: accentColor } : undefined}
    >
      {streaming.blocks.map((block, i) => {
        if (block.phase === "skeleton") {
          return (
            <div key={i} className={skeletonStyles.blockEnter}>
              <SkeletonBlock type={block.type} />
            </div>
          );
        }

        if (block.phase === "complete" && block.data) {
          // Delegate to the static ComponentRenderer's block dispatch
          return (
            <div key={i} className={skeletonStyles.blockComplete}>
              <ComponentRenderer
                components={{
                  blocks: [block.data as ComponentBlock],
                }}
                messageId={messageId}
                channelId={channelId}
              />
            </div>
          );
        }

        // Partial: render skeleton with whatever data is available
        // For partial blocks, show the skeleton as a placeholder
        return (
          <div key={i} className={skeletonStyles.blockEnter}>
            <SkeletonBlock type={block.type} />
          </div>
        );
      })}
    </div>
  );
}
