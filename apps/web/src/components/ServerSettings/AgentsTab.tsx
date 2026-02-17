// F045e: Agents tab for Server Settings
// Toggle agents, set max per user, create/manage agents

import { useState, useEffect } from "react";
import { useAgentStore } from "../../stores/agents";
import { useAuthStore } from "../../stores/auth";
import { useServerStore } from "../../stores/servers";
import type { AgentProfile } from "@commune/types";
import styles from "./ServerSettings.module.css";

interface AgentsTabProps {
  serverId: string;
}

export function AgentsTab({ serverId }: AgentsTabProps) {
  const {
    fetchAgents,
    getAgents,
    fetchAgentSettings,
    getSettings,
    updateAgentSettings,
    createAgent,
    deleteAgent,
    loading,
    error,
    clearError,
  } = useAgentStore();
  const userId = useAuthStore((s) => s.user?.id);
  const { currentServer } = useServerStore();
  const isOwner = currentServer?.ownerId === userId;

  const [agentsEnabled, setAgentsEnabled] = useState(false);
  const [maxAgents, setMaxAgents] = useState(3);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newDescription, setNewDescription] = useState("");

  useEffect(() => {
    fetchAgents(serverId);
    fetchAgentSettings(serverId);
  }, [serverId, fetchAgents, fetchAgentSettings]);

  const settings = getSettings(serverId);
  const agents = getAgents(serverId);

  useEffect(() => {
    if (settings) {
      setAgentsEnabled(settings.agentsEnabled);
      setMaxAgents(settings.maxAgentsPerUser);
    }
  }, [settings]);

  const handleSaveSettings = async () => {
    clearError();
    try {
      await updateAgentSettings(serverId, {
        agentsEnabled,
        maxAgentsPerUser: maxAgents,
      });
    } catch {
      // Error shown via store
    }
  };

  const handleCreateAgent = async () => {
    if (!newUsername.trim()) return;
    clearError();
    try {
      await createAgent(serverId, {
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || undefined,
        description: newDescription.trim() || undefined,
      });
      setNewUsername("");
      setNewDisplayName("");
      setNewDescription("");
      setShowCreateForm(false);
    } catch {
      // Error shown via store
    }
  };

  const handleDeleteAgent = async (agent: AgentProfile) => {
    clearError();
    try {
      await deleteAgent(agent.id);
    } catch {
      // Error shown via store
    }
  };

  const hasSettingsChanged =
    settings &&
    (agentsEnabled !== settings.agentsEnabled ||
      maxAgents !== settings.maxAgentsPerUser);

  return (
    <div className={styles.tabContent}>
      <h3 className={styles.sectionHeading}>Agent Settings</h3>

      {error && <div className={styles.errorMessage}>{error}</div>}

      {/* Settings (owner-only) */}
      {isOwner && (
        <div className={styles.settingsSection}>
          <label className={styles.toggleRow}>
            <span className={styles.toggleLabel}>Enable agents</span>
            <input
              type="checkbox"
              checked={agentsEnabled}
              onChange={(e) => setAgentsEnabled(e.target.checked)}
              className={styles.toggle}
            />
          </label>

          <label className={styles.fieldRow}>
            <span className={styles.fieldLabel}>Max agents per user</span>
            <input
              type="number"
              min={1}
              max={20}
              value={maxAgents}
              onChange={(e) =>
                setMaxAgents(Math.min(20, Math.max(1, Number(e.target.value))))
              }
              className={styles.numberInput}
            />
          </label>

          {hasSettingsChanged && (
            <button
              className={styles.saveButton}
              onClick={handleSaveSettings}
              disabled={loading}
              type="button"
            >
              {loading ? "Saving..." : "Save Settings"}
            </button>
          )}
        </div>
      )}

      {/* Agent list */}
      <h3 className={styles.sectionHeading}>Agents ({agents.length})</h3>

      <div className={styles.agentsList}>
        {agents.length === 0 ? (
          <p className={styles.emptyHint}>No agents in this server yet.</p>
        ) : (
          agents.map((agent) => (
            <div key={agent.id} className={styles.agentRow}>
              <div className={styles.agentRowInfo}>
                <span className={styles.agentRowName}>
                  {agent.displayName || agent.username}
                </span>
                <span className={styles.agentRowUsername}>
                  @{agent.username}
                </span>
              </div>
              {agent.ownerId === userId && (
                <button
                  className={styles.deleteSmall}
                  onClick={() => handleDeleteAgent(agent)}
                  type="button"
                  aria-label={`Delete agent ${agent.username}`}
                >
                  Delete
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Create agent */}
      {agentsEnabled && (
        <div className={styles.createSection}>
          {!showCreateForm ? (
            <button
              className={styles.createButton}
              onClick={() => setShowCreateForm(true)}
              type="button"
            >
              + Create Agent
            </button>
          ) : (
            <div className={styles.createForm}>
              <input
                type="text"
                placeholder="Username (required)"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className={styles.textInput}
                autoFocus
              />
              <input
                type="text"
                placeholder="Display Name"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                className={styles.textInput}
              />
              <input
                type="text"
                placeholder="Description"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className={styles.textInput}
              />
              <div className={styles.createFormActions}>
                <button
                  className={styles.saveButton}
                  onClick={handleCreateAgent}
                  disabled={loading || !newUsername.trim()}
                  type="button"
                >
                  {loading ? "Creating..." : "Create"}
                </button>
                <button
                  className={styles.cancelButton}
                  onClick={() => setShowCreateForm(false)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
