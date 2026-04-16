import { ReactNode, useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useShallow } from "zustand/react/shallow";
import { useAuthStore } from "../../../stores/auth";
import styles from "./ProtectedRoute.module.css";

interface ProtectedRouteProps {
  children: ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isAuthenticated, initializing, saveIntendedRoute } = useAuthStore(
    useShallow((s) => ({
      isAuthenticated: s.isAuthenticated,
      initializing: s.initializing,
      saveIntendedRoute: s.saveIntendedRoute,
    })),
  );
  const location = useLocation();

  useEffect(() => {
    if (!initializing && !isAuthenticated) {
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

  return <>{children}</>;
}
