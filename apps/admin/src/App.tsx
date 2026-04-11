import { lazy, Suspense, useEffect } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { useAuthStore } from "./stores/auth";

// Lazy-load all pages for code-splitting
const LoginPage = lazy(() =>
  import("./pages/Login").then((m) => ({ default: m.Login })),
);
const AdminDashboard = lazy(() =>
  import("./pages/Dashboard").then((m) => ({ default: m.AdminDashboard })),
);
const AdminUsers = lazy(() =>
  import("./pages/Users").then((m) => ({ default: m.AdminUsers })),
);
const AdminServers = lazy(() =>
  import("./pages/Servers").then((m) => ({ default: m.AdminServers })),
);
const AdminActivity = lazy(() =>
  import("./pages/Activity").then((m) => ({ default: m.AdminActivity })),
);
const AdminAdmins = lazy(() =>
  import("./pages/Admins").then((m) => ({ default: m.AdminAdmins })),
);
const AdminReports = lazy(() =>
  import("./pages/Reports").then((m) => ({ default: m.AdminReports })),
);
const AdminSettings = lazy(() =>
  import("./pages/Settings").then((m) => ({ default: m.AdminSettings })),
);

function LoadingScreen() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100vh",
        background: "var(--color-bg-base)",
        color: "var(--color-text-secondary)",
        fontFamily: "var(--font-body)",
        fontSize: "var(--text-sm)",
      }}
    >
      Loading...
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const initializing = useAuthStore((state) => state.initializing);

  if (initializing) {
    return <LoadingScreen />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export function App() {
  const init = useAuthStore((state) => state.init);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <Suspense fallback={<LoadingScreen />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute>
              <AdminUsers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/servers"
          element={
            <ProtectedRoute>
              <AdminServers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/activity"
          element={
            <ProtectedRoute>
              <AdminActivity />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admins"
          element={
            <ProtectedRoute>
              <AdminAdmins />
            </ProtectedRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <ProtectedRoute>
              <AdminReports />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <AdminSettings />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
