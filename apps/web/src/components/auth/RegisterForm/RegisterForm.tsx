import { useState, useActionState } from "react";
import { registerSchema, z } from "@commune/utils";
import { useAuthStore } from "../../../stores/auth";
import { PasswordInput } from "../PasswordInput/PasswordInput";
import styles from "./RegisterForm.module.css";

export function RegisterForm() {
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [registered, setRegistered] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");

  const { register, clearError } = useAuthStore();

  // Real-time validation on blur
  const validateField = (
    field: "email" | "username" | "password",
    value: string,
  ) => {
    try {
      // Email and username: use server schema validation
      if (field === "email" || field === "username") {
        registerSchema.pick({ [field]: true } as any).parse({ [field]: value });
      } else {
        // Password: client-side validation (minimum 8 characters)
        // Server schema expects hash format, so we validate plaintext here
        if (value.length < 8) {
          throw new Error("Password must be at least 8 characters");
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
          [field]: err.errors[0]?.message || "Invalid value",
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
      const username = formData.get("username") as string;
      const password = formData.get("password") as string;

      // Validate all fields
      const errors: Record<string, string> = {};

      try {
        registerSchema.pick({ email: true } as any).parse({ email });
      } catch (err: unknown) {
        if (err instanceof z.ZodError) {
          errors.email = err.errors[0]?.message || "Invalid email";
        }
      }

      try {
        registerSchema.pick({ username: true } as any).parse({ username });
      } catch (err: unknown) {
        if (err instanceof z.ZodError) {
          errors.username = err.errors[0]?.message || "Invalid username";
        }
      }

      if (!password || password.length < 8) {
        errors.password = "Password must be at least 8 characters";
      }

      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        return { error: null };
      }

      try {
        await register(email, username, password);
        setRegisteredEmail(email);
        setRegistered(true);
        return { error: null };
      } catch (err: unknown) {
        return { error: (err as Error).message || "Registration failed" };
      }
    },
    { error: null },
  );

  // Success state - show "check your email" message
  if (registered) {
    return (
      <div className={styles.success}>
        <div className={styles.successIcon}>✓</div>
        <h2 className={styles.successTitle}>Check your email</h2>
        <p className={styles.successMessage}>
          We've sent a verification link to <strong>{registeredEmail}</strong>.
          Click the link to activate your account.
        </p>
        <a href="/login" className={styles.backToLogin}>
          Back to login
        </a>
      </div>
    );
  }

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
        <label htmlFor="username" className={styles.label}>
          Username
        </label>
        <input
          id="username"
          name="username"
          type="text"
          onChange={(e) => {
            if (fieldErrors.username) validateField("username", e.target.value);
          }}
          onBlur={(e) => validateField("username", e.target.value)}
          className={styles.input}
          placeholder="cooluser123"
          autoComplete="username"
          disabled={isPending}
        />
        {fieldErrors.username && (
          <p className={styles.fieldError}>{fieldErrors.username}</p>
        )}
        <p className={styles.hint}>
          3-32 characters, letters, numbers, and underscores only
        </p>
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
          autoComplete="new-password"
          disabled={isPending}
          error={fieldErrors.password}
          hint="At least 8 characters"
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
        {isPending ? "Creating account..." : "Sign up"}
      </button>

      <p className={styles.footer}>
        Already have an account?{" "}
        <a href="/login" className={styles.link}>
          Log in
        </a>
      </p>
    </form>
  );
}
