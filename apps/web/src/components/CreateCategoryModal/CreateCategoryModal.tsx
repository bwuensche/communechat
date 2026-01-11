// Create category modal component

import { useState } from 'react';
import { useChannelStore } from '../../stores/channels';
import styles from './CreateCategoryModal.module.css';

interface CreateCategoryModalProps {
  isOpen: boolean;
  serverId: string;
  onClose: () => void;
}

export function CreateCategoryModal({
  isOpen,
  serverId,
  onClose,
}: CreateCategoryModalProps) {
  const [name, setName] = useState('');
  const { createCategory, loading, error, clearError } = useChannelStore();

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCategory(serverId, name);
      handleClose();
    } catch (err) {
      // Error handled by store
    }
  };

  const handleClose = () => {
    setName('');
    clearError();
    onClose();
  };

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h2 className={styles.title}>Create Category</h2>
        <p className={styles.subtitle}>
          Categories help organize your channels into groups.
        </p>

        <form onSubmit={handleSubmit}>
          <label className={styles.label}>
            <span className={styles.labelText}>Category Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. General, Projects, Voice"
              maxLength={64}
              required
              className={styles.input}
              autoFocus
            />
          </label>

          {error && <p className={styles.error}>{error}</p>}

          <div className={styles.actions}>
            <button
              type="button"
              onClick={handleClose}
              className={styles.cancelButton}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !name.trim()}
              className={styles.submitButton}
            >
              {loading ? 'Creating...' : 'Create Category'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
