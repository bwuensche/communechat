import { useState, useCallback, useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDMStore, type UserSearchResult } from "../../../stores/dms";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import styles from "./CreateDMModal.module.css";

interface CreateDMModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConversationCreated: (conversationId: string) => void;
}

export function CreateDMModal({
  isOpen,
  onClose,
  onConversationCreated,
}: CreateDMModalProps) {
  const {
    searchQuery,
    searchResults,
    searchLoading,
    searchUsers,
    clearSearch,
    findOrCreateDM,
    createGroupDM,
  } = useDMStore(
    useShallow((s) => ({
      searchQuery: s.searchQuery,
      searchResults: s.searchResults,
      searchLoading: s.searchLoading,
      searchUsers: s.searchUsers,
      clearSearch: s.clearSearch,
      findOrCreateDM: s.findOrCreateDM,
      createGroupDM: s.createGroupDM,
    })),
  );

  const [selectedUsers, setSelectedUsers] = useState<UserSearchResult[]>([]);
  const [groupName, setGroupName] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    autoFocus: false, // Input has autoFocus
    restoreFocus: true,
  });

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    } else {
      setSelectedUsers([]);
      setGroupName("");
      clearSearch();
    }
  }, [isOpen, clearSearch]);

  const handleSearchChange = useCallback(
    (query: string) => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
      debounceRef.current = setTimeout(() => {
        searchUsers(query);
      }, 300);
    },
    [searchUsers],
  );

  const handleSelectUser = (user: UserSearchResult) => {
    if (!selectedUsers.some((u) => u.id === user.id)) {
      setSelectedUsers([...selectedUsers, user]);
    }
    clearSearch();
  };

  const handleRemoveUser = (userId: string) => {
    setSelectedUsers(selectedUsers.filter((u) => u.id !== userId));
  };

  const handleCreate = async () => {
    if (selectedUsers.length === 0) return;

    setIsCreating(true);
    try {
      let conversation;
      const firstUser = selectedUsers[0];
      if (selectedUsers.length === 1 && firstUser) {
        // 1:1 DM
        conversation = await findOrCreateDM(firstUser.id);
      } else {
        // Group DM
        conversation = await createGroupDM(
          selectedUsers.map((u) => u.id),
          groupName || undefined,
        );
      }

      if (conversation) {
        onConversationCreated(conversation.id);
        onClose();
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onKeyDown={handleKeyDown}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-dm-title"
      >
        <header className={styles.header}>
          <h2 id="create-dm-title" className={styles.title}>
            New Message
          </h2>
          <button
            className={styles.closeButton}
            onClick={onClose}
            type="button"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path
                d="M5 5L15 15M15 5L5 15"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        <div className={styles.content}>
          <div className={styles.searchSection}>
            <label className={styles.label}>To:</label>
            <div className={styles.inputArea}>
              {selectedUsers.map((user) => (
                <span key={user.id} className={styles.chip}>
                  {user.displayName || user.username}
                  <button
                    className={styles.chipRemove}
                    onClick={() => handleRemoveUser(user.id)}
                    type="button"
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path
                        d="M3 3L9 9M9 3L3 9"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </span>
              ))}
              <input
                ref={inputRef}
                type="text"
                className={styles.searchInput}
                placeholder={
                  selectedUsers.length === 0
                    ? "Type a username (3+ characters)"
                    : ""
                }
                defaultValue=""
                onChange={(e) => handleSearchChange(e.target.value)}
              />
            </div>
          </div>

          {searchQuery.length > 0 && searchQuery.length < 3 && (
            <p className={styles.hint}>Type at least 3 characters to search</p>
          )}

          {searchLoading && (
            <div className={styles.searchLoading}>
              <div className={styles.spinner} />
              <span>Searching...</span>
            </div>
          )}

          {!searchLoading && searchResults.length > 0 && (
            <div className={styles.searchResults}>
              {searchResults
                .filter((u) => !selectedUsers.some((s) => s.id === u.id))
                .map((user) => (
                  <button
                    key={user.id}
                    className={styles.userRow}
                    onClick={() => handleSelectUser(user)}
                    type="button"
                  >
                    <div className={styles.userAvatar}>
                      {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt="" />
                      ) : (
                        <span>
                          {(user.displayName || user.username)
                            .charAt(0)
                            .toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className={styles.userInfo}>
                      <span className={styles.userName}>
                        {user.displayName || user.username}
                      </span>
                      {user.displayName && (
                        <span className={styles.userUsername}>
                          @{user.username}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
            </div>
          )}

          {!searchLoading &&
            searchQuery.length >= 3 &&
            searchResults.length === 0 && (
              <div className={styles.noResults}>
                <span>No users found</span>
              </div>
            )}

          {selectedUsers.length > 1 && (
            <div className={styles.groupNameSection}>
              <label className={styles.label}>Group name (optional):</label>
              <input
                type="text"
                className={styles.groupNameInput}
                placeholder="Enter a name for the group"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={100}
              />
            </div>
          )}
        </div>

        <footer className={styles.footer}>
          <button
            className={styles.createButton}
            onClick={handleCreate}
            disabled={selectedUsers.length === 0 || isCreating}
            type="button"
          >
            {isCreating ? (
              <>
                <div className={styles.buttonSpinner} />
                Creating...
              </>
            ) : selectedUsers.length <= 1 ? (
              "Start Conversation"
            ) : (
              `Create Group (${selectedUsers.length})`
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}
