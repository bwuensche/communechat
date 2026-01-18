// Account settings tab - password change functionality

import { useState, FormEvent } from 'react';
import { useAuthStore } from '../../stores/auth';
import { PasswordInput } from '../PasswordInput/PasswordInput';
import styles from './AccountTab.module.css';

export function AccountTab() {
  const {
    changePassword,
    passwordChangeLoading,
    passwordChangeError,
    clearPasswordChangeError,
  } = useAuthStore();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const validatePassword = (password: string): boolean => {
    return password.length >= 8;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSuccessMessage(null);
    setValidationError(null);
    clearPasswordChangeError();

    // Validation
    if (!currentPassword) {
      setValidationError('Please enter your current password');
      return;
    }

    if (!validatePassword(newPassword)) {
      setValidationError('New password must be at least 8 characters');
      return;
    }

    if (newPassword !== confirmPassword) {
      setValidationError('New passwords do not match');
      return;
    }

    if (currentPassword === newPassword) {
      setValidationError('New password must be different from current password');
      return;
    }

    try {
      await changePassword(currentPassword, newPassword);
      setSuccessMessage('Password changed successfully');
      // Clear form
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      // Error is already set in store
    }
  };

  const displayError = validationError || passwordChangeError;

  return (
    <div className={styles.container}>
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Change Password</h3>
        <p className={styles.sectionDescription}>
          Update your password to keep your account secure
        </p>

        <form onSubmit={handleSubmit} className={styles.form}>
          <div className={styles.fieldGroup}>
            <label htmlFor="current-password" className={styles.label}>
              Current Password
            </label>
            <PasswordInput
              id="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              disabled={passwordChangeLoading}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="new-password" className={styles.label}>
              New Password
            </label>
            <PasswordInput
              id="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              disabled={passwordChangeLoading}
              hint="Must be at least 8 characters"
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="confirm-password" className={styles.label}>
              Confirm New Password
            </label>
            <PasswordInput
              id="confirm-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              disabled={passwordChangeLoading}
            />
          </div>

          {displayError && (
            <div className={styles.errorMessage} role="alert">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <span>{displayError}</span>
            </div>
          )}

          {successMessage && (
            <div className={styles.successMessage} role="status">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
              <span>{successMessage}</span>
            </div>
          )}

          <button
            type="submit"
            className={styles.submitButton}
            disabled={passwordChangeLoading}
          >
            {passwordChangeLoading ? 'Changing Password...' : 'Change Password'}
          </button>
        </form>
      </div>

      <div className={styles.notice}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
        <span>
          After changing your password, you may need to sign in again on other
          devices.
        </span>
      </div>
    </div>
  );
}
