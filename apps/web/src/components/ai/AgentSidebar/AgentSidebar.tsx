// F045e: Agent Sidebar component
// Shows agents in the server with live presence status

import { useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAgentStore } from "../../../stores/agents";
import { usePresenceStore } from "../../../stores/presence";
import type { AgentProfile, SubagentInfo } from "@commune/types";
import type { PresenceStatus, PresenceData } from "@commune/types";
import styles from "./AgentSidebar.module.css";

interface AgentSidebarProps {
  serverId: string;
  onClose: () => void;
  onSelectAgent: (agent: AgentProfile) => void;
}

export function AgentSidebar({
  serverId,
  onClose,
  onSelectAgent,
}: AgentSidebarProps) {
  const { fetchAgents, getAgents, getSubagents, loading } = useAgentStore(
    useShallow((s) => ({
      fetchAgents: s.fetchAgents,
      getAgents: s.getAgents,
      getSubagents: s.getSubagents,
      loading: s.loading,
    })),
  );
  const { userPresence, fetchUsersPresence } = usePresenceStore(
    useShallow((s) => ({
      userPresence: s.userPresence,
      fetchUsersPresence: s.fetchUsersPresence,
    })),
  );

  useEffect(() => {
    fetchAgents(serverId);
  }, [serverId, fetchAgents]);

  const agents = getAgents(serverId);

  // Fetch presence for agents
  useEffect(() => {
    if (agents.length > 0) {
      fetchUsersPresence(agents.map((a) => a.id));
    }
  }, [agents.length, fetchUsersPresence]);

  // Group by presence: online/busy first, idle, then offline
  const grouped = useMemo(() => {
    const active: AgentProfile[] = [];
    const idle: AgentProfile[] = [];
    const offline: AgentProfile[] = [];

    for (const agent of agents) {
      const presence = userPresence.get(agent.id);
      const status = presence?.status || "offline";
      if (status === "online" || status === "busy" || status === "dnd") {
        active.push(agent);
      } else if (status === "idle") {
        idle.push(agent);
      } else {
        offline.push(agent);
      }
    }

    const byName = (a: AgentProfile, b: AgentProfile) =>
      (a.displayName || a.username).localeCompare(b.displayName || b.username);
    active.sort(byName);
    idle.sort(byName);
    offline.sort(byName);

    return { active, idle, offline };
  }, [agents, userPresence]);

  const activeCount = grouped.active.length + grouped.idle.length;

  return (
    <aside className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h2 className={styles.title}>Agents</h2>
          <span className={styles.count}>{activeCount} active</span>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close agents panel"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      <div className={styles.agentsContainer}>
        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
            <p>Loading agents...</p>
          </div>
        ) : agents.length === 0 ? (
          <div className={styles.emptyState}>
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="currentColor"
              opacity="0.3"
            >
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 14H9V8h2v8zm4 0h-2V8h2v8z" />
            </svg>
            <p className={styles.emptyText}>No agents in this server</p>
          </div>
        ) : (
          <>
            {grouped.active.length > 0 && (
              <AgentGroup
                title="Active"
                agents={grouped.active}
                userPresence={userPresence}
                getSubagents={getSubagents}
                onSelect={onSelectAgent}
              />
            )}
            {grouped.idle.length > 0 && (
              <AgentGroup
                title="Idle"
                agents={grouped.idle}
                userPresence={userPresence}
                getSubagents={getSubagents}
                onSelect={onSelectAgent}
              />
            )}
            {grouped.offline.length > 0 && (
              <AgentGroup
                title="Offline"
                agents={grouped.offline}
                userPresence={userPresence}
                getSubagents={getSubagents}
                onSelect={onSelectAgent}
              />
            )}
          </>
        )}
      </div>
    </aside>
  );
}

interface AgentGroupProps {
  title: string;
  agents: AgentProfile[];
  userPresence: Map<string, PresenceData>;
  getSubagents: (userId: string) => SubagentInfo[];
  onSelect: (agent: AgentProfile) => void;
}

function AgentGroup({
  title,
  agents,
  userPresence,
  getSubagents,
  onSelect,
}: AgentGroupProps) {
  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>
        {title} — {agents.length}
      </h3>
      <div className={styles.agentList}>
        {agents.map((agent) => (
          <AgentItem
            key={agent.id}
            agent={agent}
            presence={userPresence.get(agent.id)}
            runningSubagentCount={
              getSubagents(agent.id).filter((s) => s.status === "running")
                .length
            }
            onSelect={() => onSelect(agent)}
          />
        ))}
      </div>
    </div>
  );
}

function statusColor(status: PresenceStatus): string {
  switch (status) {
    case "online":
      return "var(--color-success-400)";
    case "busy":
      return "var(--color-error-400)";
    case "idle":
      return "var(--color-warning-400)";
    case "dnd":
      return "var(--color-error-400)";
    default:
      return "var(--color-text-muted)";
  }
}

interface AgentItemProps {
  agent: AgentProfile;
  presence?: PresenceData;
  runningSubagentCount: number;
  onSelect: () => void;
}

function AgentItem({
  agent,
  presence,
  runningSubagentCount,
  onSelect,
}: AgentItemProps) {
  const displayName = agent.displayName || agent.username;
  const status: PresenceStatus = presence?.status || "offline";
  const activity = presence?.agentActivity;

  return (
    <button
      className={styles.agentItem}
      onClick={onSelect}
      type="button"
      aria-label={`View agent ${displayName}`}
    >
      <div className={styles.avatarContainer}>
        <div className={styles.avatarPlaceholder}>
          {displayName[0]?.toUpperCase() || "?"}
        </div>
        <span
          className={styles.statusDot}
          style={{ backgroundColor: statusColor(status) }}
          aria-label={status}
        />
      </div>
      <div className={styles.agentInfo}>
        <div className={styles.agentNameRow}>
          <span className={styles.agentName}>{displayName}</span>
          {runningSubagentCount > 0 && (
            <span className={styles.subagentBadge}>
              ×{runningSubagentCount}
            </span>
          )}
        </div>
        {activity && <span className={styles.agentActivity}>{activity}</span>}
        {!activity && agent.agentMeta?.description && (
          <span className={styles.agentDescription}>
            {agent.agentMeta.description}
          </span>
        )}
      </div>
    </button>
  );
}
