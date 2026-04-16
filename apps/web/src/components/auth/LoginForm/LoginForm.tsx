import { useState, useEffect, useActionState } from "react";
import { useNavigate } from "react-router-dom";
import { loginSchema, z } from "@commune/utils";
import { useShallow } from "zustand/react/shallow";
import { useAuthStore } from "../../../stores/auth";
import { PasswordInput } from "../PasswordInput/PasswordInput";
import styles from "./LoginForm.module.css";

export function LoginForm() {
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const {
    login,
    clearError,
    intendedRoute,
    clearIntendedRoute,
    registrationEnabled,
    checkRegistrationStatus,
  } = useAuthStore(
    useShallow((s) => ({
      login: s.login,
      clearError: s.clearError,
      intendedRoute: s.intendedRoute,
      clearIntendedRoute: s.clearIntendedRoute,
      registrationEnabled: s.registrationEnabled,
      checkRegistrationStatus: s.checkRegistrationStatus,
    })),
  );
  const navigate = useNavigate();

  useEffect(() => {
    checkRegistrationStatus();
  }, [checkRegistrationStatus]);

  // Real-time validation on blur
  const validateField = (field: "email" | "password", value: string) => {
    try {
      // Email: use server schema validation
      if (field === "email") {
        loginSchema.pick({ email: true } as any).parse({ email: value });
      } else {
        // Password: client-side validation (just check non-empty)
        // Server schema expects hash format, so we validate plaintext here
        if (value.length < 1) {
          throw new Error("Password is required");
        }
      }

      // Clear error for this field
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    } catch (err: unknown) {
      if (err instanceof z.ZodError) {
        setFieldErrors((prev) => ({
          ...prev,
          [field]: err.issues[0]?.message || "Invalid value",
        }));
      } else if (err instanceof Error) {
        setFieldErrors((prev) => ({
          ...prev,
          [field]: err.message,
        }));
      }
    }
  };

  const [formState, submitAction, isPending] = useActionState(
    async (_prev: { error: string | null }, formData: FormData) => {
      clearError();
      const email = formData.get("email") as string;
      const password = formData.get("password") as string;

      // Validate all fields
      const errors: Record<string, string> = {};

      try {
        loginSchema.pick({ email: true } as any).parse({ email });
      } catch (err: unknown) {
        if (err instanceof z.ZodError) {
          errors.email = err.issues[0]?.message || "Invalid email";
        }
      }

      if (!password || password.length < 1) {
        errors.password = "Password is required";
      }

      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        return { error: null };
      }

      try {
        await login(email, password);
        const redirectTo = intendedRoute || "/";
        clearIntendedRoute();
        navigate(redirectTo);
        return { error: null };
      } catch (err: unknown) {
        return { error: (err as Error).message || "Login failed" };
      }
    },
    { error: null },
  );

  return (
    <form action={submitAction} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="email" className={styles.label}>
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          onChange={(e) => {
            if (fieldErrors.email) validateField("email", e.target.value);
          }}
          onBlur={(e) => validateField("email", e.target.value)}
          className={styles.input}
          placeholder="you@example.com"
          autoComplete="email"
          disabled={isPending}
        />
        {fieldErrors.email && (
          <p className={styles.fieldError}>{fieldErrors.email}</p>
        )}
      </div>

      <div className={styles.field}>
        <label htmlFor="password" className={styles.label}>
          Password
        </label>
        <PasswordInput
          id="password"
          name="password"
          onChange={(e) => {
            if (fieldErrors.password) validateField("password", e.target.value);
          }}
          onBlur={(e) => validateField("password", e.target.value)}
          autoComplete="current-password"
          disabled={isPending}
          error={fieldErrors.password}
        />
      </div>

      {formState.error && (
        <div className={styles.error}>
          <p>{formState.error}</p>
        </div>
      )}

      <button
        type="submit"
        disabled={isPending || Object.keys(fieldErrors).length > 0}
        className={styles.submitButton}
      >
        {isPending ? "Logging in..." : "Log in"}
      </button>

      {registrationEnabled && (
        <p className={styles.footer}>
          Don't have an account?{" "}
          <a href="/register" className={styles.link}>
            Sign up
          </a>
        </p>
      )}
    </form>
  );
}
