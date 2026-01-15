// F020: User Management Page
// List, search, and manage all platform users

import { useEffect, useState } from 'react';
import { useAdminStore } from '../../stores/admin';
import { AdminLayout } from '../../components/Admin/AdminLayout';
import styles from '../../components/Admin/Admin.css';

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
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  useEffect(() => {
    searchUsers(userSearchQuery, userFilters, 0);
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

  const handleSuspend = async (userId: string) => {
    setActionLoading(true);
    try {
      const reason = prompt('Enter suspension reason:');
      if (reason) {
        await suspendUser(userId, reason);
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnsuspend = async (userId: string) => {
    setActionLoading(true);
    try {
      await unsuspendUser(userId);
    } finally {
      setActionLoading(false);
    }
  };

  const handleForceReset = async (userId: string) => {
    setActionLoading(true);
    try {
      await forcePasswordReset(userId);
      alert('Password reset forced. User must reset on next login.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleGrantAdmin = async (userId: string) => {
    setActionLoading(true);
    try {
      await grantAdmin(userId);
      alert('User promoted to global admin.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevokeAdmin = async (userId: string) => {
    setActionLoading(true);
    try {
      await revokeAdmin(userId);
      alert('User demoted from global admin.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <AdminLayout>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-8)' }}>
          <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '28px' }}>User Management</h1>
          <button
            className={styles.button + ' ' + styles.primary}
            onClick={() => setShowCreateModal(true)}
          >
            + Create User
          </button>
        </div>

        {/* Search & Filter */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-8)' }}>
          <input
            type="text"
            className={styles.formInput}
            placeholder="Search by email or username..."
            value={userSearchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            style={{ gridColumn: '1 / -1' }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <input
              type="checkbox"
              checked={userFilters.verified === true}
              onChange={(e) => handleFilterChange('verified', e.target.checked ? true : undefined)}
            />
            <span style={{ fontSize: '13px' }}>Verified Only</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <input
              type="checkbox"
              checked={userFilters.suspended === true}
              onChange={(e) => handleFilterChange('suspended', e.target.checked ? true : undefined)}
            />
            <span style={{ fontSize: '13px' }}>Suspended Only</span>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            <input
              type="checkbox"
              checked={userFilters.admin === true}
              onChange={(e) => handleFilterChange('admin', e.target.checked ? true : undefined)}
            />
            <span style={{ fontSize: '13px' }}>Admins Only</span>
          </label>
        </div>

        {usersError && <div className={styles.error}>{usersError}</div>}

        {/* Users Table */}
        <div className={styles.tableContainer}>
          <div className={styles.tableHeader}>
            <div>Username</div>
            <div>Email</div>
            <div>Status</div>
            <div>Created</div>
            <div>Actions</div>
          </div>

          {usersLoading && !users.length ? (
            <div className={styles.loading}>
              <div className={styles.spinner} />
              Loading users...
            </div>
          ) : users.length === 0 ? (
            <div className={styles.empty}>No users found</div>
          ) : (
            users.map((user) => (
              <div key={user.id} className={styles.tableRow}>
                <div className={styles.tableCell}>{user.username}</div>
                <div className={styles.tableCellMono}>{user.email}</div>
                <div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                    {user.emailVerified && <span className={styles.badge + ' ' + styles.success}>Verified</span>}
                    {user.suspendedAt && <span className={styles.badge + ' ' + styles.error}>Suspended</span>}
                    {user.isGlobalAdmin && <span className={styles.badge + ' ' + styles.primary}>Admin</span>}
                  </div>
                </div>
                <div className={styles.tableCell}>{new Date(user.createdAt).toLocaleDateString()}</div>
                <div>
                  <button
                    className={styles.button + ' ' + styles.secondary}
                    disabled={actionLoading}
                    onClick={() =>
                      user.suspendedAt ? handleUnsuspend(user.id) : handleSuspend(user.id)
                    }
                    style={{ fontSize: '11px', padding: 'var(--space-2) var(--space-3)' }}
                  >
                    {user.suspendedAt ? 'Unsuspend' : 'Suspend'}
                  </button>
                  <button
                    className={styles.button + ' ' + styles.secondary}
                    disabled={actionLoading}
                    onClick={() => handleForceReset(user.id)}
                    style={{ fontSize: '11px', padding: 'var(--space-2) var(--space-3)', marginLeft: 'var(--space-2)' }}
                  >
                    Force Reset
                  </button>
                  {!user.isGlobalAdmin ? (
                    <button
                      className={styles.button + ' ' + styles.secondary}
                      disabled={actionLoading}
                      onClick={() => handleGrantAdmin(user.id)}
                      style={{ fontSize: '11px', padding: 'var(--space-2) var(--space-3)', marginLeft: 'var(--space-2)' }}
                    >
                      Make Admin
                    </button>
                  ) : (
                    <button
                      className={styles.button + ' ' + styles.danger}
                      disabled={actionLoading}
                      onClick={() => handleRevokeAdmin(user.id)}
                      style={{ fontSize: '11px', padding: 'var(--space-2) var(--space-3)', marginLeft: 'var(--space-2)' }}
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
          <div style={{ display: 'flex', gap: 'var(--space-4)', justifyContent: 'center', marginTop: 'var(--space-8)' }}>
            <button
              className={styles.button + ' ' + styles.secondary}
              disabled={userPage === 0 || usersLoading}
              onClick={() => setUserPage(Math.max(0, userPage - 1))}
            >
              ← Previous
            </button>
            <div style={{ display: 'flex', alignItems: 'center', fontSize: '13px' }}>
              Page {userPage + 1} of {Math.ceil(usersTotal / userPageSize)}
            </div>
            <button
              className={styles.button + ' ' + styles.secondary}
              disabled={userPage >= Math.ceil(usersTotal / userPageSize) - 1 || usersLoading}
              onClick={() => setUserPage(userPage + 1)}
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
