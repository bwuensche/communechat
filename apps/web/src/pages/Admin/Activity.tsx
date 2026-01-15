// F020: Global Activity Log
// View all admin actions across the platform

import { useEffect } from 'react';
import { useAdminStore } from '../../stores/admin';
import { AdminLayout } from '../../components/Admin/AdminLayout';
import styles from '../../components/Admin/Admin.css';

export function AdminActivity() {
  const {
    activityLogs,
    activityTotal,
    activityLoading,
    activityError,
    activityPage,
    activityPageSize,
    setActivityPage,
    fetchActivityLogs,
  } = useAdminStore();

  useEffect(() => {
    fetchActivityLogs(0);
  }, []);

  const actionIcons: Record<string, string> = {
    USER_CREATED: '✨',
    USER_SUSPENDED: '🚫',
    USER_UNSUSPENDED: '✅',
    USER_EMAIL_VERIFIED: '📧',
    USER_PASSWORD_RESET_FORCED: '🔐',
    USER_DELETED: '🗑️',
    ADMIN_GRANTED: '👑',
    ADMIN_REVOKED: '👤',
    SYSTEM_SETTING_CHANGED: '⚙️',
  };

  return (
    <AdminLayout>
      <div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '28px', marginBottom: 'var(--space-8)' }}>
          Activity Log
        </h1>

        {activityError && <div className={styles.error}>{activityError}</div>}

        {/* Activity Timeline */}
        {activityLoading && !activityLogs.length ? (
          <div className={styles.loading}>
            <div className={styles.spinner} />
            Loading activity logs...
          </div>
        ) : activityLogs.length === 0 ? (
          <div className={styles.empty}>No activity recorded</div>
        ) : (
          <div className={styles.timeline}>
            {activityLogs.map((log) => (
              <div key={log.id} className={styles.timelineItem}>
                <div className={styles.timelineIcon}>
                  {actionIcons[log.actionType] || '📋'}
                </div>
                <div className={styles.timelineContent}>
                  <div className={styles.timelineHeader}>
                    <span className={styles.timelineAction}>{log.actionType}</span>
                    {log.targetType && (
                      <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                        on {log.targetType}
                      </span>
                    )}
                  </div>
                  <div className={styles.timelineMeta}>
                    {new Date(log.createdAt).toLocaleString()}
                    {log.ipAddress && ` • IP: ${log.ipAddress}`}
                  </div>
                  {log.metadata?.reason && (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-primary)', marginTop: 'var(--space-2)' }}>
                      Reason: {log.metadata.reason}
                    </div>
                  )}
                  {log.metadata && Object.keys(log.metadata).length > 0 && (
                    <details style={{ marginTop: 'var(--space-2)' }}>
                      <summary style={{ fontSize: '12px', cursor: 'pointer', color: 'var(--color-text-secondary)' }}>
                        Details
                      </summary>
                      <pre
                        style={{
                          fontSize: '11px',
                          backgroundColor: 'var(--color-bg-base)',
                          padding: 'var(--space-2)',
                          borderRadius: 'var(--radius-default)',
                          marginTop: 'var(--space-2)',
                          overflow: 'auto',
                        }}
                      >
                        {JSON.stringify(log.metadata, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Pagination */}
        {activityLogs.length > 0 && (
          <div style={{ display: 'flex', gap: 'var(--space-4)', justifyContent: 'center', marginTop: 'var(--space-8)' }}>
            <button
              className={styles.button + ' ' + styles.secondary}
              disabled={activityPage === 0 || activityLoading}
              onClick={() => setActivityPage(Math.max(0, activityPage - 1))}
            >
              ← Previous
            </button>
            <div style={{ display: 'flex', alignItems: 'center', fontSize: '13px' }}>
              Page {activityPage + 1} of {Math.ceil(activityTotal / activityPageSize)}
            </div>
            <button
              className={styles.button + ' ' + styles.secondary}
              disabled={activityPage >= Math.ceil(activityTotal / activityPageSize) - 1 || activityLoading}
              onClick={() => setActivityPage(activityPage + 1)}
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
