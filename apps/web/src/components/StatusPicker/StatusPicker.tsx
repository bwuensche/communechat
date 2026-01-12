// StatusPicker component (F008)
// Dropdown for setting user presence status

import { useState, useRef, useEffect } from 'react';
import type { PresenceStatus } from '@commune/types';
import { usePresenceStore } from '../../stores/presence';
import { PresenceIndicator } from '../PresenceIndicator/PresenceIndicator';
import styles from './StatusPicker.module.css';

interface StatusPickerProps {
  onClose?: () => void;
}

const statusOptions: { status: PresenceStatus; label: string; description: string }[] = [
  { status: 'online', label: 'Online', description: 'Show as available' },
  { status: 'idle', label: 'Idle', description: 'Show as away' },
  { status: 'dnd', label: 'Do Not Disturb', description: 'Suppress notifications' },
  { status: 'offline', label: 'Invisible', description: 'Appear offline to others' },
];

export function StatusPicker({ onClose }: StatusPickerProps) {
  const { myStatus, myCustomStatus, setStatus, setCustomStatus, loading } = usePresenceStore();
  const [customStatusInput, setCustomStatusInput] = useState(myCustomStatus || '');
  const [isEditingCustom, setIsEditingCustom] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when editing
  useEffect(() => {
    if (isEditingCustom && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isEditingCustom]);

  const handleStatusChange = async (status: PresenceStatus) => {
    await setStatus(status);
    onClose?.();
  };

  const handleCustomStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customStatusInput.trim();
    await setCustomStatus(trimmed || null);
    setIsEditingCustom(false);
  };

  const handleClearCustomStatus = async () => {
    setCustomStatusInput('');
    await setCustomStatus(null);
    setIsEditingCustom(false);
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.title}>Set Status</span>
      </div>

      {/* Custom status section */}
      <div className={styles.customSection}>
        {isEditingCustom ? (
          <form onSubmit={handleCustomStatusSubmit} className={styles.customForm}>
            <input
              ref={inputRef}
              type="text"
              value={customStatusInput}
              onChange={(e) => setCustomStatusInput(e.target.value)}
              placeholder="What's happening?"
              maxLength={128}
              className={styles.customInput}
              disabled={loading}
            />
            <div className={styles.customActions}>
              <button
                type="button"
                onClick={() => setIsEditingCustom(false)}
                className={styles.cancelButton}
                disabled={loading}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={styles.saveButton}
                disabled={loading}
              >
                Save
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setIsEditingCustom(true)}
            className={styles.customButton}
          >
            {myCustomStatus ? (
              <span className={styles.customText}>{myCustomStatus}</span>
            ) : (
              <span className={styles.customPlaceholder}>Set a custom status</span>
            )}
          </button>
        )}
        {myCustomStatus && !isEditingCustom && (
          <button
            type="button"
            onClick={handleClearCustomStatus}
            className={styles.clearButton}
            aria-label="Clear custom status"
          >
            &times;
          </button>
        )}
      </div>

      <div className={styles.divider} />

      {/* Status options */}
      <div className={styles.options}>
        {statusOptions.map((option) => (
          <button
            key={option.status}
            type="button"
            onClick={() => handleStatusChange(option.status)}
            className={`${styles.option} ${myStatus === option.status ? styles.active : ''}`}
            disabled={loading}
          >
            <PresenceIndicator status={option.status} size="md" showBorder={false} />
            <div className={styles.optionText}>
              <span className={styles.optionLabel}>{option.label}</span>
              <span className={styles.optionDescription}>{option.description}</span>
            </div>
            {myStatus === option.status && (
              <span className={styles.checkmark}>&#10003;</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
