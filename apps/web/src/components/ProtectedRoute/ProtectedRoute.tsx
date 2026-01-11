import { ReactNode, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/auth';
import styles from './ProtectedRoute.module.css';

interface ProtectedRouteProps {
  children: ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { isAuthenticated, loading, saveIntendedRoute } = useAuthStore();
  const location = useLocation();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      // Save current route to redirect back after login
      saveIntendedRoute(location.pathname + location.search);
    }
  }, [isAuthenticated, loading, location, saveIntendedRoute]);

  if (loading) {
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
