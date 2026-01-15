// Plugins tab for server settings (F020g)

import { useState, useEffect } from 'react';
import {
  usePluginsStore,
  type InstalledPluginWithDetails,
} from '../../stores/plugins';
import { PluginConfigModal } from '../PluginConfigModal';
import styles from './PluginsTab.module.css';

interface PluginsTabProps {
  serverId: string;
}

export function PluginsTab({ serverId }: PluginsTabProps) {
  const {
    fetchInstalledPlugins,
    togglePluginEnabled,
    uninstallPlugin,
    clearInstalledPluginsError,
    getInstalledPlugins,
    isInstalledPluginsLoading,
    getInstalledPluginsError,
    updatingPluginId,
  } = usePluginsStore();

  const installedPlugins = getInstalledPlugins(serverId);
  const loading = isInstalledPluginsLoading(serverId);
  const error = getInstalledPluginsError(serverId);

  const [uninstallConfirmId, setUninstallConfirmId] = useState<string | null>(null);
  const [configPluginId, setConfigPluginId] = useState<string | null>(null);

  useEffect(() => {
    fetchInstalledPlugins(serverId);
  }, [serverId, fetchInstalledPlugins]);

  const handleToggleEnabled = async (plugin: InstalledPluginWithDetails) => {
    await togglePluginEnabled(serverId, plugin.pluginId, !plugin.enabled);
  };

  const handleUninstall = async (pluginId: string) => {
    try {
      await uninstallPlugin(serverId, pluginId);
      setUninstallConfirmId(null);
    } catch {
      // Error handled by store
    }
  };

  const handleClearError = () => {
    clearInstalledPluginsError(serverId);
  };

  const configPlugin = configPluginId
    ? installedPlugins.find((p) => p.pluginId === configPluginId)
    : null;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h3 className={styles.title}>Plugins</h3>
        <button
          type="button"
          className={styles.browseButton}
          disabled
          title="Coming soon"
        >
          Browse Marketplace
        </button>
      </div>

      {error && (
        <p className={styles.error} onClick={handleClearError}>
          {error}
        </p>
      )}

      {loading && installedPlugins.length === 0 ? (
        <p className={styles.loading}>Loading plugins...</p>
      ) : installedPlugins.length === 0 ? (
        <p className={styles.empty}>No plugins installed</p>
      ) : (
        <div className={styles.pluginList}>
          {installedPlugins.map((plugin) => (
            <div key={plugin.id}>
              {uninstallConfirmId === plugin.pluginId ? (
                <div className={styles.confirmSection}>
                  <p className={styles.confirmText}>
                    Are you sure you want to uninstall{' '}
                    <strong>{plugin.plugin.name}</strong>? This will remove all
                    plugin data and settings.
                  </p>
                  <div className={styles.confirmActions}>
                    <button
                      type="button"
                      className={styles.cancelButton}
                      onClick={() => setUninstallConfirmId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.uninstallButton}
                      onClick={() => handleUninstall(plugin.pluginId)}
                      disabled={updatingPluginId === plugin.pluginId}
                    >
                      {updatingPluginId === plugin.pluginId
                        ? 'Uninstalling...'
                        : 'Uninstall'}
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`${styles.pluginItem} ${!plugin.enabled ? styles.disabled : ''}`}
                >
                  {plugin.plugin.iconUrl ? (
                    <img
                      src={plugin.plugin.iconUrl}
                      alt={plugin.plugin.name}
                      className={styles.pluginIcon}
                    />
                  ) : (
                    <div className={styles.pluginIconFallback}>
                      {plugin.plugin.name.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className={styles.pluginInfo}>
                    <span className={styles.pluginName}>
                      {plugin.plugin.name}
                      <span className={styles.pluginVersion}>
                        v{plugin.plugin.version}
                      </span>
                    </span>
                    <span className={styles.pluginDescription}>
                      {plugin.plugin.description}
                    </span>
                  </div>

                  <div className={styles.pluginActions}>
                    <button
                      type="button"
                      className={`${styles.toggle} ${plugin.enabled ? styles.enabled : ''}`}
                      onClick={() => handleToggleEnabled(plugin)}
                      disabled={updatingPluginId === plugin.pluginId}
                      title={plugin.enabled ? 'Disable plugin' : 'Enable plugin'}
                    >
                      <span className={styles.toggleKnob} />
                    </button>

                    <button
                      type="button"
                      className={styles.actionButton}
                      onClick={() => setConfigPluginId(plugin.pluginId)}
                      title="Configure plugin"
                    >
                      &#9881;
                    </button>

                    <button
                      type="button"
                      className={`${styles.actionButton} ${styles.danger}`}
                      onClick={() => setUninstallConfirmId(plugin.pluginId)}
                      title="Uninstall plugin"
                    >
                      &#128465;
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {configPlugin && (
        <PluginConfigModal
          isOpen={!!configPluginId}
          serverId={serverId}
          plugin={configPlugin}
          onClose={() => setConfigPluginId(null)}
        />
      )}
    </div>
  );
}
