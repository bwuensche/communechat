// Server settings component with tabs (F021g)

import { useState, useRef, useEffect, useId, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useAuthStore } from "../../../stores/auth";
import { useServerStore } from "../../../stores/servers";
import { PERMISSIONS, parsePermissions } from "../../../stores/roles";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import { RolesTab } from "./RolesTab";
import { MembersTab } from "./MembersTab";
import { AgentsTab } from "./AgentsTab";
import { LimitsTab } from "./LimitsTab";
import { WebhooksTab } from "./WebhooksTab";
import styles from "./ServerSettings.module.css";

type TabId =
  | "overview"
  | "roles"
  | "members"
  | "agents"
  | "limits"
  | "webhooks";

interface ServerSettingsProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ServerSettings({ isOpen, onClose }: ServerSettingsProps) {
  const {
    currentServer,
    currentServerDetails,
    updateServer,
    deleteServer,
    leaveServer,
    loading,
    error,
    clearError,
  } = useServerStore(
    useShallow((s) => ({
      currentServer: s.currentServer,
      currentServerDetails: s.currentServerDetails,
      updateServer: s.updateServer,
      deleteServer: s.deleteServer,
      leaveServer: s.leaveServer,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  // Check if current user is owner
  const userId = useAuthStore((s) => s.user?.id);
  const isOwner = currentServer?.ownerId === userId;

  // Check MANAGE_SERVER permission for webhook tab access
  const canManageServer = useMemo(() => {
    if (!currentServerDetails) return false;
    const roles = currentServerDetails.roles.filter(
      (role) =>
        currentServerDetails.member.roleIds.includes(role.id) || role.isDefault,
    );
    let permissions = 0n;
    for (const role of roles) {
      permissions |= parsePermissions(role.permissions);
    }
    return (
      (permissions & PERMISSIONS.ADMINISTRATOR) !== 0n ||
      (permissions & PERMISSIONS.MANAGE_SERVER) !== 0n
    );
  }, [currentServerDetails]);

  // Focus trap for the modal
  const modalRef = useFocusTrap<HTMLDivElement>({ isActive: isOpen });

  useEffect(() => {
    if (currentServer) {
      setName(currentServer.name);
      setDescription(currentServer.description || "");
      setIconPreview(currentServer.iconUrl);
    }
  }, [currentServer]);

  // Escape key closes the modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
    // handleClose is stable enough for this purpose; eslint-disable-next-line is intentional
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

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
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className={styles.title}>
          Server Settings
        </h2>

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
            className={`${styles.tab} ${activeTab === "agents" ? styles.tabActive : ""}`}
            onClick={() => setActiveTab("agents")}
          >
            Agents
          </button>
          {isOwner && (
            <button
              type="button"
              className={`${styles.tab} ${activeTab === "limits" ? styles.tabActive : ""}`}
              onClick={() => setActiveTab("limits")}
            >
              Limits
            </button>
          )}
          {canManageServer && (
            <button
              type="button"
              className={`${styles.tab} ${activeTab === "webhooks" ? styles.tabActive : ""}`}
              onClick={() => setActiveTab("webhooks")}
            >
              Webhooks
            </button>
          )}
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
                        accept="image/png,image/jpeg,image/gif,image/webp"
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

          {activeTab === "agents" && <AgentsTab serverId={currentServer.id} />}

          {activeTab === "limits" && <LimitsTab serverId={currentServer.id} />}

          {activeTab === "webhooks" && (
            <WebhooksTab serverId={currentServer.id} />
          )}
        </div>
      </div>
    </div>
  );
}
