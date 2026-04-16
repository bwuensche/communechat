// F057: Webhooks tab for Server Settings
// Create and manage inbound webhooks for a server

import { useState, useEffect, useCallback, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useWebhookStore } from "../../../stores/webhooks";
import { useChannelStore } from "../../../stores/channels";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import type {
  WebhookWithChannel,
  WebhookType,
  WebhookCreateInput,
  WebhookDelivery,
} from "@commune/types";
import styles from "./WebhooksTab.module.css";

interface WebhooksTabProps {
  serverId: string;
}

type ModalMode = "create" | "edit" | null;

const WEBHOOK_TYPE_LABELS: Record<WebhookType, string> = {
  generic: "Generic",
  alertmanager: "Alertmanager",
  grafana: "Grafana",
  github: "GitHub",
  gitlab: "GitLab",
};

const WEBHOOK_TYPE_DESCRIPTIONS: Record<WebhookType, string> = {
  generic: "Accepts any JSON payload with a content field",
  alertmanager: "Parses Prometheus Alertmanager webhook format",
  grafana: "Parses Grafana alerting webhook format",
  github: "Parses GitHub webhook events (push, PR, issues, CI)",
  gitlab: "Parses GitLab webhook events (push, MR, issues, pipelines)",
};

function formatRelativeDate(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffMinutes < 1) return "just now";
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return "yesterday";
  if (diffDays < 30) return `${diffDays} days ago`;
  return date.toLocaleDateString();
}

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function WebhooksTab({ serverId }: WebhooksTabProps) {
  const {
    fetchWebhooks,
    createWebhook,
    updateWebhook,
    deleteWebhook,
    regenerateToken,
    testWebhook,
    fetchDeliveries,
    webhooks: webhookMap,
    deliveries: deliveryMap,
    loading,
    error,
    clearError,
  } = useWebhookStore(
    useShallow((s) => ({
      fetchWebhooks: s.fetchWebhooks,
      createWebhook: s.createWebhook,
      updateWebhook: s.updateWebhook,
      deleteWebhook: s.deleteWebhook,
      regenerateToken: s.regenerateToken,
      testWebhook: s.testWebhook,
      fetchDeliveries: s.fetchDeliveries,
      webhooks: s.webhooks,
      deliveries: s.deliveries,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );

  const { categories, uncategorized } = useChannelStore(
    useShallow((s) => ({
      categories: s.categories,
      uncategorized: s.uncategorized,
    })),
  );

  // Flatten channels for selector
  const allChannels = useMemo(
    () =>
      [...uncategorized, ...categories.flatMap((c) => c.channels)].filter(
        (ch) => ch.type === "text",
      ),
    [categories, uncategorized],
  );

  const webhooks = webhookMap.get(serverId) || [];

  // Modal state
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [editingWebhook, setEditingWebhook] =
    useState<WebhookWithChannel | null>(null);

  // Form fields
  const [formName, setFormName] = useState("");
  const [formChannelId, setFormChannelId] = useState("");
  const [formType, setFormType] = useState<WebhookType>("generic");

  // Token reveal modal
  const [tokenModalData, setTokenModalData] = useState<{
    url: string;
    token: string;
    webhookName: string;
  } | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);

  // Expanded webhook for details/deliveries
  const [expandedWebhookId, setExpandedWebhookId] = useState<string | null>(
    null,
  );

  // Confirmation state (delete / regenerate)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null); // webhookId
  const [confirmRegenerate, setConfirmRegenerate] = useState<string | null>(
    null,
  ); // webhookId

  // Test feedback
  const [testFeedback, setTestFeedback] = useState<
    Map<string, "sending" | "sent" | "error">
  >(new Map());

  // Focus traps for modals
  const formModalRef = useFocusTrap<HTMLDivElement>({
    isActive: modalMode !== null,
  });
  const tokenModalRef = useFocusTrap<HTMLDivElement>({
    isActive: tokenModalData !== null,
  });

  // Escape key closes modals
  useEffect(() => {
    if (modalMode === null && tokenModalData === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (tokenModalData) {
          setTokenModalData(null);
        } else if (modalMode !== null) {
          setModalMode(null);
          setEditingWebhook(null);
          clearError();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [modalMode, tokenModalData, clearError]);

  useEffect(() => {
    fetchWebhooks(serverId);
  }, [serverId, fetchWebhooks]);

  // Fetch deliveries when a webhook is expanded
  useEffect(() => {
    if (expandedWebhookId) {
      fetchDeliveries(serverId, expandedWebhookId);
    }
  }, [expandedWebhookId, serverId, fetchDeliveries]);

  // Pre-fill form when editing
  useEffect(() => {
    if (modalMode === "edit" && editingWebhook) {
      setFormName(editingWebhook.name);
      setFormChannelId(editingWebhook.channelId);
      setFormType(editingWebhook.webhookType);
    } else if (modalMode === "create") {
      setFormName("");
      setFormChannelId(allChannels[0]?.id || "");
      setFormType("generic");
    }
    clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalMode, editingWebhook]);

  const handleOpenCreate = useCallback(() => {
    setEditingWebhook(null);
    setModalMode("create");
  }, []);

  const handleOpenEdit = useCallback((webhook: WebhookWithChannel) => {
    setEditingWebhook(webhook);
    setModalMode("edit");
  }, []);

  const handleCloseModal = useCallback(() => {
    setModalMode(null);
    setEditingWebhook(null);
    clearError();
  }, [clearError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formChannelId) return;

    if (modalMode === "create") {
      const input: WebhookCreateInput = {
        name: formName.trim(),
        channelId: formChannelId,
        webhookType: formType,
      };
      try {
        const result = await createWebhook(serverId, input);
        if (result) {
          setTokenModalData({
            url: result.url,
            token: result.token,
            webhookName: formName.trim(),
          });
          setTokenCopied(false);
          setModalMode(null);
          setEditingWebhook(null);
        }
      } catch {
        // Error shown via store
      }
    } else if (modalMode === "edit" && editingWebhook) {
      try {
        await updateWebhook(serverId, editingWebhook.id, {
          name:
            formName.trim() !== editingWebhook.name
              ? formName.trim()
              : undefined,
          channelId:
            formChannelId !== editingWebhook.channelId
              ? formChannelId
              : undefined,
          webhookType:
            formType !== editingWebhook.webhookType ? formType : undefined,
        });
        setModalMode(null);
        setEditingWebhook(null);
      } catch {
        // Error shown via store
      }
    }
  };

  const handleDelete = async (webhookId: string) => {
    try {
      await deleteWebhook(serverId, webhookId);
      setConfirmDelete(null);
      if (expandedWebhookId === webhookId) setExpandedWebhookId(null);
    } catch {
      // Error shown via store
    }
  };

  const handleRegenerate = async (webhookId: string) => {
    try {
      const result = await regenerateToken(serverId, webhookId);
      if (result) {
        const webhook = webhooks.find((w) => w.id === webhookId);
        setTokenModalData({
          url: result.url,
          token: result.token,
          webhookName: webhook?.name || "Webhook",
        });
        setTokenCopied(false);
      }
      setConfirmRegenerate(null);
    } catch {
      // Error shown via store
    }
  };

  const handleTest = async (webhookId: string) => {
    const newFeedback = new Map(testFeedback);
    newFeedback.set(webhookId, "sending");
    setTestFeedback(newFeedback);
    try {
      await testWebhook(serverId, webhookId);
      const successFeedback = new Map(testFeedback);
      successFeedback.set(webhookId, "sent");
      setTestFeedback(successFeedback);
      setTimeout(() => {
        setTestFeedback((prev) => {
          const next = new Map(prev);
          next.delete(webhookId);
          return next;
        });
      }, 3000);
    } catch {
      const errorFeedback = new Map(testFeedback);
      errorFeedback.set(webhookId, "error");
      setTestFeedback(errorFeedback);
      setTimeout(() => {
        setTestFeedback((prev) => {
          const next = new Map(prev);
          next.delete(webhookId);
          return next;
        });
      }, 3000);
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setTokenCopied(true);
      setTimeout(() => setTokenCopied(false), 2000);
    } catch {
      // Silently fail — browser may not support clipboard API
    }
  };

  const deliveries = expandedWebhookId
    ? deliveryMap.get(expandedWebhookId) || []
    : [];

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerText}>
          <h3 className={styles.sectionTitle}>Webhooks</h3>
          <p className={styles.sectionSubtitle}>
            Post messages to channels from external services
          </p>
        </div>
        <button
          type="button"
          className={styles.createButton}
          onClick={handleOpenCreate}
        >
          Create Webhook
        </button>
      </div>

      {/* Error banner */}
      {error && (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      )}

      {/* Loading state */}
      {loading && webhooks.length === 0 && (
        <div className={styles.loadingRow}>
          <div className={styles.loadingSpinner} aria-hidden="true" />
          <span>Loading webhooks...</span>
        </div>
      )}

      {/* Empty state */}
      {!loading && webhooks.length === 0 && (
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon} aria-hidden="true">
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              <polyline points="15 3 21 3 21 9" />
              <line x1="10" y1="14" x2="21" y2="3" />
            </svg>
          </div>
          <p className={styles.emptyTitle}>No webhooks yet</p>
          <p className={styles.emptyDescription}>
            Webhooks let external tools like Grafana, Alertmanager, or any HTTP
            client post messages directly into a channel.
          </p>
          <button
            type="button"
            className={styles.emptyCreateButton}
            onClick={handleOpenCreate}
          >
            Create your first webhook
          </button>
        </div>
      )}

      {/* Webhook list */}
      {webhooks.length > 0 && (
        <ul className={styles.webhookList} role="list">
          {webhooks.map((webhook) => {
            const isExpanded = expandedWebhookId === webhook.id;
            const isDeletingThis = confirmDelete === webhook.id;
            const isRegeneratingThis = confirmRegenerate === webhook.id;
            const testStatus = testFeedback.get(webhook.id);

            return (
              <li key={webhook.id} className={styles.webhookCard}>
                {/* Card header */}
                <div className={styles.cardHeader}>
                  <div className={styles.cardMeta}>
                    <span className={styles.webhookName}>{webhook.name}</span>
                    <div className={styles.badgeRow}>
                      <span className={styles.channelBadge}>
                        # {webhook.channelName}
                      </span>
                      <span
                        className={`${styles.typeBadge} ${styles[`type_${webhook.webhookType}`]}`}
                      >
                        {WEBHOOK_TYPE_LABELS[webhook.webhookType]}
                      </span>
                    </div>
                    <span className={styles.createdDate}>
                      Created {formatRelativeDate(webhook.createdAt)}
                    </span>
                  </div>
                  <div className={styles.cardActions}>
                    <button
                      type="button"
                      className={styles.actionButton}
                      onClick={() => handleOpenEdit(webhook)}
                      aria-label={`Edit webhook ${webhook.name}`}
                    >
                      Edit
                    </button>
                    {isDeletingThis ? (
                      <div className={styles.inlineConfirm}>
                        <span className={styles.confirmPrompt}>Delete?</span>
                        <button
                          type="button"
                          className={styles.confirmYes}
                          onClick={() => handleDelete(webhook.id)}
                          disabled={loading}
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          className={styles.confirmNo}
                          onClick={() => setConfirmDelete(null)}
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={styles.deleteButton}
                        onClick={() => setConfirmDelete(webhook.id)}
                        aria-label={`Delete webhook ${webhook.name}`}
                      >
                        Delete
                      </button>
                    )}
                    <button
                      type="button"
                      className={`${styles.expandButton} ${isExpanded ? styles.expandButtonOpen : ""}`}
                      onClick={() =>
                        setExpandedWebhookId(isExpanded ? null : webhook.id)
                      }
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded ? "Collapse details" : "Expand details"
                      }
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Expanded detail panel */}
                {isExpanded && (
                  <div className={styles.expandedPanel}>
                    {/* Token info */}
                    <div className={styles.detailSection}>
                      <span className={styles.detailLabel}>Webhook URL</span>
                      <div className={styles.tokenRow}>
                        <code className={styles.tokenMasked}>
                          /webhooks/{webhook.tokenPrefix}••••••••
                        </code>
                        <div className={styles.tokenActions}>
                          {isRegeneratingThis ? (
                            <div className={styles.inlineConfirm}>
                              <span className={styles.confirmPrompt}>
                                Regenerate token?
                              </span>
                              <button
                                type="button"
                                className={styles.confirmYes}
                                onClick={() => handleRegenerate(webhook.id)}
                                disabled={loading}
                              >
                                Yes
                              </button>
                              <button
                                type="button"
                                className={styles.confirmNo}
                                onClick={() => setConfirmRegenerate(null)}
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className={styles.secondaryButton}
                              onClick={() => setConfirmRegenerate(webhook.id)}
                              aria-label="Regenerate webhook token"
                            >
                              Regenerate Token
                            </button>
                          )}
                          <button
                            type="button"
                            className={styles.secondaryButton}
                            onClick={() => handleTest(webhook.id)}
                            disabled={testStatus === "sending" || loading}
                            aria-label="Send test payload"
                          >
                            {testStatus === "sending"
                              ? "Sending..."
                              : testStatus === "sent"
                                ? "Sent!"
                                : testStatus === "error"
                                  ? "Failed"
                                  : "Send Test"}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Delivery log */}
                    <div className={styles.detailSection}>
                      <span className={styles.detailLabel}>
                        Recent Deliveries
                      </span>
                      {deliveries.length === 0 ? (
                        <p className={styles.deliveriesEmpty}>
                          No deliveries recorded yet.
                        </p>
                      ) : (
                        <table className={styles.deliveriesTable}>
                          <thead>
                            <tr>
                              <th className={styles.tableHeader}>Status</th>
                              <th className={styles.tableHeader}>Time</th>
                              <th className={styles.tableHeader}>Duration</th>
                              <th className={styles.tableHeader}>Details</th>
                            </tr>
                          </thead>
                          <tbody>
                            {deliveries.map((delivery: WebhookDelivery) => (
                              <tr
                                key={delivery.id}
                                className={styles.deliveryRow}
                              >
                                <td className={styles.tableCell}>
                                  <span
                                    className={`${styles.statusDot} ${
                                      delivery.status === "success"
                                        ? styles.statusSuccess
                                        : styles.statusError
                                    }`}
                                    aria-label={delivery.status}
                                  />
                                </td>
                                <td className={styles.tableCell}>
                                  <span className={styles.deliveryTime}>
                                    {formatRelativeDate(delivery.createdAt)}
                                  </span>
                                </td>
                                <td className={styles.tableCell}>
                                  <span className={styles.deliveryDuration}>
                                    {formatDuration(delivery.durationMs)}
                                  </span>
                                </td>
                                <td className={styles.tableCell}>
                                  {delivery.errorMessage ? (
                                    <span className={styles.deliveryError}>
                                      {delivery.errorMessage}
                                    </span>
                                  ) : delivery.statusCode ? (
                                    <span className={styles.deliveryCode}>
                                      HTTP {delivery.statusCode}
                                    </span>
                                  ) : (
                                    <span className={styles.deliveryOk}>
                                      OK
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Create / Edit modal */}
      {modalMode !== null && (
        <div
          className={styles.modalOverlay}
          onClick={handleCloseModal}
          role="presentation"
        >
          <div
            ref={formModalRef}
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="webhook-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="webhook-modal-title" className={styles.modalTitle}>
              {modalMode === "create" ? "Create Webhook" : "Edit Webhook"}
            </h3>

            {error && (
              <div className={styles.errorBanner} role="alert">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className={styles.form}>
              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>Name</span>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  maxLength={64}
                  required
                  placeholder="e.g. Production Alerts"
                  className={styles.textInput}
                  autoFocus
                />
              </label>

              <label className={styles.fieldLabel}>
                <span className={styles.fieldLabelText}>Channel</span>
                <select
                  value={formChannelId}
                  onChange={(e) => setFormChannelId(e.target.value)}
                  required
                  className={styles.selectInput}
                >
                  <option value="">Select a channel...</option>
                  {allChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      # {ch.name}
                    </option>
                  ))}
                </select>
              </label>

              <fieldset className={styles.typeFieldset}>
                <legend className={styles.fieldLabelText}>Type</legend>
                <div className={styles.typeOptions}>
                  {(
                    [
                      "generic",
                      "alertmanager",
                      "grafana",
                      "github",
                      "gitlab",
                    ] as WebhookType[]
                  ).map((type) => (
                    <label
                      key={type}
                      className={`${styles.typeOption} ${formType === type ? styles.typeOptionSelected : ""}`}
                    >
                      <input
                        type="radio"
                        name="webhookType"
                        value={type}
                        checked={formType === type}
                        onChange={() => setFormType(type)}
                        className={styles.radioInput}
                      />
                      <div className={styles.typeOptionContent}>
                        <span className={styles.typeOptionLabel}>
                          {WEBHOOK_TYPE_LABELS[type]}
                        </span>
                        <span className={styles.typeOptionDesc}>
                          {WEBHOOK_TYPE_DESCRIPTIONS[type]}
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.cancelButton}
                  onClick={handleCloseModal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.submitButton}
                  disabled={loading || !formName.trim() || !formChannelId}
                >
                  {loading
                    ? modalMode === "create"
                      ? "Creating..."
                      : "Saving..."
                    : modalMode === "create"
                      ? "Create"
                      : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Token reveal modal */}
      {tokenModalData && (
        <div
          className={styles.modalOverlay}
          onClick={() => setTokenModalData(null)}
          role="presentation"
        >
          <div
            ref={tokenModalRef}
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="token-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="token-modal-title" className={styles.modalTitle}>
              Webhook Created
            </h3>
            <p className={styles.tokenIntro}>
              <strong>{tokenModalData.webhookName}</strong> is ready. Copy the
              full webhook URL below — it will not be shown again.
            </p>

            <div className={styles.fieldLabel}>
              <span className={styles.fieldLabelText}>Webhook URL</span>
              <div className={styles.tokenRevealRow}>
                <code className={styles.tokenRevealCode}>
                  {tokenModalData.url}
                </code>
                <button
                  type="button"
                  className={styles.copyButton}
                  onClick={() => handleCopyUrl(tokenModalData.url)}
                  aria-label="Copy webhook URL to clipboard"
                >
                  {tokenCopied ? "Copied!" : "Copy"}
                </button>
              </div>
            </div>

            <div className={styles.tokenWarning}>
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <span>
                Store this token securely. You cannot retrieve it after closing
                this dialog.
              </span>
            </div>

            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.submitButton}
                onClick={() => setTokenModalData(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
