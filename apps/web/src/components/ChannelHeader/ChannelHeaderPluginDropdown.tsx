// Channel Header Plugin Dropdown (F021f)
// Dropdown panel for channel-header plugin buttons

import { useEffect, useCallback, useRef } from "react";
import { usePluginsStore, type PluginPanel } from "../../stores/plugins";
import { PluginPanelContent } from "../PluginPanelContent/PluginPanelContent";
import {
  getIcon,
  RefreshIcon,
  CloseIcon,
  LoadingSpinner,
} from "../PluginPanelIcons";
import styles from "./ChannelHeaderPluginButtons.module.css";

interface ChannelHeaderPluginDropdownProps {
  panel: PluginPanel;
  serverId: string;
  onClose: () => void;
}

export function ChannelHeaderPluginDropdown({
  panel,
  serverId,
  onClose,
}: ChannelHeaderPluginDropdownProps) {
  const { renderPanel, getPanelContent, panelContentLoading } =
    usePluginsStore();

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

  // Escape key closes
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Click-outside closes without blocking app interaction
  const dropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (
        dropdownRef.current?.contains(target) ||
        target.closest(`.${styles.pluginButton}`) ||
        target.closest(`.${styles.overflowButton}`)
      ) {
        return;
      }
      onClose();
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [onClose]);

  return (
    <div className={styles.dropdown} ref={dropdownRef}>
      <header className={styles.dropdownHeader}>
        <div className={styles.dropdownHeaderContent}>
          <span className={styles.dropdownIcon}>{getIcon(panel.icon)}</span>
          <h4 className={styles.dropdownTitle}>{panel.title}</h4>
        </div>
        <div className={styles.dropdownActions}>
          <button
            type="button"
            className={styles.dropdownIconButton}
            onClick={handleRefresh}
            disabled={isLoading}
            aria-label="Refresh panel"
            title="Refresh"
          >
            <RefreshIcon />
          </button>
          <button
            type="button"
            className={styles.dropdownIconButton}
            onClick={onClose}
            aria-label="Close panel"
            title="Close"
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className={styles.dropdownContent}>
        {isLoading ? (
          <div className={styles.dropdownLoading}>
            <LoadingSpinner className={styles.spinner} />
            <span>Loading...</span>
          </div>
        ) : content ? (
          <PluginPanelContent
            content={content}
            serverId={serverId}
            panelId={panel.id}
            htmlContentClassName={styles.htmlContent}
          />
        ) : (
          <div className={styles.dropdownEmpty}>No content available</div>
        )}
      </div>
    </div>
  );
}
