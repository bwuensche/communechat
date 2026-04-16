import { useState, useEffect, useCallback, useId } from "react";
import { useShallow } from "zustand/react/shallow";
import { useBindingStore } from "../../../stores/bindings";
import { useAgentStore } from "../../../stores/agents";
import { useChannelStore } from "../../../stores/channels";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import type { AgentBinding, BindingTargetType } from "@commune/types";
import styles from "./BindingsSection.module.css";

interface BindingsSectionProps {
  serverId: string;
}

type MentionOverride = "yes" | "no" | "inherit";

interface BindingFormState {
  agentId: string;
  targetType: BindingTargetType;
  targetId: string;
  priority: number;
  enabled: boolean;
  requireMentionOverride: MentionOverride;
}

function mentionOverrideToValue(v: MentionOverride): boolean | null {
  if (v === "yes") return true;
  if (v === "no") return false;
  return null;
}

function valueToMentionOverride(v: boolean | null): MentionOverride {
  if (v === true) return "yes";
  if (v === false) return "no";
  return "inherit";
}

function getTypeBadgeClass(type: BindingTargetType): string {
  if (type === "channel") return styles.typeBadgeChannel ?? "";
  if (type === "thread") return styles.typeBadgeThread ?? "";
  return styles.typeBadgeDm ?? "";
}

function getPriorityClass(priority: number): string {
  if (priority >= 70) return styles.priorityHigh ?? "";
  if (priority >= 30) return styles.priorityNormal ?? "";
  return styles.priorityLow ?? "";
}

export function BindingsSection({ serverId }: BindingsSectionProps) {
  const titleId = useId();
  const {
    fetchBindings,
    getBindings,
    createBinding,
    updateBinding,
    deleteBinding,
    loading,
    error,
    clearError,
  } = useBindingStore(
    useShallow((s) => ({
      fetchBindings: s.fetchBindings,
      getBindings: s.getBindings,
      createBinding: s.createBinding,
      updateBinding: s.updateBinding,
      deleteBinding: s.deleteBinding,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );

  const { getAgents } = useAgentStore();
  const { categories, uncategorized } = useChannelStore(
    useShallow((s) => ({
      categories: s.categories,
      uncategorized: s.uncategorized,
    })),
  );

  const bindings = getBindings(serverId);
  const agents = getAgents(serverId);

  // Flatten text channels for selector
  const allChannels = [
    ...uncategorized,
    ...categories.flatMap((c) => c.channels),
  ].filter((ch) => ch.type === "text");

  // Modal state: null = closed, "create" = create, binding.id = editing
  const [modalMode, setModalMode] = useState<"create" | string | null>(null);
  const isModalOpen = modalMode !== null;

  // Delete confirmation state (binding id)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  // Form state
  const defaultForm: BindingFormState = {
    agentId: agents[0]?.id || "",
    targetType: "channel",
    targetId: allChannels[0]?.id || "",
    priority: 0,
    enabled: true,
    requireMentionOverride: "inherit",
  };

  const [form, setForm] = useState<BindingFormState>(defaultForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const formModalRef = useFocusTrap<HTMLDivElement>({ isActive: isModalOpen });

  useEffect(() => {
    fetchBindings(serverId);
  }, [serverId, fetchBindings]);

  const openCreate = useCallback(() => {
    setForm({
      agentId: agents[0]?.id || "",
      targetType: "channel",
      targetId: allChannels[0]?.id || "",
      priority: 0,
      enabled: true,
      requireMentionOverride: "inherit",
    });
    setFormError(null);
    clearError();
    setModalMode("create");
  }, [agents, allChannels, clearError]);

  const openEdit = useCallback(
    (binding: AgentBinding) => {
      setForm({
        agentId: binding.agentId,
        targetType: binding.targetType,
        targetId: binding.targetId,
        priority: binding.priority,
        enabled: binding.enabled,
        requireMentionOverride: valueToMentionOverride(
          binding.requireMentionOverride,
        ),
      });
      setFormError(null);
      clearError();
      setModalMode(binding.id);
    },
    [clearError],
  );

  const closeModal = useCallback(() => {
    setModalMode(null);
    setFormError(null);
  }, []);

  // Escape key closes modal
  useEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        closeModal();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen, submitting, closeModal]);

  const handleSubmit = async () => {
    if (submitting) return;
    if (!form.agentId) {
      setFormError("Please select an agent.");
      return;
    }
    if (!form.targetId) {
      setFormError("Please select or enter a target.");
      return;
    }

    setSubmitting(true);
    setFormError(null);

    try {
      const mentionValue = mentionOverrideToValue(form.requireMentionOverride);

      if (modalMode === "create") {
        await createBinding(serverId, {
          agentId: form.agentId,
          targetType: form.targetType,
          targetId: form.targetId,
          priority: form.priority,
          enabled: form.enabled,
          requireMentionOverride: mentionValue,
        });
      } else if (typeof modalMode === "string") {
        await updateBinding(serverId, modalMode, {
          priority: form.priority,
          enabled: form.enabled,
          requireMentionOverride: mentionValue,
        });
      }
      closeModal();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Operation failed. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleEnabled = async (binding: AgentBinding) => {
    try {
      await updateBinding(serverId, binding.id, {
        enabled: !binding.enabled,
      });
    } catch {
      // Error is set in store
    }
  };

  const handleDeleteConfirm = async (bindingId: string) => {
    try {
      await deleteBinding(serverId, bindingId);
      setConfirmDelete(null);
    } catch {
      // Error is set in store
    }
  };

  function getAgentLabel(agentId: string): string {
    const agent = agents.find((a) => a.id === agentId);
    if (!agent) return agentId.substring(0, 8) + "...";
    return agent.displayName || agent.username;
  }

  function getTargetLabel(binding: AgentBinding): string {
    if (binding.targetType === "channel") {
      const channel = allChannels.find((ch) => ch.id === binding.targetId);
      if (channel) return `#${channel.name}`;
    }
    return binding.targetId.substring(0, 8) + "...";
  }

  const isEditing = modalMode !== null && modalMode !== "create";
  const editingBinding = isEditing
    ? (bindings.find((b) => b.id === modalMode) ?? null)
    : null;

  return (
    <div className={styles.section}>
      <div className={styles.header}>
        <div className={styles.headerText}>
          <h4 className={styles.sectionTitle}>Agent Bindings</h4>
          <p className={styles.sectionSubtitle}>
            Route agents to specific channels, threads, or DMs
          </p>
        </div>
        <button
          className={styles.createBtn}
          onClick={openCreate}
          type="button"
          disabled={agents.length === 0}
        >
          Create Binding
        </button>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      )}

      {loading && bindings.length === 0 && (
        <p className={styles.loadingHint}>Loading bindings...</p>
      )}

      {!loading && bindings.length === 0 && (
        <div className={styles.emptyState}>
          <svg
            className={styles.emptyIcon}
            width="40"
            height="40"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
          <p className={styles.emptyTitle}>No bindings yet</p>
          <p className={styles.emptyDescription}>
            Bindings route agents to specific conversations. Create your first
            binding to get started.
          </p>
          <button
            className={styles.emptyCreateBtn}
            onClick={openCreate}
            type="button"
            disabled={agents.length === 0}
          >
            Create your first binding
          </button>
        </div>
      )}

      {bindings.length > 0 && (
        <ul className={styles.bindingsList}>
          {bindings.map((binding) => (
            <li key={binding.id} className={styles.bindingCard}>
              <div className={styles.bindingCardHeader}>
                <div className={styles.bindingRoute}>
                  <span className={styles.bindingAgentName}>
                    {getAgentLabel(binding.agentId)}
                  </span>
                  <span className={styles.bindingArrow} aria-hidden="true">
                    →
                  </span>
                  <div className={styles.bindingTarget}>
                    <span className={styles.bindingTargetName}>
                      {getTargetLabel(binding)}
                    </span>
                  </div>
                </div>

                <div className={styles.bindingMeta}>
                  <span
                    className={`${styles.typeBadge} ${getTypeBadgeClass(binding.targetType)}`}
                  >
                    {binding.targetType}
                  </span>
                  <span
                    className={`${styles.priorityBadge} ${getPriorityClass(binding.priority)}`}
                    title="Priority"
                  >
                    P{binding.priority}
                  </span>

                  <button
                    className={`${styles.bindingToggle} ${binding.enabled ? styles.bindingToggleOn : ""}`}
                    onClick={() => handleToggleEnabled(binding)}
                    type="button"
                    role="switch"
                    aria-checked={binding.enabled}
                    aria-label={`${binding.enabled ? "Disable" : "Enable"} binding`}
                  />

                  <div className={styles.bindingActions}>
                    {confirmDelete === binding.id ? (
                      <div className={styles.inlineConfirm}>
                        <span className={styles.confirmPrompt}>Delete?</span>
                        <button
                          className={styles.confirmYes}
                          onClick={() => handleDeleteConfirm(binding.id)}
                          type="button"
                        >
                          Yes
                        </button>
                        <button
                          className={styles.confirmNo}
                          onClick={() => setConfirmDelete(null)}
                          type="button"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          className={`${styles.actionBtn} ${styles.actionBtnEdit}`}
                          onClick={() => openEdit(binding)}
                          type="button"
                          aria-label={`Edit binding`}
                        >
                          Edit
                        </button>
                        <button
                          className={`${styles.actionBtn} ${styles.actionBtnDelete}`}
                          onClick={() => setConfirmDelete(binding.id)}
                          type="button"
                          aria-label={`Delete binding`}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {isModalOpen && (
        <div className={styles.overlay} onClick={closeModal}>
          <div
            ref={formModalRef}
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className={styles.modalTitle} id={titleId}>
              {modalMode === "create" ? "Create Binding" : "Edit Binding"}
            </h3>

            {formError && (
              <div className={styles.formErrorBanner} role="alert">
                {formError}
              </div>
            )}

            <div className={styles.form}>
              {/* Agent selector — read-only in edit mode */}
              <div className={styles.formGroup}>
                <label className={styles.formLabel} htmlFor="binding-agent">
                  Agent
                </label>
                {isEditing ? (
                  <div
                    id="binding-agent"
                    className={styles.readonlyValue}
                    aria-readonly="true"
                  >
                    {getAgentLabel(form.agentId)}
                  </div>
                ) : (
                  <select
                    id="binding-agent"
                    className={styles.selectInput}
                    value={form.agentId}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, agentId: e.target.value }))
                    }
                    disabled={submitting}
                  >
                    {agents.map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.displayName || agent.username}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Target type — read-only in edit mode */}
              <div className={styles.formGroup}>
                <label
                  className={styles.formLabel}
                  htmlFor="binding-target-type"
                >
                  Target Type
                </label>
                {isEditing ? (
                  <div
                    id="binding-target-type"
                    className={styles.readonlyValue}
                    aria-readonly="true"
                  >
                    {form.targetType.charAt(0).toUpperCase() +
                      form.targetType.slice(1)}
                  </div>
                ) : (
                  <select
                    id="binding-target-type"
                    className={styles.selectInput}
                    value={form.targetType}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        targetType: e.target.value as BindingTargetType,
                        targetId: "",
                      }))
                    }
                    disabled={submitting}
                  >
                    <option value="channel">Channel</option>
                    <option value="thread">Thread</option>
                    <option value="dm">DM</option>
                  </select>
                )}
              </div>

              {/* Target — read-only in edit mode */}
              <div className={styles.formGroup}>
                <label className={styles.formLabel} htmlFor="binding-target">
                  Target
                </label>
                {isEditing ? (
                  <div
                    id="binding-target"
                    className={styles.readonlyValue}
                    aria-readonly="true"
                  >
                    {editingBinding
                      ? getTargetLabel(editingBinding)
                      : form.targetId}
                  </div>
                ) : form.targetType === "channel" ? (
                  <select
                    id="binding-target"
                    className={styles.selectInput}
                    value={form.targetId}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, targetId: e.target.value }))
                    }
                    disabled={submitting}
                  >
                    <option value="">Select a channel...</option>
                    {allChannels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="binding-target"
                    type="text"
                    className={styles.textInput}
                    value={form.targetId}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, targetId: e.target.value }))
                    }
                    placeholder="Target UUID"
                    disabled={submitting}
                  />
                )}
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel} htmlFor="binding-priority">
                  Priority (0–100)
                </label>
                <input
                  id="binding-priority"
                  type="number"
                  className={styles.numberInput}
                  value={form.priority}
                  min={0}
                  max={100}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      priority: Math.min(
                        100,
                        Math.max(0, Number(e.target.value)),
                      ),
                    }))
                  }
                  disabled={submitting}
                />
                <p className={styles.formHint}>
                  Higher priority bindings are preferred when multiple agents
                  are bound to the same target.
                </p>
              </div>

              <div className={styles.toggleRow}>
                <span className={styles.toggleLabel}>Enabled</span>
                <button
                  className={`${styles.toggleSwitch} ${form.enabled ? styles.toggleSwitchOn : ""}`}
                  onClick={() =>
                    setForm((f) => ({ ...f, enabled: !f.enabled }))
                  }
                  type="button"
                  role="switch"
                  aria-checked={form.enabled}
                  aria-label="Toggle binding enabled"
                  disabled={submitting}
                />
              </div>

              <div className={styles.formGroup}>
                <span className={styles.formLabel}>
                  Require Mention Override
                </span>
                <div
                  className={styles.triState}
                  role="group"
                  aria-label="Require mention override"
                >
                  {(["yes", "no", "inherit"] as MentionOverride[]).map(
                    (opt) => (
                      <button
                        key={opt}
                        className={`${styles.triStateOption} ${form.requireMentionOverride === opt ? styles.triStateOptionActive : ""}`}
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            requireMentionOverride: opt,
                          }))
                        }
                        type="button"
                        aria-pressed={form.requireMentionOverride === opt}
                        disabled={submitting}
                      >
                        {opt.charAt(0).toUpperCase() + opt.slice(1)}
                      </button>
                    ),
                  )}
                </div>
                <p className={styles.formHint}>
                  Override whether this agent requires an explicit mention.
                  "Inherit" uses the server-level setting.
                </p>
              </div>
            </div>

            <div className={styles.modalActions}>
              <button
                className={styles.cancelBtn}
                onClick={closeModal}
                type="button"
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                className={styles.submitBtn}
                onClick={handleSubmit}
                type="button"
                disabled={submitting}
              >
                {submitting
                  ? modalMode === "create"
                    ? "Creating..."
                    : "Saving..."
                  : modalMode === "create"
                    ? "Create"
                    : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
