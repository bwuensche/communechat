import { useEffect, useState } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { AuthLayout } from "../components/auth";
import { useAuthStore } from "../stores/auth";

type VerifyState = "verifying" | "success" | "error";

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [state, setState] = useState<VerifyState>("verifying");
  const [error, setError] = useState<string | null>(null);

  const token = searchParams.get("token");

  useEffect(() => {
    if (!token) {
      setState("error");
      setError("No verification token provided");
      return;
    }

    async function verify() {
      try {
        const response = await fetch("/api/v1/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });

        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.message || "Verification failed");
        }

        const data = await response.json();

        // Store tokens and user from the response
        if (data.tokens && data.user) {
          localStorage.setItem("accessToken", data.tokens.accessToken);
          localStorage.setItem("refreshToken", data.tokens.refreshToken);
          const expiresAt = Date.now() + data.tokens.expiresIn * 1000;
          localStorage.setItem("tokenExpiresAt", expiresAt.toString());
          localStorage.setItem("user", JSON.stringify(data.user));

          // Re-init auth state to pick up the new tokens
          useAuthStore.getState().init();
        }

        setState("success");

        // Redirect to home after 2 seconds
        setTimeout(() => {
          navigate("/");
        }, 2000);
      } catch (err) {
        setState("error");
        setError(err instanceof Error ? err.message : "Verification failed");
      }
    }

    verify();
  }, [token, navigate]);

  return (
    <AuthLayout
      title="Email Verification"
      subtitle={
        state === "verifying"
          ? "Verifying your email..."
          : state === "success"
            ? "Your email has been verified!"
            : "Verification failed"
      }
    >
      <div style={{ textAlign: "center", padding: "var(--space-4)" }}>
        {state === "verifying" && (
          <p style={{ color: "var(--color-text-secondary)" }}>
            Please wait while we verify your email address...
          </p>
        )}

        {state === "success" && (
          <>
            <p
              style={{
                color: "var(--color-success-500)",
                marginBottom: "var(--space-4)",
              }}
            >
              Your email has been verified successfully!
            </p>
            <p style={{ color: "var(--color-text-secondary)" }}>
              Redirecting to the app...
            </p>
          </>
        )}

        {state === "error" && (
          <>
            <p
              style={{
                color: "var(--color-error-500)",
                marginBottom: "var(--space-4)",
              }}
            >
              {error}
            </p>
            <Link
              to="/login"
              style={{
                color: "var(--color-primary-500)",
                textDecoration: "underline",
              }}
            >
              Go to login
            </Link>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
