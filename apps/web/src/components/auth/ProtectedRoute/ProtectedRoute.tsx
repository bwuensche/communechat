import { ReactNode, useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthStore } from "../../../stores/auth";
import styles from "./ProtectedRoute.module.css";

interface ProtectedRouteProps {
  children: ReactNode;
  // F020: Require global admin access
  requireGlobalAdmin?: boolean;
}

export function ProtectedRoute({
  children,
  requireGlobalAdmin = false,
}: ProtectedRouteProps) {
  const { isAuthenticated, initializing, user, saveIntendedRoute } =
    useAuthStore();
  const location = useLocation();

  useEffect(() => {
    if (!initializing && !isAuthenticated) {
      // Save current route to redirect back after login
      saveIntendedRoute(location.pathname + location.search);
    }
  }, [isAuthenticated, initializing, location, saveIntendedRoute]);

  if (initializing) {
    return (
      <div className={styles.loadingContainer}>
        <div className={styles.spinner} />
        <p className={styles.loadingText}>Loading...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // F020: Check global admin access if required
  if (requireGlobalAdmin && !user?.isGlobalAdmin) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
