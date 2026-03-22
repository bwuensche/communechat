import type { DiffViewerBlock as DiffViewerBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface DiffViewerBlockProps {
  block: DiffViewerBlockType;
  messageId: string;
  channelId: string;
}

function getLineClass(type: string): string {
  switch (type) {
    case "added":
      return styles.diffLineAdded ?? "";
    case "removed":
      return styles.diffLineRemoved ?? "";
    case "hunk":
      return styles.diffLineHunk ?? "";
    default:
      return styles.diffLineContext ?? "";
  }
}

export function DiffViewerBlock({ block }: DiffViewerBlockProps) {
  const additions =
    block.additions ?? block.lines.filter((l) => l.type === "added").length;
  const deletions =
    block.deletions ?? block.lines.filter((l) => l.type === "removed").length;

  return (
    <div className={styles.diffViewer}>
      <div className={styles.diffHeader}>
        <span className={styles.diffFilename}>{block.filename ?? "diff"}</span>
        <div className={styles.diffStats}>
          <span className={styles.diffStatAdd}>+{additions}</span>
          <span className={styles.diffStatDel}>-{deletions}</span>
        </div>
      </div>
      <div className={styles.diffBody}>
        {block.lines.map((line, i) => (
          <div
            key={i}
            className={`${styles.diffLine} ${getLineClass(line.type)}`}
          >
            <span className={styles.diffLineNum}>
              {line.type !== "hunk" ? (line.oldLineNo ?? "") : ""}
            </span>
            <span className={styles.diffLineNum}>
              {line.type !== "hunk" ? (line.newLineNo ?? "") : ""}
            </span>
            <span className={styles.diffLineContent}>{line.content}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
