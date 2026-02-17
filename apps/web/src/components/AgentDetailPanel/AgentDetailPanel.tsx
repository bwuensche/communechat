// F045e: Agent Detail Panel
// Slide-out panel showing agent profile, activity, and artifacts

import { useState, useEffect } from "react";
import type { AgentProfile, Artifact, SubagentInfo } from "@commune/types";
import type { PresenceData } from "@commune/types";
import { usePresenceStore } from "../../stores/presence";
import { useArtifactStore } from "../../stores/artifacts";
import { useAuthStore } from "../../stores/auth";
import { useAgentStore } from "../../stores/agents";

function subagentStatusColor(status: string): string {
  switch (status) {
    case "running":
      return "var(--color-primary-400)";
    case "completed":
      return "var(--color-success-400)";
    case "error":
      return "var(--color-error-400)";
    default:
      return "var(--color-text-muted)";
  }
}
import styles from "./AgentDetailPanel.module.css";

interface AgentDetailPanelProps {
  agent: AgentProfile;
  serverId: string;
  onClose: () => void;
  onViewArtifact: (artifact: Artifact) => void;
}

export function AgentDetailPanel({
  agent,
  serverId,
  onClose,
  onViewArtifact,
}: AgentDetailPanelProps) {
  const { userPresence } = usePresenceStore();
  const { artifacts, fetchArtifacts } = useArtifactStore();
  const { deleteAgent, getSubagents } = useAgentStore();
  const userId = useAuthStore((s) => s.user?.id);
  const isOwner = userId === agent.ownerId;
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const presence: PresenceData | undefined = userPresence.get(agent.id);
  const status = presence?.status || "offline";
  const activity = presence?.agentActivity;
  const activityDetail = presence?.agentActivityDetail;
  const subagents = getSubagents(agent.id);

  // Fetch this agent's artifacts
  useEffect(() => {
    fetchArtifacts(serverId, { authorId: agent.id, limit: 5 });
  }, [serverId, agent.id, fetchArtifacts]);

  // Escape to close
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const handleDelete = async () => {
    try {
      await deleteAgent(agent.id);
      onClose();
    } catch {
      // Error handled by store
    }
  };

  const statusLabel =
    status === "busy"
      ? "Busy"
      : status === "online"
        ? "Online"
        : status === "idle"
          ? "Idle"
          : status === "dnd"
            ? "Do Not Disturb"
            : "Offline";

  const statusColorVar =
    status === "online"
      ? "var(--color-success-400)"
      : status === "busy"
        ? "var(--color-error-400)"
        : status === "idle"
          ? "var(--color-warning-400)"
          : "var(--color-text-muted)";

  return (
    <div
      className={styles.backdrop}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Agent: ${agent.displayName || agent.username}`}
    >
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <header className={styles.header}>
          <button
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close agent detail"
            type="button"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </header>

        {/* Profile */}
        <div className={styles.profile}>
          <div className={styles.avatarLarge}>
            {(agent.displayName || agent.username)[0]?.toUpperCase() || "?"}
          </div>
          <h2 className={styles.displayName}>
            {agent.displayName || agent.username}
          </h2>
          <span className={styles.username}>@{agent.username}</span>
          <div className={styles.statusRow}>
            <span
              className={styles.statusDot}
              style={{ backgroundColor: statusColorVar }}
            />
            <span className={styles.statusLabel}>{statusLabel}</span>
          </div>
        </div>

        {/* Current activity */}
        {activity && (
          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Current Activity</h3>
            <div className={styles.activityCard}>
              <span className={styles.activityText}>{activity}</span>
              {activityDetail && (
                <span className={styles.activityDetail}>{activityDetail}</span>
              )}
            </div>
          </div>
        )}

        {/* Subagents */}
        {subagents.length > 0 && (
          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Subagents</h3>
            <div className={styles.subagentList}>
              {subagents.map((sub, i) => (
                <div
                  key={sub.id}
                  className={styles.subagentRow}
                  style={{
                    borderLeftColor: subagentStatusColor(sub.status),
                    animationDelay: `${i * 50}ms`,
                  }}
                >
                  <span
                    className={`${styles.subagentDot} ${sub.status === "running" ? styles.subagentDotPulse : ""}`}
                    style={{ backgroundColor: subagentStatusColor(sub.status) }}
                  />
                  <span className={styles.subagentName}>{sub.name}</span>
                  <span className={styles.subagentActivity}>
                    {sub.activity || sub.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Description */}
        {agent.agentMeta?.description && (
          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>About</h3>
            <p className={styles.description}>{agent.agentMeta.description}</p>
          </div>
        )}

        {/* Capabilities */}
        {agent.agentMeta?.capabilities &&
          agent.agentMeta.capabilities.length > 0 && (
            <div className={styles.section}>
              <h3 className={styles.sectionTitle}>Capabilities</h3>
              <div className={styles.capabilities}>
                {agent.agentMeta.capabilities.map((cap) => (
                  <span key={cap} className={styles.capabilityTag}>
                    {cap}
                  </span>
                ))}
              </div>
            </div>
          )}

        {/* Recent Artifacts */}
        {artifacts.length > 0 && (
          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Recent Artifacts</h3>
            <div className={styles.artifactList}>
              {artifacts.slice(0, 5).map((artifact) => (
                <button
                  key={artifact.id}
                  className={styles.artifactItem}
                  onClick={() => onViewArtifact(artifact)}
                  type="button"
                >
                  <span className={styles.artifactTypeTag}>
                    {artifact.type}
                  </span>
                  <span className={styles.artifactTitle}>{artifact.title}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Owner actions */}
        {isOwner && (
          <div className={styles.section}>
            {!showDeleteConfirm ? (
              <button
                className={styles.deleteButton}
                onClick={() => setShowDeleteConfirm(true)}
                type="button"
              >
                Delete Agent
              </button>
            ) : (
              <div className={styles.confirmRow}>
                <span className={styles.confirmText}>Are you sure?</span>
                <button
                  className={styles.confirmDelete}
                  onClick={handleDelete}
                  type="button"
                >
                  Yes, Delete
                </button>
                <button
                  className={styles.cancelDelete}
                  onClick={() => setShowDeleteConfirm(false)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
