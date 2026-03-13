// F045e: Agents tab for Server Settings
// Toggle agents, set max per user, create/manage agents

import { useState, useEffect, useRef, useCallback } from "react";
import { useAgentStore } from "../../../stores/agents";
import { useAuthStore } from "../../../stores/auth";
import { useServerStore } from "../../../stores/servers";
import type { AgentProfile, ApiTokenCreateResponse } from "@commune/types";
import styles from "./ServerSettings.module.css";

interface AgentsTabProps {
  serverId: string;
}

interface OwnerCandidate {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  nickname: string | null;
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

  // Owner autocomplete state
  const [ownerSearch, setOwnerSearch] = useState("");
  const [selectedOwner, setSelectedOwner] = useState<OwnerCandidate | null>(
    null,
  );
  const [ownerResults, setOwnerResults] = useState<OwnerCandidate[]>([]);
  const [showOwnerDropdown, setShowOwnerDropdown] = useState(false);
  const ownerSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const abortControllerRef = useRef<AbortController | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Creation result state (agent profile + one-time token)
  const [createResult, setCreateResult] = useState<{
    agent: AgentProfile;
    token: ApiTokenCreateResponse;
  } | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);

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

  // Debounced owner search
  const searchOwners = useCallback(
    async (query: string) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();

      try {
        const params = new URLSearchParams({
          q: query,
          limit: "8",
          actorType: "human",
        });
        const response = await fetch(
          `/api/v1/servers/${serverId}/members/search?${params}`,
          {
            credentials: "include",
            signal: abortControllerRef.current.signal,
          },
        );
        if (!response.ok) return;
        const data = await response.json();
        setOwnerResults(data.members || []);
        setShowOwnerDropdown(true);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setOwnerResults([]);
      }
    },
    [serverId],
  );

  useEffect(() => {
    if (ownerSearchTimeoutRef.current) {
      clearTimeout(ownerSearchTimeoutRef.current);
    }

    if (!ownerSearch.trim()) {
      setOwnerResults([]);
      setShowOwnerDropdown(false);
      return;
    }

    ownerSearchTimeoutRef.current = setTimeout(() => {
      searchOwners(ownerSearch);
    }, 200);

    return () => {
      if (ownerSearchTimeoutRef.current) {
        clearTimeout(ownerSearchTimeoutRef.current);
      }
    };
  }, [ownerSearch, searchOwners]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setShowOwnerDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (ownerSearchTimeoutRef.current) {
        clearTimeout(ownerSearchTimeoutRef.current);
      }
    };
  }, []);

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

  const handleSelectOwner = (member: OwnerCandidate) => {
    setSelectedOwner(member);
    setOwnerSearch("");
    setOwnerResults([]);
    setShowOwnerDropdown(false);
  };

  const handleCreateAgent = async () => {
    if (!newUsername.trim() || !selectedOwner) return;
    clearError();
    try {
      const result = await createAgent(serverId, {
        username: newUsername.trim(),
        displayName: newDisplayName.trim() || undefined,
        description: newDescription.trim() || undefined,
        ownerId: selectedOwner.userId,
      });
      setCreateResult({ agent: result.agent, token: result.token });
      setTokenCopied(false);
      // Reset form fields but don't close — show token display
      setNewUsername("");
      setNewDisplayName("");
      setNewDescription("");
      setSelectedOwner(null);
    } catch {
      // Error shown via store
    }
  };

  const handleCopyToken = async () => {
    if (!createResult) return;
    try {
      await navigator.clipboard.writeText(createResult.token.token);
      setTokenCopied(true);
    } catch {
      // Fallback: select the text
      const el = document.querySelector(`.${styles.tokenCode}`);
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
  };

  const handleDismissToken = () => {
    setCreateResult(null);
    setShowCreateForm(false);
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

  // If we just created an agent and have a token to display
  if (createResult) {
    return (
      <div className={styles.tabContent}>
        <div className={styles.tokenDisplay}>
          <h3 className={styles.tokenTitle}>
            Agent Created:{" "}
            {createResult.agent.displayName || createResult.agent.username}
          </h3>

          <div className={styles.credentialRow}>
            <span className={styles.credentialLabel}>Agent ID</span>
            <code className={styles.credentialValue}>
              {createResult.agent.id}
            </code>
          </div>

          <div className={styles.credentialRow}>
            <span className={styles.credentialLabel}>API Token</span>
            <div className={styles.tokenValue}>
              <code className={styles.tokenCode}>
                {createResult.token.token}
              </code>
              <button
                className={styles.copyButton}
                onClick={handleCopyToken}
                type="button"
                aria-label="Copy token to clipboard"
              >
                {tokenCopied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <p className={styles.tokenWarning}>
            Save these credentials now. The API token will not be shown again.
          </p>

          <button
            className={styles.saveButton}
            onClick={handleDismissToken}
            type="button"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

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
                {(agent.ownerDisplayName || agent.ownerUsername) && (
                  <span className={styles.agentRowOwner}>
                    Owner: {agent.ownerDisplayName || agent.ownerUsername}
                  </span>
                )}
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
              {/* Owner autocomplete */}
              <div className={styles.autocompleteWrapper} ref={dropdownRef}>
                <label className={styles.fieldLabel}>
                  Owner (human member)
                </label>
                {selectedOwner ? (
                  <div className={styles.selectedOwner}>
                    <span className={styles.selectedOwnerName}>
                      {selectedOwner.displayName || selectedOwner.username}
                      <span className={styles.selectedOwnerUsername}>
                        {" "}
                        @{selectedOwner.username}
                      </span>
                    </span>
                    <button
                      className={styles.changeOwnerButton}
                      onClick={() => setSelectedOwner(null)}
                      type="button"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      placeholder="Search for a member..."
                      value={ownerSearch}
                      onChange={(e) => setOwnerSearch(e.target.value)}
                      onFocus={() => {
                        if (ownerResults.length > 0) setShowOwnerDropdown(true);
                      }}
                      className={styles.textInput}
                      autoFocus
                    />
                    {showOwnerDropdown && ownerResults.length > 0 && (
                      <div
                        className={styles.autocompleteDropdown}
                        role="listbox"
                        aria-label="Owner search results"
                      >
                        {ownerResults.map((member) => (
                          <button
                            key={member.userId}
                            className={styles.autocompleteItem}
                            onClick={() => handleSelectOwner(member)}
                            type="button"
                            role="option"
                            aria-selected={false}
                          >
                            <span className={styles.autocompleteItemName}>
                              {member.displayName || member.username}
                            </span>
                            <span className={styles.autocompleteItemUsername}>
                              @{member.username}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <input
                type="text"
                placeholder="Agent Username (required)"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className={styles.textInput}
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
                  disabled={loading || !newUsername.trim() || !selectedOwner}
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
