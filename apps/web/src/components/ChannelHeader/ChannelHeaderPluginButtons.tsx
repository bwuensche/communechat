// Channel Header Plugin Buttons (F021f)
// Renders plugin-registered channel-header panels as buttons with dropdown

import { useState, useEffect, useCallback } from "react";
import { usePluginsStore } from "../../stores/plugins";
import { getIcon } from "../PluginPanelIcons";
import { ChannelHeaderPluginDropdown } from "./ChannelHeaderPluginDropdown";
import styles from "./ChannelHeaderPluginButtons.module.css";

const MAX_VISIBLE_BUTTONS = 5;
const MAX_VISIBLE_BEFORE_OVERFLOW = 4;

interface ChannelHeaderPluginButtonsProps {
  serverId: string;
}

export function ChannelHeaderPluginButtons({
  serverId,
}: ChannelHeaderPluginButtonsProps) {
  const {
    getChannelHeaderPanels,
    activeChannelHeaderPanelId,
    toggleChannelHeaderPanel,
    closeChannelHeaderPanel,
  } = usePluginsStore();

  const [overflowOpen, setOverflowOpen] = useState(false);

  const panels = getChannelHeaderPanels(serverId);

  // Close overflow menu when clicking outside
  const closeOverflow = useCallback(() => setOverflowOpen(false), []);

  // Close overflow when active panel changes
  useEffect(() => {
    setOverflowOpen(false);
  }, [activeChannelHeaderPanelId]);

  if (panels.length === 0) return null;

  const needsOverflow = panels.length > MAX_VISIBLE_BUTTONS;
  const visiblePanels = needsOverflow
    ? panels.slice(0, MAX_VISIBLE_BEFORE_OVERFLOW)
    : panels;
  const overflowPanels = needsOverflow
    ? panels.slice(MAX_VISIBLE_BEFORE_OVERFLOW)
    : [];

  const activePanel = panels.find((p) => p.id === activeChannelHeaderPanelId);

  return (
    <>
      {/* Separator between system buttons and plugin buttons */}
      <div className={styles.pluginSeparator} />

      {/* Visible plugin buttons */}
      {visiblePanels.map((panel) => (
        <div key={panel.id} className={styles.dropdownWrapper}>
          <button
            type="button"
            className={`${styles.pluginButton} ${activeChannelHeaderPanelId === panel.id ? styles.active : ""}`}
            onClick={() => toggleChannelHeaderPanel(panel.id)}
            aria-label={panel.title}
            aria-pressed={activeChannelHeaderPanelId === panel.id}
            title={panel.title}
          >
            <span className={styles.pluginButtonIcon}>
              {getIcon(panel.icon)}
            </span>
          </button>

          {activeChannelHeaderPanelId === panel.id && (
            <ChannelHeaderPluginDropdown
              panel={panel}
              serverId={serverId}
              onClose={closeChannelHeaderPanel}
            />
          )}
        </div>
      ))}

      {/* Overflow button */}
      {needsOverflow && (
        <div className={styles.dropdownWrapper}>
          <button
            type="button"
            className={`${styles.overflowButton} ${overflowOpen ? styles.active : ""}`}
            onClick={() => setOverflowOpen((prev) => !prev)}
            aria-label="More plugin panels"
            title="More plugins"
          >
            ···
          </button>

          {overflowOpen && (
            <>
              <div className={styles.backdrop} onClick={closeOverflow} />
              <div className={styles.overflowMenu}>
                {overflowPanels.map((panel) => (
                  <button
                    key={panel.id}
                    type="button"
                    className={styles.overflowMenuItem}
                    onClick={() => {
                      setOverflowOpen(false);
                      toggleChannelHeaderPanel(panel.id);
                    }}
                  >
                    <span className={styles.overflowMenuIcon}>
                      {getIcon(panel.icon)}
                    </span>
                    {panel.title}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Show dropdown for overflow panel if active */}
          {activePanel &&
            overflowPanels.some((p) => p.id === activePanel.id) && (
              <ChannelHeaderPluginDropdown
                panel={activePanel}
                serverId={serverId}
                onClose={closeChannelHeaderPanel}
              />
            )}
        </div>
      )}
    </>
  );
}
