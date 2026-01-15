// PluginModalPanel component (F020f)
// Modal dialog for plugin modal content

import { useEffect, useCallback, useRef } from 'react';
import { usePluginsStore, type PluginPanel } from '../../stores/plugins';
import { sanitizeHTML } from '../../lib/sanitize';
import styles from './PluginModalPanel.module.css';

interface PluginModalPanelProps {
  panel: PluginPanel;
  serverId: string;
  onClose: () => void;
}

export function PluginModalPanel({ panel, serverId, onClose }: PluginModalPanelProps) {
  const { renderPanel, getPanelContent, panelContentLoading } = usePluginsStore();
  const overlayRef = useRef<HTMLDivElement>(null);

  const content = getPanelContent(panel.id);
  const isLoading = panelContentLoading.get(panel.id) || false;

  // Fetch content on mount
  useEffect(() => {
    if (!content) {
      renderPanel(serverId, panel.id);
    }
  }, [serverId, panel.id, content, renderPanel]);

  // Handle escape key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Handle click outside to close
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === overlayRef.current) {
        onClose();
      }
    },
    [onClose]
  );

  // Handle refresh
  const handleRefresh = useCallback(() => {
    renderPanel(serverId, panel.id);
  }, [serverId, panel.id, renderPanel]);

  // Sanitize content for display
  const sanitizedContent = content ? sanitizeHTML(content) : '';

  return (
    <div className={styles.overlay} ref={overlayRef} onClick={handleOverlayClick}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header className={styles.header}>
          <div className={styles.headerContent}>
            <span className={styles.icon}>{getIcon(panel.icon)}</span>
            <h2 id="modal-title" className={styles.title}>{panel.title}</h2>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={handleRefresh}
              disabled={isLoading}
              aria-label="Refresh panel"
              title="Refresh"
            >
              <RefreshIcon />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={onClose}
              aria-label="Close modal"
              title="Close"
            >
              <CloseIcon />
            </button>
          </div>
        </header>

        <div className={styles.content}>
          {isLoading ? (
            <div className={styles.loading}>
              <LoadingSpinner />
              <span>Loading...</span>
            </div>
          ) : content ? (
            <div
              className={styles.htmlContent}
              dangerouslySetInnerHTML={{ __html: sanitizedContent }}
            />
          ) : (
            <div className={styles.empty}>
              No content available
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}

// Get icon based on icon name
function getIcon(iconName?: string): string {
  const icons: Record<string, string> = {
    'puzzle-piece': '🧩',
    'check-square': '☑️',
    'list': '📋',
    'settings': '⚙️',
    'info': 'ℹ️',
    'chart': '📊',
    'calendar': '📅',
    'clock': '🕐',
    'star': '⭐',
    'heart': '❤️',
    'bell': '🔔',
    'search': '🔍',
    'user': '👤',
    'folder': '📁',
    'file': '📄',
    'message': '💬',
    'link': '🔗',
    'code': '💻',
  };
  return icons[iconName || 'puzzle-piece'] || '🧩';
}

// Icon components
function RefreshIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function LoadingSpinner() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className={styles.spinner}
    >
      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
    </svg>
  );
}
