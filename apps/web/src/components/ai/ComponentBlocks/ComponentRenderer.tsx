import { lazy, Suspense } from "react";
import type { ComponentMessage } from "@commune/types";
import { TextBlock } from "./TextBlock";
import { SectionBlock } from "./SectionBlock";
import { ActionsBlock } from "./ActionsBlock";
import { MediaGallery } from "./MediaGallery";
import { SeparatorBlock } from "./SeparatorBlock";
import { CodeBlock } from "./CodeBlock";
import { TableBlock } from "./TableBlock";
import { CardBlock } from "./CardBlock";
import { ListBlock } from "./ListBlock";
import { ProgressBlock } from "./ProgressBlock";
import { AlertBlock } from "./AlertBlock";
import { BadgeGroup } from "./BadgeGroup";
import { AccordionBlock } from "./AccordionBlock";
import { SvgBlock } from "./SvgBlock";
import { StatDeltaBlock } from "./StatDeltaBlock";
import { ComparisonBlock } from "./ComparisonBlock";
import { TimelineBlock } from "./TimelineBlock";
import { StepperBlock } from "./StepperBlock";
import { ApprovalBlock } from "./ApprovalBlock";
import { DiffViewerBlock } from "./DiffViewerBlock";
import { SparklineRowBlock } from "./SparklineRowBlock";
import { PollBlock } from "./PollBlock";
import { ChecklistBlock } from "./ChecklistBlock";
import { HeatmapCalendarBlock } from "./HeatmapCalendarBlock";
import styles from "./ComponentRenderer.module.css";

// Lazy-load MapBlock to avoid bundling Leaflet (~70KB) for non-map messages
const LazyMapBlock = lazy(() =>
  import("./MapBlock").then((m) => ({ default: m.MapBlock })),
);

function MapBlockSkeleton() {
  return (
    <div
      style={{
        width: "100%",
        height: 300,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--color-bg-sunken)",
        borderRadius: "var(--radius-default)",
        color: "var(--color-text-muted)",
        fontFamily: "var(--font-body)",
        fontSize: "var(--text-sm)",
      }}
    >
      Loading map...
    </div>
  );
}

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

const AGENT_COLORS = [
  "var(--color-agent-0)",
  "var(--color-agent-1)",
  "var(--color-agent-2)",
  "var(--color-agent-3)",
  "var(--color-agent-4)",
  "var(--color-agent-5)",
  "var(--color-agent-6)",
  "var(--color-agent-7)",
];

export function ComponentRenderer({
  components,
  messageId,
  channelId,
}: ComponentRendererProps) {
  const variantClass = getVariantClass(components.container?.variant);
  const accentColor = components.container?.accentColor;
  const agent = components.container?.agentIdentity;
  const agentColor = agent ? AGENT_COLORS[agent.colorIndex ?? 0] : undefined;

  const containerStyle: React.CSSProperties = {};
  if (accentColor) containerStyle.borderLeftColor = accentColor;
  if (agentColor && !accentColor) containerStyle.borderLeftColor = agentColor;
  if (agentColor)
    containerStyle.background = `color-mix(in srgb, ${agentColor} 5%, transparent)`;

  return (
    <div
      className={`${styles.container} ${variantClass}`}
      style={
        Object.keys(containerStyle).length > 0 ? containerStyle : undefined
      }
    >
      {agent && (
        <div className={styles.agentBadge}>
          <span
            className={styles.agentDot}
            style={{ backgroundColor: agentColor }}
          />
          <span className={styles.agentName}>{agent.displayName}</span>
        </div>
      )}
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
          case "card":
            return (
              <CardBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "list":
            return (
              <ListBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "progress":
            return <ProgressBlock key={i} block={block} />;
          case "alert":
            return <AlertBlock key={i} block={block} />;
          case "badge-group":
            return <BadgeGroup key={i} block={block} />;
          case "accordion":
            return <AccordionBlock key={i} block={block} />;
          case "svg":
            return (
              <SvgBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "stat-delta":
            return (
              <StatDeltaBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "comparison":
            return (
              <ComparisonBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "timeline":
            return (
              <TimelineBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "stepper":
            return (
              <StepperBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "approval":
            return (
              <ApprovalBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "diff-viewer":
            return (
              <DiffViewerBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "sparkline-row":
            return (
              <SparklineRowBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "poll":
            return (
              <PollBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "checklist":
            return (
              <ChecklistBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "heatmap-calendar":
            return (
              <HeatmapCalendarBlock
                key={i}
                block={block}
                messageId={messageId}
                channelId={channelId}
              />
            );
          case "map":
            return (
              <Suspense key={i} fallback={<MapBlockSkeleton />}>
                <LazyMapBlock
                  block={block}
                  messageId={messageId}
                  channelId={channelId}
                />
              </Suspense>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
