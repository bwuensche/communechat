// Server settings component with tabs (F021g)

import { useState, useRef, useEffect } from "react";
import { useAuthStore } from "../../stores/auth";
import { useServerStore } from "../../stores/servers";
import { RolesTab } from "./RolesTab";
import { MembersTab } from "./MembersTab";
import { PluginsTab } from "./PluginsTab";
import { BotsTab } from "./BotsTab";
import { AgentsTab } from "./AgentsTab";
import styles from "./ServerSettings.module.css";

type TabId = "overview" | "roles" | "members" | "plugins" | "bots" | "agents";

interface ServerSettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ServerSettings({ isOpen, onClose }: ServerSettingsProps) {
  const {
    currentServer,
    updateServer,
    deleteServer,
    leaveServer,
    loading,
    error,
    clearError,
  } = useServerStore();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Check if current user is owner
  const userId = useAuthStore((s) => s.user?.id);
  const isOwner = currentServer?.ownerId === userId;

  useEffect(() => {
    if (currentServer) {
      setName(currentServer.name);
      setDescription(currentServer.description || "");
      setIconPreview(currentServer.iconUrl);
    }
  }, [currentServer]);

  if (!isOpen || !currentServer) return null;

  const handleIconChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setIconFile(file);
      const reader = new FileReader();
      reader.onload = () => setIconPreview(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  const handleSave = async () => {
    try {
      await updateServer(currentServer.id, {
        name: name !== currentServer.name ? name : undefined,
        description:
          description !== currentServer.description ? description : undefined,
        iconFile: iconFile || undefined,
      });
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleDelete = async () => {
    try {
      await deleteServer(currentServer.id);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleLeave = async () => {
    try {
      await leaveServer(currentServer.id);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setName(currentServer?.name || "");
    setDescription(currentServer?.description || "");
    setIconFile(null);
    setIconPreview(currentServer?.iconUrl || null);
    setShowDeleteConfirm(false);
    setShowLeaveConfirm(false);
    setActiveTab("overview");
    clearError();
    onClose();
  };

  const hasChanges =
    name !== currentServer.name ||
    description !== (currentServer.description || "") ||
    iconFile !== null;

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h2 className={styles.title}>Server Settings</h2>

        {/* Tab navigation */}
        <div className={styles.tabs}>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "overview" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("overview")}
          >
            Overview
          </button>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "roles" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("roles")}
          >
            Roles
          </button>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "members" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("members")}
          >
            Members
          </button>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "plugins" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("plugins")}
          >
            Plugins
          </button>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "bots" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("bots")}
          >
            Bots
          </button>
          <button
            type="button"
            className={`${styles.tab} ${activeTab === "agents" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("agents")}
          >
            Agents
          </button>
        </div>

        {/* Tab content */}
        <div className={styles.tabContent}>
          {activeTab === "overview" && (
            <>
              {showDeleteConfirm ? (
                <div className={styles.confirmSection}>
                  <p className={styles.confirmText}>
                    Are you sure you want to delete{" "}
                    <strong>{currentServer.name}</strong>? This action can be
                    undone within 30 days.
                  </p>
                  <div className={styles.confirmActions}>
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      className={styles.cancelButton}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleDelete}
                      disabled={loading}
                      className={styles.deleteConfirmButton}
                    >
                      {loading ? "Deleting..." : "Delete Server"}
                    </button>
                  </div>
                </div>
              ) : showLeaveConfirm ? (
                <div className={styles.confirmSection}>
                  <p className={styles.confirmText}>
                    Are you sure you want to leave{" "}
                    <strong>{currentServer.name}</strong>?
                  </p>
                  <div className={styles.confirmActions}>
                    <button
                      onClick={() => setShowLeaveConfirm(false)}
                      className={styles.cancelButton}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleLeave}
                      disabled={loading}
                      className={styles.leaveConfirmButton}
                    >
                      {loading ? "Leaving..." : "Leave Server"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {isOwner && (
                    <div className={styles.iconUpload}>
                      <button
                        type="button"
                        className={styles.iconButton}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {iconPreview ? (
                          <img
                            src={iconPreview}
                            alt="Server icon"
                            className={styles.iconPreview}
                          />
                        ) : (
                          <div className={styles.iconPlaceholder}>
                            {currentServer.name.charAt(0).toUpperCase()}
                          </div>
                        )}
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/gif"
                        onChange={handleIconChange}
                        className={styles.fileInput}
                      />
                      <span className={styles.iconHint}>
                        Click to change icon
                      </span>
                    </div>
                  )}

                  {isOwner ? (
                    <>
                      <label className={styles.label}>
                        <span className={styles.labelText}>Server Name</span>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          maxLength={100}
                          className={styles.input}
                        />
                      </label>

                      <label className={styles.label}>
                        <span className={styles.labelText}>Description</span>
                        <textarea
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          maxLength={500}
                          className={styles.textarea}
                          rows={3}
                        />
                      </label>
                    </>
                  ) : (
                    <div className={styles.serverInfo}>
                      <div className={styles.infoRow}>
                        <span className={styles.infoLabel}>Server Name</span>
                        <span className={styles.infoValue}>
                          {currentServer.name}
                        </span>
                      </div>
                      {currentServer.description && (
                        <div className={styles.infoRow}>
                          <span className={styles.infoLabel}>Description</span>
                          <span className={styles.infoValue}>
                            {currentServer.description}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {error && <p className={styles.error}>{error}</p>}

                  <div className={styles.dangerZone}>
                    <h3 className={styles.dangerTitle}>Danger Zone</h3>
                    {isOwner ? (
                      <button
                        onClick={() => setShowDeleteConfirm(true)}
                        className={styles.deleteButton}
                      >
                        Delete Server
                      </button>
                    ) : (
                      <button
                        onClick={() => setShowLeaveConfirm(true)}
                        className={styles.leaveButton}
                      >
                        Leave Server
                      </button>
                    )}
                  </div>

                  <div className={styles.actions}>
                    <button
                      onClick={handleClose}
                      className={styles.cancelButton}
                    >
                      Cancel
                    </button>
                    {isOwner && (
                      <button
                        onClick={handleSave}
                        disabled={loading || !hasChanges || !name.trim()}
                        className={styles.saveButton}
                      >
                        {loading ? "Saving..." : "Save Changes"}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === "roles" && <RolesTab serverId={currentServer.id} />}

          {activeTab === "members" && (
            <MembersTab serverId={currentServer.id} />
          )}

          {activeTab === "plugins" && (
            <PluginsTab serverId={currentServer.id} />
          )}

          {activeTab === "bots" && <BotsTab serverId={currentServer.id} />}

          {activeTab === "agents" && <AgentsTab serverId={currentServer.id} />}
        </div>
      </div>
    </div>
  );
}
