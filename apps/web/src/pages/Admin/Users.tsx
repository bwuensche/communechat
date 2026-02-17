// F020: User Management Page
// List, search, and manage all platform users
// Enhanced with avatars, hover cards, and skeleton loaders

import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useAdminStore } from "../../stores/admin";
import { AdminLayout } from "../../components/Admin/AdminLayout";
import { UserAvatar } from "../../components/UserAvatar";
import { UserHoverCard } from "../../components/UserHoverCard";
import { SkeletonTableRows } from "../../components/Skeleton";
import { useKeyboardShortcuts } from "../../hooks/useKeyboardShortcuts";
import { KeyboardShortcutsModal } from "../../components/KeyboardShortcutsModal";
import { hashPassword } from "../../lib/crypto";
import styles from "../../components/Admin/Admin.module.css";

interface ModalState {
  type:
    | "suspend"
    | "unsuspend"
    | "forceReset"
    | "grantAdmin"
    | "revokeAdmin"
    | "markBot"
    | "revokeBot"
    | "success"
    | "error"
    | null;
  userId?: string;
  username?: string;
  message?: string;
}

export function AdminUsers() {
  const {
    users,
    usersTotal,
    usersLoading,
    usersError,
    userSearchQuery,
    userFilters,
    userPage,
    userPageSize,
    setUserSearchQuery,
    setUserFilters,
    setUserPage,
    searchUsers,
    suspendUser,
    unsuspendUser,
    forcePasswordReset,
    grantAdmin,
    revokeAdmin,
    toggleBotStatus,
    createUser,
  } = useAdminStore();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [modal, setModal] = useState<ModalState>({ type: null });
  const [suspendReason, setSuspendReason] = useState("");

  // Create user form state
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserUsername, setNewUserUsername] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserGrantAdmin, setNewUserGrantAdmin] = useState(false);
  const [createUserError, setCreateUserError] = useState("");
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  const modalRef = useRef<HTMLDivElement>(null);
  const reasonInputRef = useRef<HTMLTextAreaElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const closeModal = useCallback(() => {
    setModal({ type: null });
    setSuspendReason("");
  }, []);

  const closeCreateModal = useCallback(() => {
    setShowCreateModal(false);
    setNewUserEmail("");
    setNewUserUsername("");
    setNewUserPassword("");
    setNewUserGrantAdmin(false);
    setCreateUserError("");
  }, []);

  useEffect(() => {
    searchUsers(userSearchQuery, userFilters, 0);
  }, []);

  // Focus management for modals
  useEffect(() => {
    if (modal.type === "suspend" && reasonInputRef.current) {
      reasonInputRef.current.focus();
    } else if (modal.type && modalRef.current) {
      modalRef.current.focus();
    }
  }, [modal.type]);

  // Handle escape key to close modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showCreateModal) {
          closeCreateModal();
        } else if (modal.type) {
          closeModal();
        }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [modal.type, showCreateModal, closeCreateModal, closeModal]);

  // Keyboard shortcuts - memoize to prevent infinite re-renders
  const keyboardShortcuts = useMemo(
    () => [
      {
        key: "focus-search",
        combo: "/",
        description: "Focus search",
        category: "Actions",
        handler: () => {
          searchInputRef.current?.focus();
        },
      },
      {
        key: "create-user",
        combo: "n",
        description: "Create new user",
        category: "Actions",
        handler: () => {
          setShowCreateModal(true);
        },
      },
    ],
    [],
  );

  useKeyboardShortcuts({
    shortcuts: keyboardShortcuts,
  });

  const handleSearch = (query: string) => {
    setUserSearchQuery(query);
    searchUsers(query, userFilters, 0);
  };

  const handleFilterChange = (
    key: keyof typeof userFilters,
    value: boolean | undefined,
  ) => {
    const newFilters = { ...userFilters, [key]: value };
    setUserFilters(newFilters);
    searchUsers(userSearchQuery, newFilters, 0);
  };

  const openSuspendModal = (userId: string, username: string) => {
    setModal({ type: "suspend", userId, username });
    setSuspendReason("");
  };

  const openConfirmModal = (
    type:
      | "unsuspend"
      | "forceReset"
      | "grantAdmin"
      | "revokeAdmin"
      | "markBot"
      | "revokeBot",
    userId: string,
    username: string,
  ) => {
    setModal({ type, userId, username });
  };

  const handleSuspendConfirm = async () => {
    if (!modal.userId || !suspendReason.trim()) return;

    setActionLoading(true);
    try {
      await suspendUser(modal.userId, suspendReason.trim());
      setModal({
        type: "success",
        message: `User ${modal.username} has been suspended.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to suspend user. Please try again.",
      });
    } finally {
      setActionLoading(false);
      setSuspendReason("");
    }
  };

  const handleUnsuspendConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await unsuspendUser(modal.userId);
      setModal({
        type: "success",
        message: `User ${modal.username} has been unsuspended.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to unsuspend user. Please try again.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleForceResetConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await forcePasswordReset(modal.userId);
      setModal({
        type: "success",
        message: `Password reset forced for ${modal.username}. User must reset on next login.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to force password reset. Please try again.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleGrantAdminConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await grantAdmin(modal.userId);
      setModal({
        type: "success",
        message: `${modal.username} has been promoted to global admin.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to grant admin privileges. Please try again.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevokeAdminConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await revokeAdmin(modal.userId);
      setModal({
        type: "success",
        message: `${modal.username} has been demoted from global admin.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to revoke admin privileges. Please try again.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleMarkBotConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await toggleBotStatus(modal.userId, true);
      setModal({
        type: "success",
        message: `${modal.username} has been marked as a bot/agent.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to mark user as bot. Please try again.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevokeBotConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await toggleBotStatus(modal.userId, false);
      setModal({
        type: "success",
        message: `${modal.username} is no longer marked as a bot/agent.`,
      });
    } catch {
      setModal({
        type: "error",
        message: "Failed to revoke bot status. Please try again.",
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCreateUser = async () => {
    // Validate inputs
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newUserEmail)) {
      setCreateUserError("Please enter a valid email address.");
      return;
    }
    if (newUserUsername.length < 3 || newUserUsername.length > 32) {
      setCreateUserError("Username must be between 3 and 32 characters.");
      return;
    }
    if (newUserPassword.length < 8) {
      setCreateUserError("Password must be at least 8 characters.");
      return;
    }

    setIsCreatingUser(true);
    setCreateUserError("");
    try {
      // Hash password client-side before sending (SHA-256)
      const passwordHash = await hashPassword(newUserPassword);
      await createUser(
        newUserEmail,
        newUserUsername,
        passwordHash,
        newUserGrantAdmin,
      );
      closeCreateModal();
      setModal({
        type: "success",
        message: `User ${newUserUsername} has been created successfully.`,
      });
    } catch (error) {
      setCreateUserError(
        error instanceof Error
          ? error.message
          : "Failed to create user. Please try again.",
      );
    } finally {
      setIsCreatingUser(false);
    }
  };

  const getModalTitle = () => {
    switch (modal.type) {
      case "suspend":
        return "Suspend User";
      case "unsuspend":
        return "Unsuspend User";
      case "forceReset":
        return "Force Password Reset";
      case "grantAdmin":
        return "Grant Admin Privileges";
      case "revokeAdmin":
        return "Revoke Admin Privileges";
      case "markBot":
        return "Mark as Bot";
      case "revokeBot":
        return "Revoke Bot Status";
      case "success":
        return "Success";
      case "error":
        return "Error";
      default:
        return "";
    }
  };

  const getModalDescription = () => {
    switch (modal.type) {
      case "suspend":
        return `Enter a reason for suspending ${modal.username}. This will immediately log them out and prevent future logins.`;
      case "unsuspend":
        return `Are you sure you want to unsuspend ${modal.username}? They will be able to log in again.`;
      case "forceReset":
        return `Are you sure you want to force ${modal.username} to reset their password? They will be logged out and required to reset on next login.`;
      case "grantAdmin":
        return `Are you sure you want to grant global admin privileges to ${modal.username}? They will have full platform access.`;
      case "revokeAdmin":
        return `Are you sure you want to revoke admin privileges from ${modal.username}? They will lose all admin access.`;
      case "markBot":
        return `Are you sure you want to mark ${modal.username} as a bot/agent? This grants access to agent memory endpoints.`;
      case "revokeBot":
        return `Are you sure you want to revoke bot status from ${modal.username}? They will lose access to agent memory endpoints.`;
      default:
        return modal.message || "";
    }
  };

  const renderModal = () => {
    if (!modal.type) return null;

    const isConfirmation = [
      "unsuspend",
      "forceReset",
      "grantAdmin",
      "revokeAdmin",
      "markBot",
      "revokeBot",
    ].includes(modal.type);
    const isResult = ["success", "error"].includes(modal.type);

    return (
      <div
        className={styles.modalOverlay}
        onClick={closeModal}
        role="presentation"
      >
        <div
          ref={modalRef}
          className={styles.modal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-title"
          aria-describedby="modal-description"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
        >
          <h2 id="modal-title" className={styles.modalTitle}>
            {getModalTitle()}
          </h2>
          <p id="modal-description" className={styles.modalDescription}>
            {getModalDescription()}
          </p>

          {modal.type === "suspend" && (
            <div className={styles.formGroup}>
              <label htmlFor="suspend-reason" className={styles.formLabel}>
                Suspension Reason <span aria-hidden="true">*</span>
              </label>
              <textarea
                ref={reasonInputRef}
                id="suspend-reason"
                className={styles.formTextarea}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Enter the reason for suspension..."
                rows={3}
                required
                aria-required="true"
              />
            </div>
          )}

          <div className={styles.modalActions}>
            {isResult ? (
              <button
                className={`${styles.button} ${styles.primary}`}
                onClick={closeModal}
                autoFocus
              >
                OK
              </button>
            ) : (
              <>
                <button
                  className={`${styles.button} ${styles.secondary}`}
                  onClick={closeModal}
                  disabled={actionLoading}
                >
                  Cancel
                </button>
                <button
                  className={`${styles.button} ${modal.type === "revokeAdmin" || modal.type === "revokeBot" ? styles.danger : styles.primary}`}
                  onClick={() => {
                    switch (modal.type) {
                      case "suspend":
                        handleSuspendConfirm();
                        break;
                      case "unsuspend":
                        handleUnsuspendConfirm();
                        break;
                      case "forceReset":
                        handleForceResetConfirm();
                        break;
                      case "grantAdmin":
                        handleGrantAdminConfirm();
                        break;
                      case "revokeAdmin":
                        handleRevokeAdminConfirm();
                        break;
                      case "markBot":
                        handleMarkBotConfirm();
                        break;
                      case "revokeBot":
                        handleRevokeBotConfirm();
                        break;
                    }
                  }}
                  disabled={
                    actionLoading ||
                    (modal.type === "suspend" && !suspendReason.trim())
                  }
                  aria-busy={actionLoading}
                >
                  {actionLoading ? "Processing..." : "Confirm"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <AdminLayout>
      <div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "var(--space-8)",
          }}
        >
          <h1 style={{ fontFamily: "var(--font-display)", fontSize: "28px" }}>
            User Management
          </h1>
          <button
            className={styles.button + " " + styles.primary}
            onClick={() => setShowCreateModal(true)}
            aria-label="Create new user"
          >
            + Create User
            <kbd
              style={{
                marginLeft: "var(--space-2)",
                opacity: 0.7,
                fontSize: "10px",
                padding: "2px 4px",
                background: "rgba(0,0,0,0.2)",
                borderRadius: "3px",
              }}
            >
              N
            </kbd>
          </button>
        </div>

        {/* Search & Filter */}
        <div
          role="search"
          aria-label="User search and filters"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "var(--space-4)",
            marginBottom: "var(--space-8)",
          }}
        >
          <div style={{ gridColumn: "1 / -1", position: "relative" }}>
            <input
              ref={searchInputRef}
              type="search"
              className={styles.formInput}
              placeholder="Search by email or username..."
              value={userSearchQuery}
              onChange={(e) => handleSearch(e.target.value)}
              style={{ width: "100%", paddingRight: "var(--space-12)" }}
              aria-label="Search users by email or username"
            />
            <kbd
              style={{
                position: "absolute",
                right: "var(--space-3)",
                top: "50%",
                transform: "translateY(-50%)",
                fontSize: "10px",
                padding: "2px 6px",
                background: "var(--color-bg-base)",
                border: "1px solid var(--color-border-subtle)",
                borderRadius: "3px",
                color: "var(--color-text-muted)",
              }}
            >
              /
            </kbd>
          </div>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--space-2)",
            }}
          >
            <input
              type="checkbox"
              checked={userFilters.verified === true}
              onChange={(e) =>
                handleFilterChange(
                  "verified",
                  e.target.checked ? true : undefined,
                )
              }
              aria-describedby="filter-verified-desc"
            />
            <span
              id="filter-verified-desc"
              style={{ fontSize: "var(--text-sm)" }}
            >
              Verified Only
            </span>
          </label>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--space-2)",
            }}
          >
            <input
              type="checkbox"
              checked={userFilters.suspended === true}
              onChange={(e) =>
                handleFilterChange(
                  "suspended",
                  e.target.checked ? true : undefined,
                )
              }
              aria-describedby="filter-suspended-desc"
            />
            <span
              id="filter-suspended-desc"
              style={{ fontSize: "var(--text-sm)" }}
            >
              Suspended Only
            </span>
          </label>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--space-2)",
            }}
          >
            <input
              type="checkbox"
              checked={userFilters.admin === true}
              onChange={(e) =>
                handleFilterChange("admin", e.target.checked ? true : undefined)
              }
              aria-describedby="filter-admin-desc"
            />
            <span id="filter-admin-desc" style={{ fontSize: "var(--text-sm)" }}>
              Admins Only
            </span>
          </label>
        </div>

        {usersError && (
          <div className={styles.error} role="alert">
            {usersError}
          </div>
        )}

        {/* Users Table */}
        <div
          className={styles.tableContainer}
          role="table"
          aria-label="Users list"
        >
          <div className={styles.tableHeader} role="row">
            <div role="columnheader">User</div>
            <div role="columnheader">Email</div>
            <div role="columnheader">Status</div>
            <div role="columnheader">Created</div>
            <div role="columnheader">Actions</div>
          </div>

          {usersLoading && !users.length ? (
            <SkeletonTableRows count={5} columns={5} />
          ) : users.length === 0 ? (
            <div className={styles.empty} role="status">
              No users found
            </div>
          ) : (
            users.map((userWithActivity, index) => (
              <div
                key={userWithActivity.user.id}
                className={styles.tableRow}
                role="row"
                style={{ animationDelay: `${index * 30}ms` }}
              >
                <div className={styles.tableCell} role="cell">
                  <UserHoverCard
                    user={{
                      id: userWithActivity.user.id,
                      username: userWithActivity.user.username,
                      displayName: userWithActivity.user.username,
                      avatarUrl: null,
                      status: userWithActivity.suspendedAt
                        ? "offline"
                        : "online",
                      joinedAt: userWithActivity.user.createdAt,
                      stats: {
                        servers: userWithActivity.serverCount,
                      },
                      roles: userWithActivity.isGlobalAdmin ? ["Admin"] : [],
                    }}
                    actions={[
                      {
                        key: "message",
                        label: "Message",
                        onClick: () => console.log("Message user"),
                      },
                      {
                        key: "profile",
                        label: "View Profile",
                        onClick: () => console.log("View profile"),
                        variant: "primary",
                      },
                    ]}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "var(--space-3)",
                      }}
                    >
                      <UserAvatar
                        userId={userWithActivity.user.id}
                        name={userWithActivity.user.username}
                        size="sm"
                        status={
                          userWithActivity.suspendedAt ? "offline" : "online"
                        }
                        interactive
                      />
                      <span style={{ fontWeight: "var(--font-medium)" }}>
                        {userWithActivity.user.username}
                      </span>
                    </div>
                  </UserHoverCard>
                </div>
                <div className={styles.tableCellMono} role="cell">
                  {userWithActivity.user.email}
                </div>
                <div role="cell">
                  <div
                    style={{
                      display: "flex",
                      gap: "var(--space-2)",
                      flexWrap: "wrap",
                    }}
                  >
                    {userWithActivity.user.emailVerified && (
                      <span className={styles.badge + " " + styles.success}>
                        Verified
                      </span>
                    )}
                    {userWithActivity.suspendedAt && (
                      <span className={styles.badge + " " + styles.error}>
                        Suspended
                      </span>
                    )}
                    {userWithActivity.isGlobalAdmin && (
                      <span className={styles.badge + " " + styles.primary}>
                        Admin
                      </span>
                    )}
                    {userWithActivity.userType !== "human" && (
                      <span className={styles.badge + " " + styles.warning}>
                        {userWithActivity.userType === "agent"
                          ? "Agent"
                          : "Bot"}
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.tableCell} role="cell">
                  {new Date(
                    userWithActivity.user.createdAt,
                  ).toLocaleDateString()}
                </div>
                <div role="cell">
                  <div
                    style={{
                      display: "flex",
                      gap: "var(--space-2)",
                      flexWrap: "wrap",
                    }}
                  >
                    <button
                      className={styles.button + " " + styles.secondary}
                      disabled={actionLoading}
                      onClick={() =>
                        userWithActivity.suspendedAt
                          ? openConfirmModal(
                              "unsuspend",
                              userWithActivity.user.id,
                              userWithActivity.user.username,
                            )
                          : openSuspendModal(
                              userWithActivity.user.id,
                              userWithActivity.user.username,
                            )
                      }
                      style={{
                        fontSize: "var(--text-xs)",
                        padding: "var(--space-2) var(--space-3)",
                      }}
                      aria-label={
                        userWithActivity.suspendedAt
                          ? `Unsuspend ${userWithActivity.user.username}`
                          : `Suspend ${userWithActivity.user.username}`
                      }
                    >
                      {userWithActivity.suspendedAt ? "Unsuspend" : "Suspend"}
                    </button>
                    <button
                      className={styles.button + " " + styles.secondary}
                      disabled={actionLoading}
                      onClick={() =>
                        openConfirmModal(
                          "forceReset",
                          userWithActivity.user.id,
                          userWithActivity.user.username,
                        )
                      }
                      style={{
                        fontSize: "var(--text-xs)",
                        padding: "var(--space-2) var(--space-3)",
                      }}
                      aria-label={`Force password reset for ${userWithActivity.user.username}`}
                    >
                      Force Reset
                    </button>
                    {!userWithActivity.isGlobalAdmin ? (
                      <button
                        className={styles.button + " " + styles.secondary}
                        disabled={actionLoading}
                        onClick={() =>
                          openConfirmModal(
                            "grantAdmin",
                            userWithActivity.user.id,
                            userWithActivity.user.username,
                          )
                        }
                        style={{
                          fontSize: "var(--text-xs)",
                          padding: "var(--space-2) var(--space-3)",
                        }}
                        aria-label={`Grant admin privileges to ${userWithActivity.user.username}`}
                      >
                        Make Admin
                      </button>
                    ) : (
                      <button
                        className={styles.button + " " + styles.danger}
                        disabled={actionLoading}
                        onClick={() =>
                          openConfirmModal(
                            "revokeAdmin",
                            userWithActivity.user.id,
                            userWithActivity.user.username,
                          )
                        }
                        style={{
                          fontSize: "var(--text-xs)",
                          padding: "var(--space-2) var(--space-3)",
                        }}
                        aria-label={`Revoke admin privileges from ${userWithActivity.user.username}`}
                      >
                        Revoke Admin
                      </button>
                    )}
                    {userWithActivity.userType === "human" ? (
                      <button
                        className={styles.button + " " + styles.secondary}
                        disabled={actionLoading}
                        onClick={() =>
                          openConfirmModal(
                            "markBot",
                            userWithActivity.user.id,
                            userWithActivity.user.username,
                          )
                        }
                        style={{
                          fontSize: "var(--text-xs)",
                          padding: "var(--space-2) var(--space-3)",
                        }}
                        aria-label={`Mark ${userWithActivity.user.username} as bot`}
                      >
                        Mark Bot
                      </button>
                    ) : (
                      <button
                        className={styles.button + " " + styles.danger}
                        disabled={actionLoading}
                        onClick={() =>
                          openConfirmModal(
                            "revokeBot",
                            userWithActivity.user.id,
                            userWithActivity.user.username,
                          )
                        }
                        style={{
                          fontSize: "var(--text-xs)",
                          padding: "var(--space-2) var(--space-3)",
                        }}
                        aria-label={`Revoke bot status from ${userWithActivity.user.username}`}
                      >
                        Revoke Bot
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {users.length > 0 && (
          <nav
            aria-label="Users pagination"
            style={{
              display: "flex",
              gap: "var(--space-4)",
              justifyContent: "center",
              marginTop: "var(--space-8)",
            }}
          >
            <button
              className={styles.button + " " + styles.secondary}
              disabled={userPage === 0 || usersLoading}
              onClick={() => setUserPage(Math.max(0, userPage - 1))}
              aria-label="Go to previous page"
            >
              ← Previous
            </button>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: "var(--text-sm)",
              }}
              aria-live="polite"
              aria-atomic="true"
            >
              Page {userPage + 1} of {Math.ceil(usersTotal / userPageSize)}
            </div>
            <button
              className={styles.button + " " + styles.secondary}
              disabled={
                userPage >= Math.ceil(usersTotal / userPageSize) - 1 ||
                usersLoading
              }
              onClick={() => setUserPage(userPage + 1)}
              aria-label="Go to next page"
            >
              Next →
            </button>
          </nav>
        )}

        {/* Action Modal */}
        {renderModal()}

        {/* Create User Modal */}
        {showCreateModal && (
          <div
            className={styles.modalOverlay}
            onClick={closeCreateModal}
            role="presentation"
          >
            <div
              className={styles.modal}
              role="dialog"
              aria-modal="true"
              aria-labelledby="create-user-title"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 id="create-user-title" className={styles.modalTitle}>
                Create New User
              </h2>
              <p className={styles.modalDescription}>
                Create a new user account. They will receive login credentials.
              </p>

              {createUserError && (
                <div
                  className={styles.error}
                  role="alert"
                  style={{ marginBottom: "var(--space-4)" }}
                >
                  {createUserError}
                </div>
              )}

              <div className={styles.formGroup}>
                <label htmlFor="new-user-email" className={styles.formLabel}>
                  Email <span aria-hidden="true">*</span>
                </label>
                <input
                  id="new-user-email"
                  type="email"
                  className={styles.formInput}
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="user@example.com"
                  required
                  aria-required="true"
                  autoFocus
                />
              </div>

              <div className={styles.formGroup}>
                <label htmlFor="new-user-username" className={styles.formLabel}>
                  Username <span aria-hidden="true">*</span>
                </label>
                <input
                  id="new-user-username"
                  type="text"
                  className={styles.formInput}
                  value={newUserUsername}
                  onChange={(e) => setNewUserUsername(e.target.value)}
                  placeholder="username"
                  minLength={3}
                  maxLength={32}
                  required
                  aria-required="true"
                />
                <small
                  style={{
                    color: "var(--color-text-muted)",
                    fontSize: "var(--text-xs)",
                  }}
                >
                  3-32 characters
                </small>
              </div>

              <div className={styles.formGroup}>
                <label htmlFor="new-user-password" className={styles.formLabel}>
                  Password <span aria-hidden="true">*</span>
                </label>
                <input
                  id="new-user-password"
                  type="password"
                  className={styles.formInput}
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="••••••••"
                  minLength={8}
                  required
                  aria-required="true"
                />
                <small
                  style={{
                    color: "var(--color-text-muted)",
                    fontSize: "var(--text-xs)",
                  }}
                >
                  Minimum 8 characters
                </small>
              </div>

              <div className={styles.formGroup}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "var(--space-2)",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={newUserGrantAdmin}
                    onChange={(e) => setNewUserGrantAdmin(e.target.checked)}
                  />
                  <span>Grant global admin privileges</span>
                </label>
              </div>

              <div className={styles.modalActions}>
                <button
                  className={`${styles.button} ${styles.secondary}`}
                  onClick={closeCreateModal}
                  disabled={isCreatingUser}
                >
                  Cancel
                </button>
                <button
                  className={`${styles.button} ${styles.primary}`}
                  onClick={handleCreateUser}
                  disabled={
                    isCreatingUser ||
                    !newUserEmail ||
                    !newUserUsername ||
                    !newUserPassword
                  }
                  aria-busy={isCreatingUser}
                >
                  {isCreatingUser ? "Creating..." : "Create User"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Keyboard Shortcuts Modal */}
        <KeyboardShortcutsModal />
      </div>
    </AdminLayout>
  );
}
