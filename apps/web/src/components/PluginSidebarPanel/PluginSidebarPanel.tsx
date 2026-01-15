// PluginSidebarPanel component (F021f)
// Slide-out panel for plugin sidebar content

import { useEffect, useCallback } from 'react';
import { usePluginsStore, type PluginPanel } from '../../stores/plugins';
import { sanitizeHTML } from '../../lib/sanitize';
import styles from './PluginSidebarPanel.module.css';

interface PluginSidebarPanelProps {
  panel: PluginPanel;
  serverId: string;
  onClose: () => void;
}

export function PluginSidebarPanel({ panel, serverId, onClose }: PluginSidebarPanelProps) {
  const { renderPanel, getPanelContent, panelContentLoading } = usePluginsStore();

  const content = getPanelContent(panel.id);
  const isLoading = panelContentLoading.get(panel.id) || false;

  // Fetch content on mount
  useEffect(() => {
    if (!content) {
      renderPanel(serverId, panel.id);
    }
  }, [serverId, panel.id, content, renderPanel]);

  // Handle refresh
  const handleRefresh = useCallback(() => {
    renderPanel(serverId, panel.id);
  }, [serverId, panel.id, renderPanel]);

  // Sanitize content for display
  const sanitizedContent = content ? sanitizeHTML(content) : '';

  return (
    <aside className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <span className={styles.icon}>{getIcon(panel.icon)}</span>
          <h3 className={styles.title}>{panel.title}</h3>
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
            aria-label="Close panel"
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
    </aside>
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
      width="20"
      height="20"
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
