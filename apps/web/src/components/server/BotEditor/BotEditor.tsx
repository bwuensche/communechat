// Bot editor modal component (F024a)

import { useState, useEffect } from "react";
import { useBotsStore, type Bot } from "../../../stores/bots";
import styles from "./BotEditor.module.css";

interface BotEditorProps {
  isOpen: boolean;
  serverId: string;
  bot?: Bot;
  onClose: () => void;
  onSave: () => void;
}

export function BotEditor({
  isOpen,
  serverId,
  bot,
  onClose,
  onSave,
}: BotEditorProps) {
  const { createBot, updateBot, deleteBot, regenerateSecret } = useBotsStore();

  const [name, setName] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [description, setDescription] = useState("");
  const [onMention, setOnMention] = useState(true);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showRegenerateConfirm, setShowRegenerateConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [createdBotId, setCreatedBotId] = useState<string | null>(null);
  const [displayedSecret, setDisplayedSecret] = useState<string | null>(null);

  const isEditing = !!bot;

  useEffect(() => {
    if (bot) {
      setName(bot.name);
      setWebhookUrl(bot.webhookUrl);
      setDescription(bot.description || "");
      setOnMention(bot.config?.triggers?.onMention ?? true);
      setKeywords(bot.config?.triggers?.keywords ?? []);
    } else {
      setName("");
      setWebhookUrl("");
      setDescription("");
      setOnMention(true);
      setKeywords([]);
    }
    setKeywordInput("");
    setShowDeleteConfirm(false);
    setShowRegenerateConfirm(false);
    setLocalError(null);
    setCopied(false);
    setCopiedId(false);
    setCreatedSecret(null);
    setCreatedBotId(null);
    setDisplayedSecret(null);
  }, [bot, isOpen]);

  if (!isOpen) return null;

  const handleAddKeywords = () => {
    const newKeywords = keywordInput
      .split(",")
      .map((k) => k.trim())
      .filter((k) => k.length > 0 && !keywords.includes(k));
    if (newKeywords.length > 0) {
      setKeywords([...keywords, ...newKeywords]);
    }
    setKeywordInput("");
  };

  const handleKeywordKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddKeywords();
    }
  };

  const handleRemoveKeyword = (keyword: string) => {
    setKeywords(keywords.filter((k) => k !== keyword));
  };

  const handleSave = async () => {
    if (!name.trim()) {
      setLocalError("Name is required");
      return;
    }
    if (!webhookUrl.trim()) {
      setLocalError("Webhook URL is required");
      return;
    }

    setSaving(true);
    setLocalError(null);

    const config = {
      triggers: {
        onMention,
        keywords: keywords.length > 0 ? keywords : undefined,
      },
    };

    try {
      if (isEditing && bot) {
        await updateBot(bot.id, serverId, {
          name: name !== bot.name ? name : undefined,
          webhookUrl: webhookUrl !== bot.webhookUrl ? webhookUrl : undefined,
          description:
            description !== (bot.description || "") ? description : undefined,
          config,
        });
        onSave();
      } else {
        const created = await createBot(serverId, {
          name,
          webhookUrl,
          description: description || undefined,
          config,
        });
        if (created.webhookSecret) {
          setCreatedBotId(created.id);
          setCreatedSecret(created.webhookSecret);
        } else {
          onSave();
        }
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Failed to save bot");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!bot) return;
    setSaving(true);
    try {
      await deleteBot(bot.id, serverId);
      onSave();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Failed to delete bot",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCopySecret = async (secret?: string) => {
    const text = secret || displayedSecret || bot?.webhookSecret;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback: select text
    }
  };

  const handleRegenerateSecret = async () => {
    if (!bot) return;
    setSaving(true);
    setLocalError(null);
    try {
      const newSecret = await regenerateSecret(bot.id);
      setDisplayedSecret(newSecret);
      setShowRegenerateConfirm(false);
      setCopied(false);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Failed to regenerate secret",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    setShowDeleteConfirm(false);
    setLocalError(null);
    onClose();
  };

  const hasChanges =
    isEditing && bot
      ? name !== bot.name ||
        webhookUrl !== bot.webhookUrl ||
        description !== (bot.description || "") ||
        onMention !== (bot.config?.triggers?.onMention ?? true) ||
        JSON.stringify(keywords) !==
          JSON.stringify(bot.config?.triggers?.keywords ?? [])
      : name.trim().length > 0 && webhookUrl.trim().length > 0;

  // Show creation success view with secret
  if (createdSecret) {
    return (
      <div className={styles.overlay} onClick={handleClose}>
        <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
          <h2 className={styles.title}>Bot Created Successfully</h2>
          <div className={styles.successSection}>
            {createdBotId && (
              <div className={styles.label}>
                <span className={styles.labelText}>Bot ID</span>
                <div className={styles.secretField}>
                  <input
                    type="text"
                    value={createdBotId}
                    readOnly
                    className={styles.secretInput}
                  />
                  <button
                    type="button"
                    className={styles.copyButton}
                    onClick={() => {
                      navigator.clipboard.writeText(createdBotId);
                      setCopiedId(true);
                      setTimeout(() => setCopiedId(false), 2000);
                    }}
                  >
                    {copiedId ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}
            <div className={styles.label}>
              <span className={styles.labelText}>Webhook Secret</span>
              <div className={styles.secretField}>
                <input
                  type="text"
                  value={createdSecret}
                  readOnly
                  className={styles.secretInput}
                />
                <button
                  type="button"
                  className={styles.copyButton}
                  onClick={() => handleCopySecret(createdSecret)}
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <p className={styles.warningText}>
                Copy this secret now. It won't be shown again.
              </p>
            </div>
          </div>
          <div className={styles.actions}>
            <button onClick={onSave} className={styles.saveButton}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.overlay} onClick={handleClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h2 className={styles.title}>
          {isEditing ? "Edit Bot" : "Create Bot"}
        </h2>

        {showDeleteConfirm ? (
          <div className={styles.confirmSection}>
            <p className={styles.confirmText}>
              Are you sure you want to delete <strong>{bot?.name}</strong>? This
              will remove the bot and its user account from the server.
            </p>
            <div className={styles.confirmActions}>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={saving}
                className={styles.deleteConfirmButton}
              >
                {saving ? "Deleting..." : "Delete Bot"}
              </button>
            </div>
          </div>
        ) : showRegenerateConfirm ? (
          <div className={styles.confirmSection}>
            <p className={styles.confirmText}>
              Are you sure you want to regenerate the webhook secret for{" "}
              <strong>{bot?.name}</strong>? The old secret will stop working
              immediately.
            </p>
            <div className={styles.confirmActions}>
              <button
                onClick={() => setShowRegenerateConfirm(false)}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                onClick={handleRegenerateSecret}
                disabled={saving}
                className={styles.deleteConfirmButton}
              >
                {saving ? "Regenerating..." : "Regenerate Secret"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className={styles.form}>
              <label className={styles.label}>
                <span className={styles.labelText}>Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={64}
                  placeholder="My Bot"
                  className={styles.input}
                />
              </label>

              <label className={styles.label}>
                <span className={styles.labelText}>Webhook URL</span>
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://example.com/webhook"
                  className={styles.input}
                />
                <span className={styles.hint}>
                  The URL where bot events will be sent via POST requests
                </span>
              </label>

              <label className={styles.label}>
                <span className={styles.labelText}>Description</span>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={500}
                  placeholder="What does this bot do?"
                  className={styles.textarea}
                  rows={2}
                />
              </label>

              <div className={styles.triggersSection}>
                <span className={styles.labelText}>Triggers</span>
                <label className={styles.checkboxLabel}>
                  <input
                    type="checkbox"
                    checked={onMention}
                    onChange={(e) => setOnMention(e.target.checked)}
                  />
                  Trigger on @mention
                </label>

                <label className={styles.label}>
                  <span className={styles.hint}>
                    Keyword triggers (comma-separated)
                  </span>
                  <input
                    type="text"
                    value={keywordInput}
                    onChange={(e) => setKeywordInput(e.target.value)}
                    onBlur={handleAddKeywords}
                    onKeyDown={handleKeywordKeyDown}
                    placeholder="hello, help, ping"
                    className={styles.input}
                  />
                </label>
                {keywords.length > 0 && (
                  <div className={styles.keywordTags}>
                    {keywords.map((kw) => (
                      <span key={kw} className={styles.keywordTag}>
                        {kw}
                        <button
                          type="button"
                          className={styles.keywordRemove}
                          onClick={() => handleRemoveKeyword(kw)}
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {isEditing && bot && (
                <div className={styles.label}>
                  <span className={styles.labelText}>Bot ID</span>
                  <div className={styles.secretField}>
                    <input
                      type="text"
                      value={bot.id}
                      readOnly
                      className={styles.secretInput}
                    />
                    <button
                      type="button"
                      className={styles.copyButton}
                      onClick={() => {
                        navigator.clipboard.writeText(bot.id);
                        setCopiedId(true);
                        setTimeout(() => setCopiedId(false), 2000);
                      }}
                    >
                      {copiedId ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <span className={styles.hint}>
                    Use this ID for the reply endpoint: POST /api/v1/bots/
                    {bot.id}/reply
                  </span>
                </div>
              )}

              {isEditing && (
                <div className={styles.label}>
                  <span className={styles.labelText}>Webhook Secret</span>
                  {displayedSecret ? (
                    <>
                      <div className={styles.secretField}>
                        <input
                          type="text"
                          value={displayedSecret}
                          readOnly
                          className={styles.secretInput}
                        />
                        <button
                          type="button"
                          className={styles.copyButton}
                          onClick={() => handleCopySecret(displayedSecret)}
                        >
                          {copied ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <p className={styles.warningText}>
                        Copy this secret now. It won't be shown again.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className={styles.secretField}>
                        <input
                          type="text"
                          value="••••••••••••••••••••••••••••••••"
                          readOnly
                          className={styles.secretInput}
                        />
                        <button
                          type="button"
                          className={styles.copyButton}
                          onClick={() => setShowRegenerateConfirm(true)}
                        >
                          Regenerate
                        </button>
                      </div>
                      <span className={styles.hint}>
                        Regenerate to get a new secret (invalidates the old one)
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            {localError && <p className={styles.error}>{localError}</p>}

            {isEditing && (
              <div className={styles.dangerZone}>
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className={styles.deleteButton}
                >
                  Delete Bot
                </button>
              </div>
            )}

            <div className={styles.actions}>
              <button onClick={handleClose} className={styles.cancelButton}>
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !hasChanges}
                className={styles.saveButton}
              >
                {saving
                  ? "Saving..."
                  : isEditing
                    ? "Save Changes"
                    : "Create Bot"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
