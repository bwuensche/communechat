// F020: Admin Layout Component
// Main layout wrapper with sidebar navigation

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
    { label: "Dashboard", path: "/admin", icon: "📊" },
    { label: "Users", path: "/admin/users", icon: "👥" },
    { label: "Servers", path: "/admin/servers", icon: "🏢" },
    { label: "Reports", path: "/admin/reports", icon: "📋" }, // F031
    { label: "Activity", path: "/admin/activity", icon: "📝" },
    { label: "Admins", path: "/admin/admins", icon: "🔐" },
    { label: "Settings", path: "/admin/settings", icon: "⚙️" },
  ];

  const isActive = (path: string) => location.pathname === path;

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className={styles.adminContainer}>
      {/* Sidebar */}
      <nav className={styles.adminSidebar}>
        <div className={styles.sidebarLogo}>🔒 Admin</div>

        <div className={styles.sidebarNav}>
          {navItems.map((item) => (
            <button
              key={item.path}
              className={`${styles.navItem} ${isActive(item.path) ? styles.active : ""}`}
              onClick={() => navigate(item.path)}
            >
              <span>{item.icon}</span>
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
          >
            Sign Out
          </button>
        </div>
      </nav>

      {/* Header */}
      <header className={styles.adminHeader}>
        <div className={styles.headerBreadcrumb}>
          <span className={styles.breadcrumbItem}>Commune</span>
          <span>/</span>
          <span className={styles.breadcrumbItem + " " + styles.active}>
            {navItems.find((item) => isActive(item.path))?.label || "Admin"}
          </span>
        </div>
        <div className={styles.headerActions}>
          <span
            style={{ fontSize: "12px", color: "var(--color-text-secondary)" }}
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
