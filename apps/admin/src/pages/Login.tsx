// Admin Login Page

import { useState, useCallback, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthStore } from "../stores/auth";
import styles from "./Login.module.css";

export function Login() {
  const navigate = useNavigate();
  const { login, isAuthenticated, loading, error } = useAuthStore();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate("/", { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (submitting) return;

      setSubmitting(true);
      try {
        await login(email, password);
        navigate("/", { replace: true });
      } catch {
        // Error is stored in auth store
      } finally {
        setSubmitting(false);
      }
    },
    [email, password, login, navigate, submitting],
  );

  return (
    <div className={styles.root}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <div className={styles.brandLogo} aria-hidden="true">
            <svg
              width="32"
              height="32"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect
                width="32"
                height="32"
                rx="8"
                fill="var(--color-interactive-default)"
              />
              <path
                d="M8 10h16M8 16h10M8 22h13"
                stroke="white"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div>
            <h1 className={styles.brandName}>Commune Admin</h1>
            <p className={styles.brandTagline}>Platform management console</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate aria-label="Admin login form">
          <div className={styles.fieldGroup}>
            <label htmlFor="email" className={styles.label}>
              Email address
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              aria-required="true"
              className={styles.input}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              disabled={submitting || loading}
              aria-describedby={error ? "login-error" : undefined}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="password" className={styles.label}>
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              aria-required="true"
              className={styles.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              disabled={submitting || loading}
            />
          </div>

          {error && (
            <div
              id="login-error"
              className={styles.errorBanner}
              role="alert"
              aria-live="polite"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              {error}
            </div>
          )}

          <button
            type="submit"
            className={styles.submitButton}
            disabled={submitting || loading || !email || !password}
            aria-busy={submitting || loading}
          >
            {submitting || loading ? (
              <span className={styles.loadingContent}>
                <span className={styles.spinner} aria-hidden="true" />
                Signing in...
              </span>
            ) : (
              "Sign in"
            )}
          </button>
        </form>

        <p className={styles.securityNote}>
          This console is restricted to authorized administrators only. All
          actions are logged.
        </p>
      </div>
    </div>
  );
}
