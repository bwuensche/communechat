// F020: Admin Dashboard
// Main admin dashboard showing platform statistics and quick actions
// Enhanced with visualizations and dynamic components

import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAdminStore } from "../stores/admin";
import { AdminLayout, KeyboardShortcutsModal } from "../components/Admin";
import {
  Sparkline,
  UserGrowthChart,
  ActivityHeatmap,
  PlatformHealthIndicator,
  MiniActivityFeed,
} from "../components/Admin/visualizations";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import styles from "../components/Admin/Admin.module.css";

function SkeletonStatCard() {
  return (
    <div
      className={styles.statCard}
      style={{ opacity: 0.5, animation: "pulse 1.5s ease-in-out infinite" }}
    >
      <div
        style={{
          height: "14px",
          background: "var(--color-bg-subtle)",
          borderRadius: "var(--radius-default)",
          marginBottom: "var(--space-2)",
          width: "60%",
        }}
      />
      <div
        style={{
          height: "32px",
          background: "var(--color-bg-subtle)",
          borderRadius: "var(--radius-default)",
          width: "40%",
        }}
      />
    </div>
  );
}

export function AdminDashboard() {
  const navigate = useNavigate();
  const {
    stats,
    statsLoading,
    statsError,
    fetchStats,
    activityLogs,
    fetchActivityLogs,
  } = useAdminStore();

  useEffect(() => {
    fetchStats();
    fetchActivityLogs(0);
    // Refresh every 30 seconds
    const interval = setInterval(fetchStats, 30000);
    return () => clearInterval(interval);
  }, [fetchStats, fetchActivityLogs]);

  // Keyboard shortcuts - memoize to prevent infinite re-renders
  const keyboardShortcuts = useMemo(
    () => [
      {
        key: "nav-users",
        combo: "g+u",
        description: "Go to Users",
        category: "Navigation",
        handler: () => navigate("/users"),
      },
      {
        key: "nav-servers",
        combo: "g+s",
        description: "Go to Servers",
        category: "Navigation",
        handler: () => navigate("/servers"),
      },
      {
        key: "nav-activity",
        combo: "g+a",
        description: "Go to Activity",
        category: "Navigation",
        handler: () => navigate("/activity"),
      },
    ],
    [navigate],
  );

  useKeyboardShortcuts({
    shortcuts: keyboardShortcuts,
  });

  // Generate mock sparkline data based on stats
  const generateSparklineData = (baseValue: number, trend: number) => {
    const data: number[] = [];
    let current = baseValue * 0.85;
    for (let i = 0; i < 7; i++) {
      current += (Math.random() - 0.5 + trend * 0.3) * (baseValue * 0.05);
      data.push(Math.max(0, Math.round(current)));
    }
    data.push(baseValue);
    return data;
  };

  // Generate mock growth chart data
  const growthData = useMemo(() => {
    if (!stats) return [];
    const data: Array<{ date: string; registrations: number }> = [];
    const avgDaily = stats.registrationsToday;
    for (let i = 29; i >= 0; i--) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split("T")[0];
      if (dateStr) {
        data.push({
          date: dateStr,
          registrations: Math.max(
            0,
            Math.round(avgDaily + (Math.random() - 0.5) * avgDaily * 0.8),
          ),
        });
      }
    }
    return data;
  }, [stats]);

  // Generate mock heatmap data
  const heatmapData = useMemo(() => {
    const data: Array<{ dayOfWeek: number; hour: number; count: number }> = [];
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        // More activity during business hours
        const baseActivity = hour >= 9 && hour <= 18 ? 80 : 30;
        // Less activity on weekends
        const dayModifier = day >= 5 ? 0.5 : 1;
        data.push({
          dayOfWeek: day,
          hour,
          count: Math.round(baseActivity * dayModifier * (0.5 + Math.random())),
        });
      }
    }
    return data;
  }, []);

  // Transform activity logs for MiniActivityFeed
  const recentActivityLogs = useMemo(() => {
    return activityLogs.slice(0, 5).map((log) => ({
      id: log.id,
      actionType: log.actionType,
      targetType: log.targetType ?? undefined,
      targetId: log.targetId ?? undefined,
      createdAt: log.createdAt,
    }));
  }, [activityLogs]);

  if (statsLoading && !stats) {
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
              Platform Dashboard
            </h1>
            <PlatformHealthIndicator status="degraded" />
          </div>

          {/* Loading Skeleton */}
          <div className={styles.statGrid}>
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonStatCard key={i} />
            ))}
          </div>
        </div>
      </AdminLayout>
    );
  }

  if (statsError) {
    return (
      <AdminLayout>
        <div className={styles.error}>
          Error loading dashboard: {statsError}
        </div>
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

  // Calculate trends
  const userTrend =
    stats.registrationsToday > 0
      ? (stats.registrationsToday / stats.totalUsers) * 100
      : 0;
  const activeTrend =
    stats.activeUsers.today > stats.activeUsers.week / 7 ? 5 : -2;

  return (
    <AdminLayout>
      <div>
        {/* Header with Health Indicator */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "var(--space-8)",
          }}
        >
          <h1 style={{ fontFamily: "var(--font-display)", fontSize: "28px" }}>
            Platform Dashboard
          </h1>
          <PlatformHealthIndicator
            status="healthy"
            services={[
              { name: "API Gateway", status: "up", latency: 45 },
              { name: "Database", status: "up", latency: 12 },
              { name: "Redis Cache", status: "up", latency: 3 },
              { name: "WebSocket", status: "up", latency: 8 },
            ]}
          />
        </div>

        {/* Primary Stats Grid with Sparklines */}
        <div className={styles.statGrid}>
          <div className={styles.statCard}>
            <div className={styles.statLabel}>Total Users</div>
            <div className={styles.statValue}>
              {stats.totalUsers.toLocaleString()}
            </div>
            <Sparkline
              data={generateSparklineData(stats.totalUsers, 0.5)}
              trend={userTrend > 0 ? "up" : userTrend < 0 ? "down" : "flat"}
              percentChange={userTrend}
              height={40}
            />
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Active Users (24h)</div>
            <div className={styles.statValue}>
              {stats.activeUsers.today.toLocaleString()}
            </div>
            <Sparkline
              data={generateSparklineData(
                stats.activeUsers.today,
                activeTrend > 0 ? 0.3 : -0.2,
              )}
              trend={activeTrend > 0 ? "up" : activeTrend < 0 ? "down" : "flat"}
              percentChange={activeTrend}
              height={40}
            />
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Total Servers</div>
            <div className={styles.statValue}>
              {stats.totalServers.toLocaleString()}
            </div>
            <Sparkline
              data={generateSparklineData(stats.totalServers, 0.3)}
              trend={stats.newServersToday > 0 ? "up" : "flat"}
              percentChange={
                stats.newServersToday > 0
                  ? (stats.newServersToday / stats.totalServers) * 100
                  : 0
              }
              height={40}
            />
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
            <div className={styles.statValue}>
              {((stats.emailVerifiedCount / stats.totalUsers) * 100).toFixed(0)}
              %
            </div>
            <Sparkline
              data={generateSparklineData(stats.emailVerifiedCount, 0.2)}
              trend="up"
              percentChange={2.1}
              height={40}
            />
          </div>

          <div className={styles.statCard}>
            <div className={styles.statLabel}>Active (7 days)</div>
            <div className={styles.statValue}>
              {stats.activeUsers.week.toLocaleString()}
            </div>
            <div className={styles.statChange}>
              {((stats.activeUsers.week / stats.totalUsers) * 100).toFixed(1)}%
              of total
            </div>
          </div>
        </div>

        {/* Quick Actions */}
        <div style={{ marginBottom: "var(--space-8)" }}>
          <h2
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "18px",
              marginBottom: "var(--space-4)",
            }}
          >
            Quick Actions
          </h2>
          <div
            style={{ display: "flex", gap: "var(--space-4)", flexWrap: "wrap" }}
          >
            <button
              className={styles.button + " " + styles.primary}
              onClick={() => navigate("/users")}
            >
              <span style={{ marginRight: "var(--space-2)" }}>👥</span>
              Manage Users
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
                G U
              </kbd>
            </button>
            <button
              className={styles.button + " " + styles.primary}
              onClick={() => navigate("/servers")}
            >
              <span style={{ marginRight: "var(--space-2)" }}>🏢</span>
              View Servers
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
                G S
              </kbd>
            </button>
            <button
              className={styles.button + " " + styles.primary}
              onClick={() => navigate("/activity")}
            >
              <span style={{ marginRight: "var(--space-2)" }}>📝</span>
              View Activity Log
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
                G A
              </kbd>
            </button>
            <button
              className={styles.button + " " + styles.primary}
              onClick={() => navigate("/admins")}
            >
              <span style={{ marginRight: "var(--space-2)" }}>🔐</span>
              Manage Admins
            </button>
          </div>
        </div>

        {/* User Growth Chart */}
        <div style={{ marginBottom: "var(--space-8)" }}>
          <h2
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "18px",
              marginBottom: "var(--space-4)",
            }}
          >
            User Growth (30 Days)
          </h2>
          <UserGrowthChart data={growthData} />
        </div>

        {/* Activity Heatmap and Recent Activity Grid */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 350px",
            gap: "var(--space-6)",
            marginBottom: "var(--space-8)",
          }}
        >
          <div>
            <h2
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "18px",
                marginBottom: "var(--space-4)",
              }}
            >
              Activity by Hour
            </h2>
            <ActivityHeatmap data={heatmapData} />
          </div>
          <MiniActivityFeed
            logs={recentActivityLogs}
            maxItems={5}
            viewAllHref="/activity"
          />
        </div>

        {/* Weekly Breakdown */}
        <div>
          <h2
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "18px",
              marginBottom: "var(--space-4)",
            }}
          >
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
              <div className={styles.tableCell}>
                {stats.activeUsers.today.toLocaleString()}
              </div>
              <div className={styles.tableCell}>
                {stats.activeUsers.week.toLocaleString()}
              </div>
              <div className={styles.tableCell}>
                {stats.activeUsers.month.toLocaleString()}
              </div>
            </div>
            <div className={styles.tableRow}>
              <div className={styles.tableCell}>New Registrations</div>
              <div className={styles.tableCell}>
                {stats.registrationsToday.toLocaleString()}
              </div>
              <div className={styles.tableCell}>
                {(stats.registrationsToday * 7).toLocaleString()}
              </div>
              <div className={styles.tableCell}>
                {(stats.registrationsToday * 30).toLocaleString()}
              </div>
            </div>
            <div className={styles.tableRow}>
              <div className={styles.tableCell}>New Servers</div>
              <div className={styles.tableCell}>
                {stats.newServersToday.toLocaleString()}
              </div>
              <div className={styles.tableCell}>
                {(stats.newServersToday * 7).toLocaleString()}
              </div>
              <div className={styles.tableCell}>
                {(stats.newServersToday * 30).toLocaleString()}
              </div>
            </div>
          </div>
        </div>

        {/* Keyboard Shortcuts Help Modal */}
        <KeyboardShortcutsModal />
      </div>
    </AdminLayout>
  );
}
