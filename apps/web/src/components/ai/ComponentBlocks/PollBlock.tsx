import type { PollBlock as PollBlockType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface PollBlockProps {
  block: PollBlockType;
  messageId: string;
  channelId: string;
}

export function PollBlock({ block, messageId, channelId }: PollBlockProps) {
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleVote = (optionId: string) => {
    if (block.status === "closed") return;
    sendComponentInteraction(messageId, channelId, block.voteAction, "button", [
      optionId,
    ]);
  };

  const maxPct = Math.max(...block.options.map((o) => o.percentage ?? 0), 1);

  return (
    <div className={styles.pollBlock}>
      <div className={styles.pollQuestion}>{block.question}</div>

      <div className={styles.pollOptions}>
        {block.options.map((option) => {
          const pct = option.percentage ?? 0;
          const isSelected = option.selected;
          const isClosed = block.status === "closed";

          return (
            <button
              key={option.id}
              type="button"
              className={`${styles.pollOption} ${isSelected ? styles.pollOptionSelected : ""}`}
              onClick={() => handleVote(option.id)}
              disabled={isClosed}
              aria-pressed={isSelected}
            >
              <div
                className={`${styles.pollBarFill} ${isSelected ? styles.pollBarFillPrimary : styles.pollBarFillDefault}`}
                style={{ width: `${(pct / maxPct) * 100}%` }}
              />
              <div className={styles.pollOptionContent}>
                <span className={styles.pollOptionLabel}>
                  {option.emoji && (
                    <span className={styles.pollOptionEmoji}>
                      {option.emoji}
                    </span>
                  )}
                  {option.label}
                </span>
                <span className={styles.pollOptionPct}>{pct}%</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className={styles.pollFooter}>
        <span>
          {block.totalVotes !== undefined ? `${block.totalVotes} votes` : ""}
          {block.status === "closed" ? " · Closed" : ""}
        </span>
        {block.expiresLabel && <span>{block.expiresLabel}</span>}
      </div>
    </div>
  );
}
