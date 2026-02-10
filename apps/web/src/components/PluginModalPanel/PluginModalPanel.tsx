// PluginModalPanel component (F021f)
// Modal dialog for plugin modal content

import { useEffect, useCallback, useRef, useState } from "react";
import { usePluginsStore, type PluginPanel } from "../../stores/plugins";
import { PluginPanelContent } from "../PluginPanelContent/PluginPanelContent";
import { isFullHtmlDocument } from "../../lib/plugin-html-detect";
import {
  getIcon,
  RefreshIcon,
  CloseIcon,
  MaximizeIcon,
  RestoreIcon,
  LoadingSpinner,
} from "../PluginPanelIcons";
import styles from "./PluginModalPanel.module.css";

interface PluginModalPanelProps {
  panel: PluginPanel;
  serverId: string;
  onClose: () => void;
}

export function PluginModalPanel({
  panel,
  serverId,
  onClose,
}: PluginModalPanelProps) {
  const { renderPanel, getPanelContent, panelContentLoading } =
    usePluginsStore();
  const overlayRef = useRef<HTMLDivElement>(null);
  const [isMaximized, setIsMaximized] = useState(false);

  const content = getPanelContent(panel.id);
  const isLoading = panelContentLoading.get(panel.id) || false;
  const isIframeContent = content ? isFullHtmlDocument(content) : false;

  // Fetch content on mount
  useEffect(() => {
    if (!content) {
      renderPanel(serverId, panel.id);
    }
  }, [serverId, panel.id, content, renderPanel]);

  // Handle escape key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Handle click outside to close
  const handleOverlayClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === overlayRef.current) {
        onClose();
      }
    },
    [onClose],
  );

  // Handle refresh
  const handleRefresh = useCallback(() => {
    renderPanel(serverId, panel.id);
  }, [serverId, panel.id, renderPanel]);

  return (
    <div
      className={styles.overlay}
      ref={overlayRef}
      onClick={handleOverlayClick}
    >
      <div
        className={`${styles.modal} ${isMaximized ? styles.maximized : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <header className={styles.header}>
          <div className={styles.headerContent}>
            <span className={styles.icon}>{getIcon(panel.icon)}</span>
            <h2 id="modal-title" className={styles.title}>
              {panel.title}
            </h2>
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
              onClick={() => setIsMaximized((m) => !m)}
              aria-label={isMaximized ? "Restore size" : "Maximize"}
              title={isMaximized ? "Restore" : "Maximize"}
            >
              {isMaximized ? <RestoreIcon /> : <MaximizeIcon />}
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

        <div
          className={`${styles.content} ${isIframeContent ? styles.contentIframe : ""}`}
        >
          {isLoading ? (
            <div className={styles.loading}>
              <LoadingSpinner size={24} className={styles.spinner} />
              <span>Loading...</span>
            </div>
          ) : content ? (
            <PluginPanelContent
              content={content}
              serverId={serverId}
              panelId={panel.id}
              htmlContentClassName={styles.htmlContent}
              fillHeight={isIframeContent}
            />
          ) : (
            <div className={styles.empty}>No content available</div>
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
