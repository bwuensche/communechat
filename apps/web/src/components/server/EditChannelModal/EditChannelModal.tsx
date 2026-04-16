// Edit channel modal component with tabs for Overview and Permissions

import { useState, useEffect } from "react";
import type { Channel } from "@commune/types";
import { useShallow } from "zustand/react/shallow";
import { useChannelStore } from "../../../stores/channels";
import { ChannelPermissions } from "../ChannelPermissions";
import styles from "./EditChannelModal.module.css";

type TabId = "overview" | "permissions";

interface EditChannelModalProps {
  isOpen: boolean;
  channel: Channel | null;
  serverId: string;
  onClose: () => void;
}

export function EditChannelModal({
  isOpen,
  channel,
  serverId,
  onClose,
}: EditChannelModalProps) {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const {
    categories,
    updateChannel,
    deleteChannel,
    loading,
    error,
    clearError,
  } = useChannelStore(
    useShallow((s) => ({
      categories: s.categories,
      updateChannel: s.updateChannel,
      deleteChannel: s.deleteChannel,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );

  useEffect(() => {
    if (channel) {
      setName(channel.name);
      setTopic(channel.topic || "");
      setCategoryId(channel.categoryId);
    }
  }, [channel]);

  // Reset tab when modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab("overview");
      setShowDeleteConfirm(false);
    }
  }, [isOpen]);

  // Handle Escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen]);

  if (!isOpen || !channel) return null;

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value.toLowerCase().replace(/\s+/g, "-");
    setName(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateChannel(channel.id, {
        name,
        topic: topic || null,
        categoryId,
      });
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleDelete = async () => {
    try {
      await deleteChannel(channel.id);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setShowDeleteConfirm(false);
    setActiveTab("overview");
    clearError();
    onClose();
  };

  const isWideModal = activeTab === "permissions";

  return (
    <div className={styles.overlay}>
      <div
        className={`${styles.modal} ${isWideModal ? styles.wideModal : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className={styles.closeButton}
          onClick={handleClose}
          aria-label="Close"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
        {showDeleteConfirm ? (
          <>
            <h2 className={styles.title}>Delete Channel</h2>
            <p className={styles.deleteWarning}>
              Are you sure you want to delete <strong>#{channel.name}</strong>?
              This action cannot be undone.
            </p>

            {error && <p className={styles.error}>{error}</p>}

            <div className={styles.actions}>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={loading}
                className={styles.deleteButton}
              >
                {loading ? "Deleting..." : "Delete Channel"}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className={styles.title}>Edit Channel</h2>

            {/* Tab Navigation */}
            <div className={styles.tabs}>
              <button
                type="button"
                className={`${styles.tab} ${activeTab === "overview" ? styles.activeTab : ""}`}
                onClick={() => setActiveTab("overview")}
              >
                Overview
              </button>
              <button
                type="button"
                className={`${styles.tab} ${activeTab === "permissions" ? styles.activeTab : ""}`}
                onClick={() => setActiveTab("permissions")}
              >
                Permissions
              </button>
            </div>

            {/* Tab Content */}
            {activeTab === "overview" && (
              <form onSubmit={handleSubmit}>
                {/* Channel Name */}
                <label className={styles.label}>
                  <span className={styles.labelText}>Channel Name</span>
                  <div className={styles.nameInput}>
                    <span className={styles.namePrefix}>#</span>
                    <input
                      type="text"
                      value={name}
                      onChange={handleNameChange}
                      placeholder="channel-name"
                      maxLength={64}
                      pattern="[a-z0-9\-]+"
                      required
                      className={styles.input}
                    />
                  </div>
                </label>

                {/* Category */}
                <label className={styles.label}>
                  <span className={styles.labelText}>Category</span>
                  <select
                    value={categoryId || ""}
                    onChange={(e) => setCategoryId(e.target.value || null)}
                    className={styles.select}
                  >
                    <option value="">No category</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Topic */}
                <label className={styles.label}>
                  <span className={styles.labelText}>Topic</span>
                  <textarea
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="What's this channel about?"
                    maxLength={1024}
                    className={styles.textarea}
                    rows={3}
                  />
                </label>

                {error && <p className={styles.error}>{error}</p>}

                <div className={styles.actionsRow}>
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className={styles.deleteTextButton}
                  >
                    Delete Channel
                  </button>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      onClick={handleClose}
                      className={styles.cancelButton}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading || !name.trim()}
                      className={styles.submitButton}
                    >
                      {loading ? "Saving..." : "Save Changes"}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {activeTab === "permissions" && (
              <div className={styles.permissionsContent}>
                <ChannelPermissions
                  channelId={channel.id}
                  serverId={serverId}
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
