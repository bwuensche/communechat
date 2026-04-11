// Admin Layout Component
// Main layout wrapper with sidebar navigation for the standalone admin app.
// Routes use root-level paths (/users, /servers) since this entire app IS admin.

import { ReactNode } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuthStore } from "../../stores/auth";
import styles from "./Admin.module.css";

interface AdminLayoutProps {
  children: ReactNode;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuthStore();

  const navItems = [
    { label: "Dashboard", path: "/", icon: "📊" },
    { label: "Users", path: "/users", icon: "👥" },
    { label: "Servers", path: "/servers", icon: "🏢" },
    { label: "Reports", path: "/reports", icon: "📋" },
    { label: "Activity", path: "/activity", icon: "📝" },
    { label: "Admins", path: "/admins", icon: "🔐" },
    { label: "Settings", path: "/settings", icon: "⚙️" },
  ];

  const isActive = (path: string) => {
    if (path === "/") return location.pathname === "/";
    return location.pathname === path;
  };

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className={styles.adminContainer}>
      {/* Sidebar */}
      <nav className={styles.adminSidebar} aria-label="Admin navigation">
        <div className={styles.sidebarLogo}>
          <span aria-hidden="true">🔒</span> Commune Admin
        </div>

        <div className={styles.sidebarNav}>
          {navItems.map((item) => (
            <button
              key={item.path}
              className={`${styles.navItem} ${isActive(item.path) ? styles.active : ""}`}
              onClick={() => navigate(item.path)}
              aria-current={isActive(item.path) ? "page" : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className={styles.sidebarUser}>
          <div className={styles.sidebarUserName}>{user?.username}</div>
          <div>{user?.email}</div>
          <button
            className={styles.navItem}
            onClick={handleLogout}
            style={{ marginTop: "var(--space-2)" }}
            aria-label="Sign out"
          >
            <span aria-hidden="true">👋</span>
            <span>Sign Out</span>
          </button>
        </div>
      </nav>

      {/* Header */}
      <header className={styles.adminHeader}>
        <div className={styles.headerBreadcrumb}>
          <span className={styles.breadcrumbItem}>Commune</span>
          <span aria-hidden="true">/</span>
          <span className={`${styles.breadcrumbItem} ${styles.active}`}>
            {navItems.find((item) => isActive(item.path))?.label || "Admin"}
          </span>
        </div>
        <div className={styles.headerActions}>
          <span
            style={{ fontSize: "12px", color: "var(--color-text-secondary)" }}
            aria-live="polite"
          >
            {new Date().toLocaleTimeString()}
          </span>
        </div>
      </header>

      {/* Content */}
      <main className={styles.adminContent}>{children}</main>
    </div>
  );
}
