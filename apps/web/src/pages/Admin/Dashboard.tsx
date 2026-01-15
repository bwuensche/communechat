// F020: Admin Dashboard
// Main admin dashboard showing platform statistics and quick actions

import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminStore } from '../../stores/admin';
import { AdminLayout } from '../../components/Admin/AdminLayout';
import styles from '../../components/Admin/Admin.css';

export function AdminDashboard() {
  const navigate = useNavigate();
  const { stats, statsLoading, statsError, fetchStats } = useAdminStore();

  useEffect(() => {
    fetchStats();
    // Refresh every 30 seconds
    const interval = setInterval(fetchStats, 30000);
    return () => clearInterval(interval);
  }, [fetchStats]);

  if (statsLoading && !stats) {
    return (
      <AdminLayout>
        <div className={styles.loading}>
          <div className={styles.spinner} />
          Loading dashboard...
        </div>
      </AdminLayout>
    );
  }

  if (statsError) {
    return (
      <AdminLayout>
        <div className={styles.error}>Error loading dashboard: {statsError}</div>
      </AdminLayout>
    );
  }

  if (!stats) {
    return (
      <AdminLayout>
        <div className={styles.empty}>No data available</div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '28px', marginBottom: 'var(--space-8)' }}>
          Platform Dashboard
        </h1>

        {/* Primary Stats Grid */}
        <div className={styles.statGrid}>
          <div className={styles.statCard}>
            <div className={styles.statLabel}>Total Users</div>
            <div className={styles.statValue}>{stats.totalUsers.toLocaleString()}</div>
            <div className={styles.statChange + ' ' + styles.positive}>
              +{stats.registrationsToday} today
            </div>
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Active Users (24h)</div>
            <div className={styles.statValue}>{stats.activeUsers.today.toLocaleString()}</div>
            <div className={styles.statChange}>
              {((stats.activeUsers.today / stats.totalUsers) * 100).toFixed(1)}% of total
            </div>
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Total Servers</div>
            <div className={styles.statValue}>{stats.totalServers.toLocaleString()}</div>
            <div className={styles.statChange + ' ' + styles.positive}>
              +{stats.newServersToday} today
            </div>
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Global Admins</div>
            <div className={styles.statValue}>{stats.globalAdminCount}</div>
            <div className={styles.statChange}>
              {stats.suspendedUserCount} users suspended
            </div>
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Email Verified</div>
            <div className={styles.statValue}>{((stats.emailVerifiedCount / stats.totalUsers) * 100).toFixed(0)}%</div>
            <div className={styles.statChange}>
              {stats.emailVerifiedCount.toLocaleString()} verified
            </div>
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Active (7 days)</div>
            <div className={styles.statValue}>{stats.activeUsers.week.toLocaleString()}</div>
            <div className={styles.statChange}>
              {((stats.activeUsers.week / stats.totalUsers) * 100).toFixed(1)}% of total
            </div>
          </div>
        </div>

        {/* Quick Actions */}
        <div style={{ marginBottom: 'var(--space-8)' }}>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '18px', marginBottom: 'var(--space-4)' }}>
            Quick Actions
          </h2>
          <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
            <button
              className={styles.button + ' ' + styles.primary}
              onClick={() => navigate('/admin/users')}
            >
              👥 Manage Users
            </button>
            <button
              className={styles.button + ' ' + styles.primary}
              onClick={() => navigate('/admin/servers')}
            >
              🏢 View Servers
            </button>
            <button
              className={styles.button + ' ' + styles.primary}
              onClick={() => navigate('/admin/activity')}
            >
              📝 View Activity Log
            </button>
            <button
              className={styles.button + ' ' + styles.primary}
              onClick={() => navigate('/admin/admins')}
            >
              🔐 Manage Admins
            </button>
          </div>
        </div>

        {/* Weekly Breakdown */}
        <div>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '18px', marginBottom: 'var(--space-4)' }}>
            Weekly Activity
          </h2>
          <div className={styles.tableContainer}>
            <div className={styles.tableHeader}>
              <div>Metric</div>
              <div>Today</div>
              <div>This Week</div>
              <div>This Month</div>
            </div>
            <div className={styles.tableRow}>
              <div className={styles.tableCell}>Active Users</div>
              <div className={styles.tableCell}>{stats.activeUsers.today.toLocaleString()}</div>
              <div className={styles.tableCell}>{stats.activeUsers.week.toLocaleString()}</div>
              <div className={styles.tableCell}>{stats.activeUsers.month.toLocaleString()}</div>
            </div>
            <div className={styles.tableRow}>
              <div className={styles.tableCell}>New Registrations</div>
              <div className={styles.tableCell}>{stats.registrationsToday.toLocaleString()}</div>
              <div className={styles.tableCell}>{(stats.registrationsToday * 7).toLocaleString()}</div>
              <div className={styles.tableCell}>{(stats.registrationsToday * 30).toLocaleString()}</div>
            </div>
            <div className={styles.tableRow}>
              <div className={styles.tableCell}>New Servers</div>
              <div className={styles.tableCell}>{stats.newServersToday.toLocaleString()}</div>
              <div className={styles.tableCell}>{(stats.newServersToday * 7).toLocaleString()}</div>
              <div className={styles.tableCell}>{(stats.newServersToday * 30).toLocaleString()}</div>
            </div>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
