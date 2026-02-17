// Bots tab for server settings (F024a)

import { useState, useEffect } from "react";
import { useBotsStore, type Bot } from "../../../stores/bots";
import { BotEditor } from "../BotEditor/BotEditor";
import styles from "./BotsTab.module.css";

interface BotsTabProps {
  serverId: string;
}

export function BotsTab({ serverId }: BotsTabProps) {
  const {
    fetchBots,
    toggleBotEnabled,
    deleteBot,
    clearError,
    getBots,
    isLoading,
    getError,
    updatingBotId,
  } = useBotsStore();

  const bots = getBots(serverId);
  const loading = isLoading(serverId);
  const error = getError(serverId);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<Bot | undefined>(undefined);

  useEffect(() => {
    fetchBots(serverId);
  }, [serverId, fetchBots]);

  const handleToggleEnabled = async (bot: Bot) => {
    await toggleBotEnabled(bot.id, serverId, !bot.enabled);
  };

  const handleDelete = async (botId: string) => {
    try {
      await deleteBot(botId, serverId);
      setDeleteConfirmId(null);
    } catch {
      // Error handled by store
    }
  };

  const handleClearError = () => {
    clearError(serverId);
  };

  const handleOpenCreate = () => {
    setEditingBot(undefined);
    setEditorOpen(true);
  };

  const handleOpenEdit = (bot: Bot) => {
    setEditingBot(bot);
    setEditorOpen(true);
  };

  const handleEditorClose = () => {
    setEditorOpen(false);
    setEditingBot(undefined);
  };

  const handleEditorSave = () => {
    setEditorOpen(false);
    setEditingBot(undefined);
    fetchBots(serverId);
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h3 className={styles.title}>Bots</h3>
        <button
          type="button"
          className={styles.createButton}
          onClick={handleOpenCreate}
        >
          Create Bot
        </button>
      </div>

      {error && (
        <p className={styles.error} onClick={handleClearError}>
          {error}
        </p>
      )}

      {loading && bots.length === 0 ? (
        <p className={styles.loading}>Loading bots...</p>
      ) : bots.length === 0 ? (
        <p className={styles.empty}>No bots configured</p>
      ) : (
        <div className={styles.botList}>
          {bots.map((bot) => (
            <div key={bot.id}>
              {deleteConfirmId === bot.id ? (
                <div className={styles.confirmSection}>
                  <p className={styles.confirmText}>
                    Are you sure you want to delete <strong>{bot.name}</strong>?
                    This will remove the bot and its user account from the
                    server.
                  </p>
                  <div className={styles.confirmActions}>
                    <button
                      type="button"
                      className={styles.cancelButton}
                      onClick={() => setDeleteConfirmId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.deleteButton}
                      onClick={() => handleDelete(bot.id)}
                      disabled={updatingBotId === bot.id}
                    >
                      {updatingBotId === bot.id ? "Deleting..." : "Delete"}
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  className={`${styles.botItem} ${!bot.enabled ? styles.disabled : ""}`}
                >
                  <div className={styles.botIcon}>
                    {bot.name.charAt(0).toUpperCase()}
                  </div>

                  <div className={styles.botInfo}>
                    <span className={styles.botName}>{bot.name}</span>
                    <span className={styles.botDescription}>
                      {bot.description || bot.webhookUrl}
                    </span>
                  </div>

                  <div className={styles.botActions}>
                    <button
                      type="button"
                      className={`${styles.toggle} ${bot.enabled ? styles.enabled : ""}`}
                      onClick={() => handleToggleEnabled(bot)}
                      disabled={updatingBotId === bot.id}
                      title={bot.enabled ? "Disable bot" : "Enable bot"}
                    >
                      <span className={styles.toggleKnob} />
                    </button>

                    <button
                      type="button"
                      className={styles.actionButton}
                      onClick={() => handleOpenEdit(bot)}
                      title="Edit bot"
                    >
                      &#9881;
                    </button>

                    <button
                      type="button"
                      className={`${styles.actionButton} ${styles.danger}`}
                      onClick={() => setDeleteConfirmId(bot.id)}
                      title="Delete bot"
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

      {editorOpen && (
        <BotEditor
          isOpen={editorOpen}
          serverId={serverId}
          bot={editingBot}
          onClose={handleEditorClose}
          onSave={handleEditorSave}
        />
      )}
    </div>
  );
}
