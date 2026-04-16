// Message Navigator component (F046)

import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useNavigatorStore } from "../../../stores/navigator";
import { useNavigatorSearch } from "../../../hooks/useNavigatorSearch";
import { useMentionSearch } from "../../../hooks/useMentionSearch";
import { useChannelStore } from "../../../stores/channels";
import { NavigatorResultItem } from "./NavigatorResultItem";
import { NavigatorFilterBar } from "./NavigatorFilterBar";
import styles from "./MessageNavigator.module.css";

interface MessageNavigatorProps {
  channelId: string;
  serverId: string;
  inputValue: string;
  onInputChange: (value: string) => void;
  onClose: () => void;
  onJumpToMessage: (messageId: string, channelId: string) => void;
}

type AutocompleteMode = "none" | "member" | "channel";

export function MessageNavigator({
  channelId,
  serverId,
  inputValue,
  onInputChange,
  onClose,
  onJumpToMessage,
}: MessageNavigatorProps) {
  const {
    filters,
    results,
    selectedIndex,
    isLoading,
    hasMore,
    isOpen,
    moveSelection,
    setSelectedIndex,
    addAuthorFilter,
    addChannelFilter,
    removeFilter,
  } = useNavigatorStore(
    useShallow((s) => ({
      filters: s.filters,
      results: s.results,
      selectedIndex: s.selectedIndex,
      isLoading: s.isLoading,
      hasMore: s.hasMore,
      isOpen: s.isOpen,
      moveSelection: s.moveSelection,
      setSelectedIndex: s.setSelectedIndex,
      addAuthorFilter: s.addAuthorFilter,
      addChannelFilter: s.addChannelFilter,
      removeFilter: s.removeFilter,
    })),
  );

  // Detect inline @ or # in input
  const autocompleteMode = useMemo<AutocompleteMode>(() => {
    if (inputValue.startsWith("@")) return "member";
    if (inputValue.startsWith("#")) return "channel";
    return "none";
  }, [inputValue]);

  const autocompleteQuery = useMemo(() => {
    if (autocompleteMode === "none") return "";
    return inputValue.slice(1);
  }, [autocompleteMode, inputValue]);

  // Member autocomplete via useMentionSearch
  const { results: memberResults } = useMentionSearch({
    serverId,
    query: autocompleteQuery,
    enabled: autocompleteMode === "member",
    debounceMs: 150,
  });

  // Channel autocomplete from channel store
  const { categories, uncategorized } = useChannelStore(
    useShallow((s) => ({
      categories: s.categories,
      uncategorized: s.uncategorized,
    })),
  );
  const channelResults = useMemo(() => {
    if (autocompleteMode !== "channel") return [];
    const allChannels = [
      ...uncategorized,
      ...categories.flatMap((c) => c.channels),
    ].filter((ch) => ch.type === "text");

    if (!autocompleteQuery) return allChannels.slice(0, 10);
    const q = autocompleteQuery.toLowerCase();
    return allChannels
      .filter((ch) => ch.name.toLowerCase().includes(q))
      .slice(0, 10);
  }, [autocompleteMode, autocompleteQuery, categories, uncategorized]);

  const [autocompleteIndex, setAutocompleteIndex] = useState(0);

  // Reset autocomplete index when results change
  useEffect(() => {
    setAutocompleteIndex(0);
  }, [memberResults, channelResults]);

  // Run the search hook
  useNavigatorSearch({
    channelId,
    serverId,
    filters,
    isOpen,
  });

  // Click-outside dismissal
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen, onClose]);

  // Infinite scroll
  const sentinelRef = useRef<HTMLDivElement>(null);
  const resultsListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hasMore || isLoading) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          // Load more would go here if pagination is needed
        }
      },
      { root: resultsListRef.current, threshold: 0.1 },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isLoading]);

  // Scroll selected item into view
  useEffect(() => {
    if (autocompleteMode !== "none") return;
    const list = resultsListRef.current;
    if (!list) return;
    const selected = list.querySelector('[aria-selected="true"]');
    if (selected) {
      selected.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex, autocompleteMode]);

  // Handle autocomplete selection
  const handleMemberSelect = useCallback(
    (userId: string, displayName: string) => {
      addAuthorFilter(userId, displayName);
      onInputChange("");
    },
    [addAuthorFilter, onInputChange],
  );

  const handleChannelSelect = useCallback(
    (chId: string, name: string) => {
      addChannelFilter(chId, name);
      onInputChange("");
    },
    [addChannelFilter, onInputChange],
  );

  // Handle result jump
  const handleJump = useCallback(
    (messageId: string, msgChannelId: string) => {
      onJumpToMessage(messageId, msgChannelId);
      onClose();
    },
    [onJumpToMessage, onClose],
  );

  // Keyboard handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;

      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }

      // Autocomplete keyboard navigation
      if (autocompleteMode !== "none") {
        const totalItems =
          autocompleteMode === "member"
            ? memberResults.length
            : channelResults.length;

        if (totalItems === 0) return;

        if (e.key === "ArrowDown") {
          e.preventDefault();
          setAutocompleteIndex((prev) =>
            prev >= totalItems - 1 ? 0 : prev + 1,
          );
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setAutocompleteIndex((prev) =>
            prev <= 0 ? totalItems - 1 : prev - 1,
          );
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          if (autocompleteMode === "member") {
            const member = memberResults[autocompleteIndex];
            if (member) {
              handleMemberSelect(member.userId, member.displayName);
            }
          } else {
            const ch = channelResults[autocompleteIndex];
            if (ch) {
              handleChannelSelect(ch.id, ch.name);
            }
          }
          return;
        }
        return;
      }

      // Results keyboard navigation
      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveSelection(1);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        moveSelection(-1);
        return;
      }
      if (e.key === "Enter" && results.length > 0) {
        e.preventDefault();
        const selected = results[selectedIndex];
        if (selected) {
          handleJump(selected.message.id, selected.message.channelId);
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    isOpen,
    autocompleteMode,
    memberResults,
    channelResults,
    autocompleteIndex,
    results,
    selectedIndex,
    moveSelection,
    handleJump,
    handleMemberSelect,
    handleChannelSelect,
    onClose,
  ]);

  // Determine if we should show channel badge (when filtering a different channel)
  const showChannelBadge = Boolean(
    filters.channelId && filters.channelId !== channelId,
  );

  // Screen reader announcement
  const announcement = isLoading
    ? "Loading results"
    : results.length > 0
      ? `${results.length} result${results.length !== 1 ? "s" : ""} found`
      : "No results found";

  return (
    <div ref={panelRef} className={styles.panel}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <span className={styles.title}>Message Navigator</span>
          <div className={styles.keyboardHints}>
            <span>
              <span className={styles.kbd}>&#8593;</span>
              <span className={styles.kbd}>&#8595;</span> navigate
            </span>
            <span>
              <span className={styles.kbd}>&#9166;</span> jump
            </span>
            <span>
              <span className={styles.kbd}>esc</span> close
            </span>
          </div>
        </div>
        <button
          type="button"
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close navigator"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </div>

      {/* Filter bar */}
      <NavigatorFilterBar filters={filters} onRemoveFilter={removeFilter} />

      {/* Screen reader live region */}
      <div className={styles.srOnly} aria-live="polite" role="status">
        {announcement}
      </div>

      {/* Autocomplete overlay */}
      {autocompleteMode === "member" && memberResults.length > 0 && (
        <div className={styles.autocompleteOverlay} role="listbox">
          {memberResults.map((member, i) => (
            <button
              key={member.userId}
              type="button"
              role="option"
              aria-selected={i === autocompleteIndex}
              className={`${styles.autocompleteItem} ${i === autocompleteIndex ? styles.autocompleteItemSelected : ""}`}
              onClick={() =>
                handleMemberSelect(member.userId, member.displayName)
              }
              onMouseEnter={() => setAutocompleteIndex(i)}
            >
              @{member.displayName}
              {member.username !== member.displayName && (
                <span style={{ color: "var(--color-text-muted)" }}>
                  ({member.username})
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {autocompleteMode === "channel" && channelResults.length > 0 && (
        <div className={styles.autocompleteOverlay} role="listbox">
          {channelResults.map((ch, i) => (
            <button
              key={ch.id}
              type="button"
              role="option"
              aria-selected={i === autocompleteIndex}
              className={`${styles.autocompleteItem} ${i === autocompleteIndex ? styles.autocompleteItemSelected : ""}`}
              onClick={() => handleChannelSelect(ch.id, ch.name)}
              onMouseEnter={() => setAutocompleteIndex(i)}
            >
              #{ch.name}
            </button>
          ))}
        </div>
      )}

      {/* Results list */}
      <div
        ref={resultsListRef}
        className={styles.resultsList}
        role="listbox"
        aria-label="Navigator results"
      >
        {isLoading && results.length === 0 && (
          <div className={styles.stateContainer}>
            <div className={styles.spinner} />
            <span className={styles.stateText}>Searching...</span>
          </div>
        )}

        {!isLoading && results.length === 0 && (
          <div className={styles.stateContainer}>
            <span className={styles.stateText}>
              {filters.authorId || filters.query
                ? "No messages found"
                : "Type @ to filter by user, # to filter by channel"}
            </span>
          </div>
        )}

        {results.map((result, i) => (
          <NavigatorResultItem
            key={result.message.id}
            result={result}
            isSelected={i === selectedIndex}
            showAvatar={true}
            showChannelBadge={showChannelBadge}
            onClick={() =>
              handleJump(result.message.id, result.message.channelId)
            }
            onMouseEnter={() => setSelectedIndex(i)}
          />
        ))}

        {/* Infinite scroll sentinel */}
        {hasMore && <div ref={sentinelRef} className={styles.sentinel} />}

        {isLoading && results.length > 0 && (
          <div className={styles.stateContainer}>
            <div className={styles.spinner} />
          </div>
        )}
      </div>
    </div>
  );
}
