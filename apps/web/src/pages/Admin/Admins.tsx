// F020: Global Admin Management
// View and manage global admin users

import { useEffect } from "react";
import { useAdminStore } from "../../stores/admin";
import { AdminLayout } from "../../components/Admin";
import styles from "../../components/Admin/Admin.module.css";

export function AdminAdmins() {
  const { users, usersLoading, usersError, setUserFilters, searchUsers } =
    useAdminStore();

  useEffect(() => {
    setUserFilters({ admin: true });
    searchUsers("", { admin: true }, 0);
  }, []);

  const adminUsers = users.filter((u) => u.isGlobalAdmin);

  return (
    <AdminLayout>
      <div>
        <h1
          style={{
            fontFamily: "var(--font-display)",
            fontSize: "28px",
            marginBottom: "var(--space-8)",
          }}
        >
          Global Admin Management
        </h1>

        <p
          style={{
            fontSize: "14px",
            color: "var(--color-text-secondary)",
            marginBottom: "var(--space-8)",
          }}
        >
          Manage global administrators with platform-wide access.
        </p>

        {usersError && <div className={styles.error}>{usersError}</div>}

        {/* Admins List */}
        <div className={styles.tableContainer}>
          <div className={styles.tableHeader}>
            <div>Username</div>
            <div>Email</div>
            <div>Created</div>
          </div>

          {usersLoading && !adminUsers.length ? (
            <div className={styles.loading}>
              <div className={styles.spinner} />
              Loading admins...
            </div>
          ) : adminUsers.length === 0 ? (
            <div className={styles.empty}>No global admins found</div>
          ) : (
            adminUsers.map((userWithActivity) => (
              <div key={userWithActivity.user.id} className={styles.tableRow}>
                <div className={styles.tableCell} style={{ fontWeight: "600" }}>
                  👑 {userWithActivity.user.username}
                </div>
                <div className={styles.tableCellMono}>
                  {userWithActivity.user.email}
                </div>
                <div className={styles.tableCell}>
                  {new Date(
                    userWithActivity.user.createdAt,
                  ).toLocaleDateString()}
                </div>
              </div>
            ))
          )}
        </div>

        <div
          style={{
            marginTop: "var(--space-8)",
            padding: "var(--space-6)",
            backgroundColor: "var(--color-bg-elevated)",
            borderRadius: "var(--radius-lg)",
            border: "1px solid var(--color-border-subtle)",
          }}
        >
          <h3
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "16px",
              marginBottom: "var(--space-2)",
            }}
          >
            Grant New Admin
          </h3>
          <p
            style={{
              fontSize: "13px",
              color: "var(--color-text-secondary)",
              marginBottom: "var(--space-4)",
            }}
          >
            Go to Users tab and use "Make Admin" button on any user to promote
            them to global admin.
          </p>
        </div>
      </div>
    </AdminLayout>
  );
}
