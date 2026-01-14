// Thread start modal component - replaces browser prompt dialogs

import { useState, useId, useEffect } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import styles from './ThreadStartModal.module.css';

interface ThreadStartModalProps {
  isOpen: boolean;
  onStart: (content: string) => void;
  onCancel: () => void;
}

export function ThreadStartModal({
  isOpen,
  onStart,
  onCancel,
}: ThreadStartModalProps) {
  const modalId = useId();
  const [content, setContent] = useState('');

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    autoFocus: false, // Textarea has autoFocus
    restoreFocus: true,
  });

  // Reset content when modal opens
  useEffect(() => {
    if (isOpen) {
      setContent('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (content.trim()) {
      onStart(content.trim());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onCancel();
    }
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (content.trim()) {
        onStart(content.trim());
      }
    }
  };

  return (
    <div className={styles.overlay} onClick={onCancel} onKeyDown={handleKeyDown}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${modalId}-title`}
      >
        <h2 id={`${modalId}-title`} className={styles.title}>
          Start a Thread
        </h2>
        <p className={styles.description}>
          Threads help keep conversations organized. Start with your first reply.
        </p>
        <form onSubmit={handleSubmit}>
          <textarea
            className={styles.textarea}
            placeholder="Write your reply..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            autoFocus
            maxLength={2000}
            rows={3}
          />
          <div className={styles.hint}>
            Press Enter to start thread, Shift+Enter for new line
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.cancelButton}
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.startButton}
              disabled={!content.trim()}
            >
              Start Thread
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
