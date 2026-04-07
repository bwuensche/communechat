import type { ApprovalBlock as ApprovalBlockType } from "@commune/types";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ComponentBlocks.module.css";

interface ApprovalBlockProps {
  block: ApprovalBlockType;
  messageId: string;
  channelId: string;
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case "approved":
      return styles.approvalStatusBadgeApproved ?? "";
    case "rejected":
      return styles.approvalStatusBadgeRejected ?? "";
    case "expired":
      return styles.approvalStatusBadgeExpired ?? "";
    default:
      return styles.approvalStatusBadgePending ?? "";
  }
}

function getBorderClass(status: string): string {
  switch (status) {
    case "approved":
      return styles.approvalBlockApproved ?? "";
    case "rejected":
      return styles.approvalBlockRejected ?? "";
    case "expired":
      return styles.approvalBlockExpired ?? "";
    default:
      return styles.approvalBlockPending ?? "";
  }
}

export function ApprovalBlock({
  block,
  messageId,
  channelId,
}: ApprovalBlockProps) {
  const sendComponentInteraction = useMessagesStore(
    (s) => s.sendComponentInteraction,
  );

  const handleApprove = () => {
    sendComponentInteraction(
      messageId,
      channelId,
      block.approveAction,
      "button",
    );
  };

  const handleReject = () => {
    sendComponentInteraction(
      messageId,
      channelId,
      block.rejectAction,
      "button",
    );
  };

  const isPending = block.status === "pending";
  const allSigners = [...(block.approvedBy ?? []), ...(block.rejectedBy ?? [])];

  return (
    <div className={`${styles.approvalBlock} ${getBorderClass(block.status)}`}>
      <div className={styles.approvalTitle}>
        {block.title}
        <span
          className={`${styles.approvalStatusBadge} ${getStatusBadgeClass(block.status)}`}
        >
          {block.status}
        </span>
      </div>

      {block.summary && (
        <div className={styles.approvalSummary}>{block.summary}</div>
      )}

      {block.codePreview && (
        <div className={styles.approvalCodeBlock}>
          {block.codePreview.split("\n").map((line, i) => {
            const isAdd = line.startsWith("+");
            const isDel = line.startsWith("-");
            const isMeta =
              line.startsWith("@@") ||
              line.startsWith("---") ||
              line.startsWith("+++");
            return (
              <span
                key={i}
                className={
                  isAdd && !isMeta
                    ? styles.approvalDiffAdd
                    : isDel && !isMeta
                      ? styles.approvalDiffDel
                      : isMeta
                        ? styles.approvalDiffMeta
                        : undefined
                }
              >
                {line}
                {"\n"}
              </span>
            );
          })}
        </div>
      )}

      {allSigners.length > 0 && (
        <div className={styles.approvalSigners}>
          <div className={styles.approvalSignerAvatars}>
            {allSigners.map((signer, i) => (
              <div key={i} className={styles.approvalSignerPip} title={signer}>
                {signer.slice(0, 2).toUpperCase()}
              </div>
            ))}
          </div>
          <span>
            {block.approvedBy?.length ?? 0}/{block.requiredApprovals ?? 1}{" "}
            approvals
          </span>
        </div>
      )}

      {isPending && (
        <div className={styles.approvalActions}>
          <button
            type="button"
            className={`${styles.approvalBtn} ${styles.approvalBtnApprove}`}
            onClick={handleApprove}
          >
            Approve
          </button>
          <button
            type="button"
            className={`${styles.approvalBtn} ${styles.approvalBtnReject}`}
            onClick={handleReject}
          >
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
