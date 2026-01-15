// Plugin configuration modal (F021g)

import { useState, useEffect, useCallback } from 'react';
import {
  usePluginsStore,
  type InstalledPluginWithDetails,
} from '../../stores/plugins';
import styles from './PluginConfigModal.module.css';

interface PluginConfigModalProps {
  isOpen: boolean;
  serverId: string;
  plugin: InstalledPluginWithDetails;
  onClose: () => void;
}

export function PluginConfigModal({
  isOpen,
  serverId,
  plugin,
  onClose,
}: PluginConfigModalProps) {
  const { updatePluginConfig, updatingPluginId } = usePluginsStore();

  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  // Initialize config from plugin
  useEffect(() => {
    if (plugin) {
      setConfig(plugin.config || {});
      setHasChanges(false);
      setError(null);
    }
  }, [plugin]);

  const handleClose = useCallback(() => {
    setError(null);
    onClose();
  }, [onClose]);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const handleConfigChange = (key: string, value: unknown) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
    setHasChanges(true);
  };

  const handleSave = async () => {
    try {
      setError(null);
      await updatePluginConfig(serverId, plugin.pluginId, config);
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    }
  };

  const configEntries = Object.entries(config);
  const isUpdating = updatingPluginId === plugin.pluginId;

  const renderField = (key: string, value: unknown) => {
    const valueType = typeof value;

    if (valueType === 'boolean') {
      return (
        <div key={key} className={styles.field}>
          <div className={styles.fieldRow}>
            <label className={styles.label}>{formatKey(key)}</label>
            <button
              type="button"
              className={`${styles.toggle} ${value ? styles.enabled : ''}`}
              onClick={() => handleConfigChange(key, !value)}
              disabled={isUpdating}
            >
              <span className={styles.toggleKnob} />
            </button>
          </div>
        </div>
      );
    }

    if (valueType === 'number') {
      return (
        <div key={key} className={styles.field}>
          <label className={styles.label}>{formatKey(key)}</label>
          <input
            type="number"
            value={value as number}
            onChange={(e) => handleConfigChange(key, Number(e.target.value))}
            className={styles.input}
            disabled={isUpdating}
          />
        </div>
      );
    }

    if (valueType === 'string') {
      const strValue = value as string;
      // Use textarea for long strings
      if (strValue.length > 100 || strValue.includes('\n')) {
        return (
          <div key={key} className={styles.field}>
            <label className={styles.label}>{formatKey(key)}</label>
            <textarea
              value={strValue}
              onChange={(e) => handleConfigChange(key, e.target.value)}
              className={styles.textarea}
              rows={3}
              disabled={isUpdating}
            />
          </div>
        );
      }

      return (
        <div key={key} className={styles.field}>
          <label className={styles.label}>{formatKey(key)}</label>
          <input
            type="text"
            value={strValue}
            onChange={(e) => handleConfigChange(key, e.target.value)}
            className={styles.input}
            disabled={isUpdating}
          />
        </div>
      );
    }

    // For objects/arrays, show as JSON string
    return (
      <div key={key} className={styles.field}>
        <label className={styles.label}>{formatKey(key)}</label>
        <textarea
          value={JSON.stringify(value, null, 2)}
          onChange={(e) => {
            try {
              const parsed = JSON.parse(e.target.value);
              handleConfigChange(key, parsed);
            } catch {
              // Invalid JSON, don't update
            }
          }}
          className={styles.textarea}
          rows={4}
          disabled={isUpdating}
        />
      </div>
    );
  };

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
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
          <div className={styles.headerInfo}>
            <h2 className={styles.title}>
              Configure {plugin.plugin.name}
              <span className={styles.version}>v{plugin.plugin.version}</span>
            </h2>
            <p className={styles.description}>{plugin.plugin.description}</p>
          </div>
          <button
            type="button"
            className={styles.closeButton}
            onClick={handleClose}
            title="Close"
          >
            &#10005;
          </button>
        </div>

        <div className={styles.form}>
          <h3 className={styles.sectionTitle}>Configuration</h3>

          {configEntries.length === 0 ? (
            <p className={styles.emptyConfig}>
              This plugin has no configurable options.
            </p>
          ) : (
            configEntries.map(([key, value]) => renderField(key, value))
          )}
        </div>

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={handleClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.saveButton}
            onClick={handleSave}
            disabled={isUpdating || !hasChanges}
          >
            {isUpdating ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Helper to format config keys for display
function formatKey(key: string): string {
  // Convert camelCase or snake_case to Title Case
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
    .trim();
}
