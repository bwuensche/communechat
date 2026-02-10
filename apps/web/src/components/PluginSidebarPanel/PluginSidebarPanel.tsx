// PluginSidebarPanel component (F021f)
// Slide-out panel for plugin sidebar content

import { useEffect, useCallback, useRef } from "react";
import { usePluginsStore, type PluginPanel } from "../../stores/plugins";
import { sanitizeHTML } from "../../lib/sanitize";
import { usePluginActionHandler } from "../../hooks/usePluginActionHandler";
import {
  getIcon,
  RefreshIcon,
  CloseIcon,
  LoadingSpinner,
} from "../PluginPanelIcons";
import styles from "./PluginSidebarPanel.module.css";

interface PluginSidebarPanelProps {
  panel: PluginPanel;
  serverId: string;
  onClose: () => void;
}

export function PluginSidebarPanel({
  panel,
  serverId,
  onClose,
}: PluginSidebarPanelProps) {
  const { renderPanel, getPanelContent, panelContentLoading } =
    usePluginsStore();
  const contentRef = useRef<HTMLDivElement>(null);

  usePluginActionHandler(serverId, panel.id, contentRef);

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
  const sanitizedContent = content ? sanitizeHTML(content) : "";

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
            <LoadingSpinner className={styles.spinner} />
            <span>Loading...</span>
          </div>
        ) : content ? (
          <div
            ref={contentRef}
            className={styles.htmlContent}
            dangerouslySetInnerHTML={{ __html: sanitizedContent }}
          />
        ) : (
          <div className={styles.empty}>No content available</div>
        )}
      </div>
    </aside>
  );
}
