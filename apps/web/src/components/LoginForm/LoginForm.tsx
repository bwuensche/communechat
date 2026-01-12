import { useState, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { loginSchema, z } from '@commune/utils';
import { useAuthStore } from '../../stores/auth';
import styles from './LoginForm.module.css';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const { login, loading, error, clearError, intendedRoute, clearIntendedRoute } =
    useAuthStore();
  const navigate = useNavigate();

  // Real-time validation on blur
  const validateField = (field: 'email' | 'password', value: string) => {
    try {
      loginSchema.pick({ [field]: true } as any).parse({ [field]: value });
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
          [field]: err.errors[0]?.message || 'Invalid value',
        }));
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearError();

    // Validate all fields
    try {
      loginSchema.parse({ email, password });
    } catch (err: unknown) {
      if (err instanceof z.ZodError) {
        const errors: Record<string, string> = {};
        err.errors.forEach((error) => {
          if (error.path[0]) {
            errors[error.path[0].toString()] = error.message;
          }
        });
        setFieldErrors(errors);
        return;
      }
    }

    try {
      await login(email, password);

      // Redirect to intended route or home
      const redirectTo = intendedRoute || '/';
      clearIntendedRoute();
      navigate(redirectTo);
    } catch (err: unknown) {
      // Error already set in store
    }
  };

  return (
    <form onSubmit={handleSubmit} className={styles.form}>
      <div className={styles.field}>
        <label htmlFor="email" className={styles.label}>
          Email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={(e) => validateField('email', e.target.value)}
          className={styles.input}
          placeholder="you@example.com"
          autoComplete="email"
          disabled={loading}
        />
        {fieldErrors.email && <p className={styles.fieldError}>{fieldErrors.email}</p>}
      </div>

      <div className={styles.field}>
        <label htmlFor="password" className={styles.label}>
          Password
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onBlur={(e) => validateField('password', e.target.value)}
          className={styles.input}
          placeholder="••••••••"
          autoComplete="current-password"
          disabled={loading}
        />
        {fieldErrors.password && (
          <p className={styles.fieldError}>{fieldErrors.password}</p>
        )}
      </div>

      {error && (
        <div className={styles.error}>
          <p>{error}</p>
        </div>
      )}

      <button
        type="submit"
        disabled={loading || Object.keys(fieldErrors).length > 0}
        className={styles.submitButton}
      >
        {loading ? 'Logging in...' : 'Log in'}
      </button>

      <p className={styles.footer}>
        Don't have an account?{' '}
        <a href="/register" className={styles.link}>
          Sign up
        </a>
      </p>
    </form>
  );
}
