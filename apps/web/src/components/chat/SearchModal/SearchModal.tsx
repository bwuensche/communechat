// Search modal component for message search (F010)

import { useEffect, useRef, useCallback, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSearchStore, type SearchResult } from "../../../stores/search";
import { useChannelStore } from "../../../stores/channels";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import { SearchResultItem } from "../SearchResultItem/SearchResultItem";
import styles from "./SearchModal.module.css";

interface SearchModalProps {
  onNavigateToMessage?: (channelId: string, messageId: string) => void;
}

export function SearchModal({ onNavigateToMessage }: SearchModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const modalId = "search-modal-title";

  const {
    isOpen,
    query,
    results,
    total,
    loading,
    error,
    filters,
    close,
    setQuery,
    setFilters,
    clearFilters,
    search,
    loadMore,
  } = useSearchStore(
    useShallow((s) => ({
      isOpen: s.isOpen,
      query: s.query,
      results: s.results,
      total: s.total,
      loading: s.loading,
      error: s.error,
      filters: s.filters,
      close: s.close,
      setQuery: s.setQuery,
      setFilters: s.setFilters,
      clearFilters: s.clearFilters,
      search: s.search,
      loadMore: s.loadMore,
    })),
  );

  const { categories, uncategorized } = useChannelStore(
    useShallow((s) => ({
      categories: s.categories,
      uncategorized: s.uncategorized,
    })),
  );

  // Flatten all channels for the filter dropdown
  const allChannels = [
    ...uncategorized,
    ...categories.flatMap((cat) => cat.channels),
  ];

  // Filter panel visibility
  const [showFilters, setShowFilters] = useState(false);

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isOpen,
    autoFocus: false, // We handle focus manually for the input
    restoreFocus: true,
  });

  // Focus input on open
  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    if (query.length >= 2) {
      debounceRef.current = setTimeout(() => {
        search();
      }, 300);
    }

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [query, filters, search]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Close on Escape
      if (e.key === "Escape" && isOpen) {
        close();
      }
      // Open on Cmd/Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        // Toggle - this would need to be called from parent
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, close]);

  // Infinite scroll
  const handleScroll = useCallback(() => {
    if (!resultsRef.current || loading) return;

    const { scrollTop, scrollHeight, clientHeight } = resultsRef.current;
    if (scrollHeight - scrollTop - clientHeight < 100) {
      loadMore();
    }
  }, [loadMore, loading]);

  const handleResultClick = (result: SearchResult) => {
    if (onNavigateToMessage) {
      onNavigateToMessage(result.channel.id, result.message.id);
    }
    close();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
  };

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      close();
    }
  };

  // Active filters count
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  if (!isOpen) return null;

  return (
    <div className={styles.overlay} onClick={handleOverlayClick}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={modalId}
      >
        <h2 id={modalId} className={styles.srOnly}>
          Search Messages
        </h2>
        {/* Search header */}
        <div className={styles.searchHeader}>
          <div className={styles.searchInputWrapper}>
            <svg
              className={styles.searchIcon}
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={handleInputChange}
              placeholder="Search messages..."
              className={styles.searchInput}
              autoComplete="off"
              spellCheck={false}
            />
            {query && (
              <button
                className={styles.clearButton}
                onClick={() => setQuery("")}
                type="button"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
                </svg>
              </button>
            )}
            <div className={styles.shortcutHint}>
              <kbd>ESC</kbd>
            </div>
          </div>

          {/* Filter toggle */}
          <button
            className={`${styles.filterToggle} ${showFilters ? styles.filterToggleActive : ""}`}
            onClick={() => setShowFilters(!showFilters)}
            type="button"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z" />
            </svg>
            Filters
            {activeFilterCount > 0 && (
              <span className={styles.filterBadge}>{activeFilterCount}</span>
            )}
          </button>
        </div>

        {/* Filter panel */}
        {showFilters && (
          <div className={styles.filterPanel}>
            <div className={styles.filterRow}>
              {/* Channel filter */}
              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>Channel</label>
                <select
                  className={styles.filterSelect}
                  value={filters.channelId || ""}
                  onChange={(e) =>
                    setFilters({ channelId: e.target.value || undefined })
                  }
                >
                  <option value="">All channels</option>
                  {allChannels
                    .filter((ch) => ch.type === "text")
                    .map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        # {ch.name}
                      </option>
                    ))}
                </select>
              </div>

              {/* Date filters */}
              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>After</label>
                <input
                  type="date"
                  className={styles.filterInput}
                  value={filters.after?.split("T")[0] || ""}
                  onChange={(e) =>
                    setFilters({
                      after: e.target.value
                        ? new Date(e.target.value).toISOString()
                        : undefined,
                    })
                  }
                />
              </div>

              <div className={styles.filterGroup}>
                <label className={styles.filterLabel}>Before</label>
                <input
                  type="date"
                  className={styles.filterInput}
                  value={filters.before?.split("T")[0] || ""}
                  onChange={(e) =>
                    setFilters({
                      before: e.target.value
                        ? new Date(e.target.value).toISOString()
                        : undefined,
                    })
                  }
                />
              </div>
            </div>

            {/* Toggle filters */}
            <div className={styles.toggleFilters}>
              <button
                className={`${styles.togglePill} ${filters.hasFile ? styles.togglePillActive : ""}`}
                onClick={() =>
                  setFilters({ hasFile: filters.hasFile ? undefined : true })
                }
                type="button"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z" />
                </svg>
                Has files
              </button>
              <button
                className={`${styles.togglePill} ${filters.hasLink ? styles.togglePillActive : ""}`}
                onClick={() =>
                  setFilters({ hasLink: filters.hasLink ? undefined : true })
                }
                type="button"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z" />
                </svg>
                Has links
              </button>

              {activeFilterCount > 0 && (
                <button
                  className={styles.clearFilters}
                  onClick={clearFilters}
                  type="button"
                >
                  Clear all
                </button>
              )}
            </div>
          </div>
        )}

        {/* Results area */}
        <div
          ref={resultsRef}
          className={styles.resultsContainer}
          onScroll={handleScroll}
        >
          {/* Loading state */}
          {loading && results.length === 0 && (
            <div className={styles.stateContainer}>
              <div className={styles.loader}>
                <div className={styles.loaderDot} />
                <div className={styles.loaderDot} />
                <div className={styles.loaderDot} />
              </div>
              <p className={styles.stateText}>Searching messages...</p>
            </div>
          )}

          {/* Error state */}
          {error && (
            <div className={styles.stateContainer}>
              <div className={styles.errorIcon}>!</div>
              <p className={styles.stateText}>{error}</p>
            </div>
          )}

          {/* Empty query state */}
          {!loading && !error && query.length < 2 && (
            <div className={styles.stateContainer}>
              <div className={styles.emptyIcon}>
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  opacity="0.3"
                >
                  <circle
                    cx="11"
                    cy="11"
                    r="8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M21 21l-4.35-4.35"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    fill="none"
                  />
                </svg>
              </div>
              <p className={styles.stateTitle}>Search your messages</p>
              <p className={styles.stateText}>
                Type at least 2 characters to search across all channels
              </p>
            </div>
          )}

          {/* No results state */}
          {!loading && !error && query.length >= 2 && results.length === 0 && (
            <div className={styles.stateContainer}>
              <div className={styles.emptyIcon}>
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  opacity="0.3"
                >
                  <path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
                  <path d="M12 10h-2v2H9v-2H7V9h2V7h1v2h2v1z" opacity="0" />
                </svg>
              </div>
              <p className={styles.stateTitle}>No results found</p>
              <p className={styles.stateText}>
                Try different keywords or adjust your filters
              </p>
            </div>
          )}

          {/* Results list */}
          {results.length > 0 && (
            <>
              <div className={styles.resultsHeader}>
                <span className={styles.resultCount}>
                  {total.toLocaleString()} result{total !== 1 ? "s" : ""}
                </span>
              </div>
              <div className={styles.resultsList}>
                {results.map((result, index) => (
                  <SearchResultItem
                    key={`${result.message.id}-${index}`}
                    result={result}
                    onClick={() => handleResultClick(result)}
                  />
                ))}
              </div>
              {loading && results.length > 0 && (
                <div className={styles.loadingMore}>
                  <div className={styles.loaderSmall} />
                  Loading more...
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
