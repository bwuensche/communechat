// F020: User Management Page
// List, search, and manage all platform users

import { useEffect, useState, useRef, useCallback } from 'react';
import { useAdminStore } from '../../stores/admin';
import { AdminLayout } from '../../components/Admin/AdminLayout';
import styles from '../../components/Admin/Admin.css';

interface ModalState {
  type: 'suspend' | 'unsuspend' | 'forceReset' | 'grantAdmin' | 'revokeAdmin' | 'success' | 'error' | null;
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
  } = useAdminStore();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [modal, setModal] = useState<ModalState>({ type: null });
  const [suspendReason, setSuspendReason] = useState('');

  const modalRef = useRef<HTMLDivElement>(null);
  const reasonInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    searchUsers(userSearchQuery, userFilters, 0);
  }, []);

  // Focus management for modals
  useEffect(() => {
    if (modal.type === 'suspend' && reasonInputRef.current) {
      reasonInputRef.current.focus();
    } else if (modal.type && modalRef.current) {
      modalRef.current.focus();
    }
  }, [modal.type]);

  // Handle escape key to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modal.type) {
        closeModal();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [modal.type]);

  const closeModal = useCallback(() => {
    setModal({ type: null });
    setSuspendReason('');
  }, []);

  const handleSearch = (query: string) => {
    setUserSearchQuery(query);
    searchUsers(query, userFilters, 0);
  };

  const handleFilterChange = (key: keyof typeof userFilters, value: boolean | undefined) => {
    const newFilters = { ...userFilters, [key]: value };
    setUserFilters(newFilters);
    searchUsers(userSearchQuery, newFilters, 0);
  };

  const openSuspendModal = (userId: string, username: string) => {
    setModal({ type: 'suspend', userId, username });
    setSuspendReason('');
  };

  const openConfirmModal = (
    type: 'unsuspend' | 'forceReset' | 'grantAdmin' | 'revokeAdmin',
    userId: string,
    username: string
  ) => {
    setModal({ type, userId, username });
  };

  const handleSuspendConfirm = async () => {
    if (!modal.userId || !suspendReason.trim()) return;

    setActionLoading(true);
    try {
      await suspendUser(modal.userId, suspendReason.trim());
      setModal({ type: 'success', message: `User ${modal.username} has been suspended.` });
    } catch {
      setModal({ type: 'error', message: 'Failed to suspend user. Please try again.' });
    } finally {
      setActionLoading(false);
      setSuspendReason('');
    }
  };

  const handleUnsuspendConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await unsuspendUser(modal.userId);
      setModal({ type: 'success', message: `User ${modal.username} has been unsuspended.` });
    } catch {
      setModal({ type: 'error', message: 'Failed to unsuspend user. Please try again.' });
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
        type: 'success',
        message: `Password reset forced for ${modal.username}. User must reset on next login.`,
      });
    } catch {
      setModal({ type: 'error', message: 'Failed to force password reset. Please try again.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleGrantAdminConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await grantAdmin(modal.userId);
      setModal({ type: 'success', message: `${modal.username} has been promoted to global admin.` });
    } catch {
      setModal({ type: 'error', message: 'Failed to grant admin privileges. Please try again.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevokeAdminConfirm = async () => {
    if (!modal.userId) return;

    setActionLoading(true);
    try {
      await revokeAdmin(modal.userId);
      setModal({ type: 'success', message: `${modal.username} has been demoted from global admin.` });
    } catch {
      setModal({ type: 'error', message: 'Failed to revoke admin privileges. Please try again.' });
    } finally {
      setActionLoading(false);
    }
  };

  const getModalTitle = () => {
    switch (modal.type) {
      case 'suspend':
        return 'Suspend User';
      case 'unsuspend':
        return 'Unsuspend User';
      case 'forceReset':
        return 'Force Password Reset';
      case 'grantAdmin':
        return 'Grant Admin Privileges';
      case 'revokeAdmin':
        return 'Revoke Admin Privileges';
      case 'success':
        return 'Success';
      case 'error':
        return 'Error';
      default:
        return '';
    }
  };

  const getModalDescription = () => {
    switch (modal.type) {
      case 'suspend':
        return `Enter a reason for suspending ${modal.username}. This will immediately log them out and prevent future logins.`;
      case 'unsuspend':
        return `Are you sure you want to unsuspend ${modal.username}? They will be able to log in again.`;
      case 'forceReset':
        return `Are you sure you want to force ${modal.username} to reset their password? They will be logged out and required to reset on next login.`;
      case 'grantAdmin':
        return `Are you sure you want to grant global admin privileges to ${modal.username}? They will have full platform access.`;
      case 'revokeAdmin':
        return `Are you sure you want to revoke admin privileges from ${modal.username}? They will lose all admin access.`;
      default:
        return modal.message || '';
    }
  };

  const renderModal = () => {
    if (!modal.type) return null;

    const isConfirmation = ['unsuspend', 'forceReset', 'grantAdmin', 'revokeAdmin'].includes(modal.type);
    const isResult = ['success', 'error'].includes(modal.type);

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

          {modal.type === 'suspend' && (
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
                  className={`${styles.button} ${modal.type === 'revokeAdmin' ? styles.danger : styles.primary}`}
                  onClick={() => {
                    switch (modal.type) {
                      case 'suspend':
                        handleSuspendConfirm();
                        break;
                      case 'unsuspend':
                        handleUnsuspendConfirm();
                        break;
                      case 'forceReset':
                        handleForceResetConfirm();
                        break;
                      case 'grantAdmin':
                        handleGrantAdminConfirm();
                        break;
                      case 'revokeAdmin':
                        handleRevokeAdminConfirm();
                        break;
                    }
                  }}
                  disabled={actionLoading || (modal.type === 'suspend' && !suspendReason.trim())}
                  aria-busy={actionLoading}
                >
                  {actionLoading ? 'Processing...' : 'Confirm'}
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-8)' }}>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '28px' }}>User Management</h1>
          <button
            className={styles.button + ' ' + styles.primary}
            onClick={() => setShowCreateModal(true)}
            aria-label="Create new user"
          >
            + Create User
          </button>
        </div>

        {/* Search & Filter */}
        <div
          role="search"
          aria-label="User search and filters"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-8)' }}
        >
          <input
            type="search"
            className={styles.formInput}
            placeholder="Search by email or username..."
            value={userSearchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            style={{ gridColumn: '1 / -1' }}
            aria-label="Search users by email or username"
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <input
              type="checkbox"
              checked={userFilters.verified === true}
              onChange={(e) => handleFilterChange('verified', e.target.checked ? true : undefined)}
              aria-describedby="filter-verified-desc"
            />
            <span id="filter-verified-desc" style={{ fontSize: 'var(--text-sm)' }}>Verified Only</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <input
              type="checkbox"
              checked={userFilters.suspended === true}
              onChange={(e) => handleFilterChange('suspended', e.target.checked ? true : undefined)}
              aria-describedby="filter-suspended-desc"
            />
            <span id="filter-suspended-desc" style={{ fontSize: 'var(--text-sm)' }}>Suspended Only</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <input
              type="checkbox"
              checked={userFilters.admin === true}
              onChange={(e) => handleFilterChange('admin', e.target.checked ? true : undefined)}
              aria-describedby="filter-admin-desc"
            />
            <span id="filter-admin-desc" style={{ fontSize: 'var(--text-sm)' }}>Admins Only</span>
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
            <div role="columnheader">Username</div>
            <div role="columnheader">Email</div>
            <div role="columnheader">Status</div>
            <div role="columnheader">Created</div>
            <div role="columnheader">Actions</div>
          </div>

          {usersLoading && !users.length ? (
            <div className={styles.loading} role="status" aria-live="polite">
              <div className={styles.spinner} aria-hidden="true" />
              Loading users...
            </div>
          ) : users.length === 0 ? (
            <div className={styles.empty} role="status">No users found</div>
          ) : (
            users.map((user) => (
              <div key={user.id} className={styles.tableRow} role="row">
                <div className={styles.tableCell} role="cell">{user.username}</div>
                <div className={styles.tableCellMono} role="cell">{user.email}</div>
                <div role="cell">
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    {user.emailVerified && <span className={styles.badge + ' ' + styles.success}>Verified</span>}
                    {user.suspendedAt && <span className={styles.badge + ' ' + styles.error}>Suspended</span>}
                    {user.isGlobalAdmin && <span className={styles.badge + ' ' + styles.primary}>Admin</span>}
                  </div>
                </div>
                <div className={styles.tableCell} role="cell">
                  {new Date(user.createdAt).toLocaleDateString()}
                </div>
                <div role="cell">
                  <button
                    className={styles.button + ' ' + styles.secondary}
                    disabled={actionLoading}
                    onClick={() =>
                      user.suspendedAt
                        ? openConfirmModal('unsuspend', user.id, user.username)
                        : openSuspendModal(user.id, user.username)
                    }
                    style={{ fontSize: 'var(--text-xs)', padding: 'var(--space-2) var(--space-3)' }}
                    aria-label={user.suspendedAt ? `Unsuspend ${user.username}` : `Suspend ${user.username}`}
                  >
                    {user.suspendedAt ? 'Unsuspend' : 'Suspend'}
                  </button>
                  <button
                    className={styles.button + ' ' + styles.secondary}
                    disabled={actionLoading}
                    onClick={() => openConfirmModal('forceReset', user.id, user.username)}
                    style={{ fontSize: 'var(--text-xs)', padding: 'var(--space-2) var(--space-3)', marginLeft: 'var(--space-2)' }}
                    aria-label={`Force password reset for ${user.username}`}
                  >
                    Force Reset
                  </button>
                  {!user.isGlobalAdmin ? (
                    <button
                      className={styles.button + ' ' + styles.secondary}
                      disabled={actionLoading}
                      onClick={() => openConfirmModal('grantAdmin', user.id, user.username)}
                      style={{ fontSize: 'var(--text-xs)', padding: 'var(--space-2) var(--space-3)', marginLeft: 'var(--space-2)' }}
                      aria-label={`Grant admin privileges to ${user.username}`}
                    >
                      Make Admin
                    </button>
                  ) : (
                    <button
                      className={styles.button + ' ' + styles.danger}
                      disabled={actionLoading}
                      onClick={() => openConfirmModal('revokeAdmin', user.id, user.username)}
                      style={{ fontSize: 'var(--text-xs)', padding: 'var(--space-2) var(--space-3)', marginLeft: 'var(--space-2)' }}
                      aria-label={`Revoke admin privileges from ${user.username}`}
                    >
                      Revoke Admin
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Pagination */}
        {users.length > 0 && (
          <nav
            aria-label="Users pagination"
            style={{ display: 'flex', gap: 'var(--space-4)', justifyContent: 'center', marginTop: 'var(--space-8)' }}
          >
            <button
              className={styles.button + ' ' + styles.secondary}
              disabled={userPage === 0 || usersLoading}
              onClick={() => setUserPage(Math.max(0, userPage - 1))}
              aria-label="Go to previous page"
            >
              ← Previous
            </button>
            <div
              style={{ display: 'flex', alignItems: 'center', fontSize: 'var(--text-sm)' }}
              aria-live="polite"
              aria-atomic="true"
            >
              Page {userPage + 1} of {Math.ceil(usersTotal / userPageSize)}
            </div>
            <button
              className={styles.button + ' ' + styles.secondary}
              disabled={userPage >= Math.ceil(usersTotal / userPageSize) - 1 || usersLoading}
              onClick={() => setUserPage(userPage + 1)}
              aria-label="Go to next page"
            >
              Next →
            </button>
          </nav>
        )}

        {/* Modal */}
        {renderModal()}
      </div>
    </AdminLayout>
  );
}
