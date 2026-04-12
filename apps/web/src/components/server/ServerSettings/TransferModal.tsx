// F060: Transfer Ownership Modal
// Modal for transferring agent ownership to another server member

import { useState, useEffect, useRef, useCallback, useId } from "react";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import { useAgentStore } from "../../../stores/agents";
import styles from "./TransferModal.module.css";

interface MemberCandidate {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  nickname: string | null;
}

export interface TransferModalProps {
  agentId: string;
  agentUsername: string;
  serverId: string;
  onClose: () => void;
  onComplete: () => void;
}

export function TransferModal({
  agentId,
  agentUsername,
  serverId,
  onClose,
  onComplete,
}: TransferModalProps) {
  const titleId = useId();
  const { transferOwnership } = useAgentStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MemberCandidate[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedMember, setSelectedMember] = useState<MemberCandidate | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const containerRef = useFocusTrap<HTMLDivElement>({ isActive: true });

  // Escape key closes modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  const searchMembers = useCallback(
    async (query: string) => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
      abortControllerRef.current = new AbortController();

      try {
        const params = new URLSearchParams({
          q: query,
          limit: "8",
          actorType: "human",
        });
        const response = await fetch(
          `/api/v1/servers/${serverId}/members/search?${params}`,
          {
            credentials: "include",
            signal: abortControllerRef.current.signal,
          },
        );
        if (!response.ok) return;
        const data = await response.json();
        setSearchResults(data.members || []);
        setShowDropdown(true);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setSearchResults([]);
      }
    },
    [serverId],
  );

  // Debounced search
  useEffect(() => {
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    if (!searchQuery.trim()) {
      setSearchResults([]);
      setShowDropdown(false);
      return;
    }

    searchTimeoutRef.current = setTimeout(() => {
      searchMembers(searchQuery);
    }, 200);

    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery, searchMembers]);

  const handleSelectMember = (member: MemberCandidate) => {
    setSelectedMember(member);
    setSearchQuery("");
    setSearchResults([]);
    setShowDropdown(false);
    setError(null);
  };

  const handleChange = () => {
    setSelectedMember(null);
    setError(null);
  };

  const handleTransfer = async () => {
    if (!selectedMember || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await transferOwnership(serverId, agentId, selectedMember.userId);
      onComplete();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Transfer failed. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectedName =
    selectedMember?.displayName || selectedMember?.username || "";

  function getInitial(member: MemberCandidate): string {
    const name = member.displayName || member.username;
    return name.charAt(0).toUpperCase();
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        ref={containerRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className={styles.title} id={titleId}>
          Transfer Ownership
        </h3>
        <p className={styles.subtitle}>@{agentUsername}</p>

        {error && (
          <div className={styles.errorBanner} role="alert">
            {error}
          </div>
        )}

        <div className={styles.formGroup}>
          <span className={styles.fieldLabel}>New owner</span>

          {selectedMember ? (
            <div
              className={styles.selectedMember}
              style={{ opacity: submitting ? 0.6 : 1 }}
            >
              <div className={styles.selectedMemberAvatar} aria-hidden="true">
                {getInitial(selectedMember)}
              </div>
              <div className={styles.selectedMemberInfo}>
                <span className={styles.selectedMemberName}>
                  {selectedName}
                </span>
                <span className={styles.selectedMemberUsername}>
                  @{selectedMember.username}
                </span>
              </div>
              {!submitting && (
                <button
                  className={styles.changeBtn}
                  onClick={handleChange}
                  type="button"
                >
                  Change
                </button>
              )}
            </div>
          ) : (
            <div className={styles.autocompleteWrapper} ref={dropdownRef}>
              <input
                type="text"
                className={styles.searchInput}
                placeholder="Search for a member..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => {
                  if (searchResults.length > 0) setShowDropdown(true);
                }}
                role="combobox"
                aria-expanded={showDropdown}
                aria-autocomplete="list"
                aria-controls="transfer-member-results"
                aria-label="Search for a member to transfer ownership to"
                autoFocus
              />
              {showDropdown && searchResults.length > 0 && (
                <div
                  className={styles.dropdown}
                  id="transfer-member-results"
                  role="listbox"
                  aria-label="Member search results"
                >
                  {searchResults.map((member) => (
                    <button
                      key={member.userId}
                      className={styles.dropdownItem}
                      onClick={() => handleSelectMember(member)}
                      type="button"
                      role="option"
                      aria-selected={false}
                    >
                      <div
                        className={styles.dropdownItemAvatar}
                        aria-hidden="true"
                      >
                        {getInitial(member)}
                      </div>
                      <div className={styles.dropdownItemInfo}>
                        <span className={styles.dropdownItemName}>
                          {member.displayName || member.username}
                        </span>
                        <span className={styles.dropdownItemUsername}>
                          @{member.username}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {selectedMember && (
          <div className={styles.warningBox}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <span>
              This will transfer ownership of <strong>@{agentUsername}</strong>{" "}
              to <strong>{selectedName}</strong>. The new owner will have full
              control over this agent, including editing and deletion.
            </span>
          </div>
        )}

        <div className={styles.actions}>
          <button
            className={styles.cancelBtn}
            onClick={onClose}
            disabled={submitting}
            type="button"
          >
            Cancel
          </button>
          <button
            className={styles.transferBtn}
            onClick={handleTransfer}
            disabled={!selectedMember || submitting}
            type="button"
          >
            {submitting ? "Transferring..." : "Transfer Ownership"}
          </button>
        </div>
      </div>
    </div>
  );
}
