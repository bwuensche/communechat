// Invite modal component for generating and sharing invite links

import { useState, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useServerStore } from "../../../stores/servers";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./InviteModal.module.css";

interface InviteModalProps {
  serverId: string;
  serverName: string;
  isOpen: boolean;
  onClose: () => void;
}

export function InviteModal({
  serverId,
  serverName,
  isOpen,
  onClose,
}: InviteModalProps) {
  const [maxUses, setMaxUses] = useState<number | undefined>();
  const [expiresIn, setExpiresIn] = useState<number | undefined>();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { createInvite, loading, error, clearError } = useServerStore(
    useShallow((s) => ({
      createInvite: s.createInvite,
      loading: s.loading,
      error: s.error,
      clearError: s.clearError,
    })),
  );

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    restoreFocus: true,
  });

  // Handle Escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    try {
      const result = await createInvite(serverId, maxUses, expiresIn);
      setInviteUrl(result.url);
    } catch (err) {
      // Error handled by store
    }
  };

  const handleCopy = async () => {
    if (inviteUrl) {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleClose = () => {
    setMaxUses(undefined);
    setExpiresIn(undefined);
    setInviteUrl(null);
    setCopied(false);
    clearError();
    onClose();
  };

  const expirationOptions = [
    { label: "Never", value: undefined },
    { label: "30 minutes", value: 1800 },
    { label: "1 hour", value: 3600 },
    { label: "6 hours", value: 21600 },
    { label: "12 hours", value: 43200 },
    { label: "1 day", value: 86400 },
    { label: "7 days", value: 604800 },
  ];

  const usesOptions = [
    { label: "No limit", value: undefined },
    { label: "1 use", value: 1 },
    { label: "5 uses", value: 5 },
    { label: "10 uses", value: 10 },
    { label: "25 uses", value: 25 },
    { label: "50 uses", value: 50 },
    { label: "100 uses", value: 100 },
  ];

  return (
    <div className={styles.overlay}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="invite-modal-title"
      >
        <button
          className={styles.closeButton}
          onClick={handleClose}
          aria-label="Close"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
        <h2 id="invite-modal-title" className={styles.title}>
          Invite people to {serverName}
        </h2>

        {!inviteUrl ? (
          <>
            <div className={styles.options}>
              <label className={styles.label}>
                <span className={styles.labelText}>Expire After</span>
                <select
                  value={expiresIn ?? ""}
                  onChange={(e) =>
                    setExpiresIn(
                      e.target.value ? Number(e.target.value) : undefined,
                    )
                  }
                  className={styles.select}
                >
                  {expirationOptions.map((opt) => (
                    <option key={opt.label} value={opt.value ?? ""}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.label}>
                <span className={styles.labelText}>Max Uses</span>
                <select
                  value={maxUses ?? ""}
                  onChange={(e) =>
                    setMaxUses(
                      e.target.value ? Number(e.target.value) : undefined,
                    )
                  }
                  className={styles.select}
                >
                  {usesOptions.map((opt) => (
                    <option key={opt.label} value={opt.value ?? ""}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {error && <p className={styles.error}>{error}</p>}

            <div className={styles.actions}>
              <button
                type="button"
                onClick={handleClose}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                onClick={handleGenerate}
                disabled={loading}
                className={styles.generateButton}
              >
                {loading ? "Generating..." : "Generate Link"}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className={styles.successText}>
              Share this link with others to grant access to your server.
            </p>

            <div className={styles.inviteLinkContainer}>
              <input
                type="text"
                value={inviteUrl}
                readOnly
                className={styles.inviteLink}
              />
              <button onClick={handleCopy} className={styles.copyButton}>
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>

            <div className={styles.actions}>
              <button
                onClick={() => {
                  setInviteUrl(null);
                }}
                className={styles.newLinkButton}
              >
                Generate New Link
              </button>
              <button onClick={handleClose} className={styles.doneButton}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
