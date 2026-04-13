// ArtifactPicker — popover for selecting artifacts to attach in a message (F058)

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import type { Artifact, ArtifactType } from "@commune/types";
import { api } from "../../../lib/rpc";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import { useKeyboardShortcuts } from "../../../hooks/useKeyboardShortcuts";
import styles from "./ArtifactPicker.module.css";

const FILTER_TYPES: (ArtifactType | null)[] = [
  null,
  "html",
  "markdown",
  "json",
  "text",
  "image",
];

function typeLabel(t: ArtifactType | null): string {
  if (t === null) return "All";
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const MAX_ARTIFACT_REFS = 10;

interface ArtifactPickerProps {
  serverId: string;
  channelId: string;
  selectedIds: string[];
  onSelect: (id: string) => void;
  onDeselect: (id: string) => void;
  onClose: () => void;
}

export function ArtifactPicker({
  serverId,
  channelId,
  selectedIds,
  onSelect,
  onDeselect,
  onClose,
}: ArtifactPickerProps) {
  // Local state — intentionally isolated from the global artifact store to avoid
  // clobbering the sidebar's artifact list when the picker filters/searches.
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [activeType, setActiveType] = useState<ArtifactType | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const searchRef = useRef<HTMLInputElement>(null);

  const containerRef = useFocusTrap<HTMLDivElement>({ isActive: true });

  // Focus the search input on mount
  useEffect(() => {
    requestAnimationFrame(() => {
      searchRef.current?.focus();
    });
  }, []);

  const fetchPickerArtifacts = useCallback(
    async (search?: string, type?: ArtifactType | null) => {
      setLoading(true);
      try {
        const res = await api.api.v1.artifacts.$get({
          query: {
            serverId,
            ...(channelId && { channelId }),
            ...(type && { type }),
            ...(search?.trim() && { search: search.trim() }),
            limit: "20",
          },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            value: { artifacts: Artifact[]; hasMore: boolean };
          };
          setArtifacts(data.value.artifacts);
        }
      } finally {
        setLoading(false);
      }
    },
    [serverId, channelId],
  );

  // Fetch when type filter changes — include current search term
  useEffect(() => {
    fetchPickerArtifacts(searchInput, activeType);
  }, [serverId, channelId, activeType, fetchPickerArtifacts]); // eslint-disable-line react-hooks/exhaustive-deps -- searchInput intentionally excluded; search changes handled via debounce

  // Debounced search
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setSearchInput(value);

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        fetchPickerArtifacts(value, activeType);
      }, 300);
    },
    [activeType, fetchPickerArtifacts],
  );

  // Cleanup debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const shortcuts = useMemo(
    () => [
      {
        key: "close",
        combo: "Escape",
        description: "Close artifact picker",
        handler: onClose,
      },
    ],
    [onClose],
  );
  useKeyboardShortcuts({ shortcuts });

  const selectedCount = selectedIds.length;
  const atLimit = selectedCount >= MAX_ARTIFACT_REFS;
  const hasSearch = searchInput.trim().length > 0;

  return (
    <div
      ref={containerRef}
      className={styles.popover}
      role="dialog"
      aria-label="Select artifacts to attach"
      aria-modal="false"
      id="artifact-picker"
    >
      {/* Header */}
      <div className={styles.header}>
        <span className={styles.title}>Attach Artifact</span>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close artifact picker"
        >
          <CloseIcon />
        </button>
      </div>

      {/* Search */}
      <div className={styles.searchBar}>
        <SearchIcon />
        <input
          ref={searchRef}
          type="text"
          className={styles.searchInput}
          placeholder="Search artifacts..."
          aria-label="Search artifacts"
          value={searchInput}
          onChange={handleSearchChange}
          autoComplete="off"
        />
        {searchInput && (
          <button
            type="button"
            className={styles.searchClear}
            onClick={() => {
              setSearchInput("");
              if (debounceRef.current) clearTimeout(debounceRef.current);
              fetchPickerArtifacts(undefined, activeType);
              searchRef.current?.focus();
            }}
            aria-label="Clear search"
          >
            <CloseIcon />
          </button>
        )}
      </div>

      {/* Filter pills */}
      <div className={styles.filters} role="group" aria-label="Filter by type">
        {FILTER_TYPES.map((t) => (
          <button
            key={t ?? "all"}
            type="button"
            className={`${styles.pill} ${activeType === t ? styles.pillActive : ""}`}
            onClick={() => setActiveType(t)}
            aria-pressed={activeType === t}
          >
            {typeLabel(t)}
          </button>
        ))}
      </div>

      {/* List */}
      <div
        className={styles.list}
        role="listbox"
        aria-multiselectable="true"
        aria-label="Artifacts"
      >
        {loading && artifacts.length === 0 ? (
          <div className={styles.stateContainer}>
            <div className={styles.spinner} aria-hidden="true" />
            <p className={styles.stateText}>Loading artifacts...</p>
          </div>
        ) : artifacts.length === 0 ? (
          <div className={styles.stateContainer}>
            <DocumentIcon />
            <p className={styles.stateTitle}>
              {hasSearch ? "No artifacts found" : "No artifacts yet"}
            </p>
            <p className={styles.stateText}>
              {hasSearch
                ? "Try a different search term or filter"
                : "Artifacts created in this channel will appear here"}
            </p>
          </div>
        ) : (
          artifacts.map((artifact) => {
            const isSelected = selectedIds.includes(artifact.id);
            const isDisabled = !isSelected && atLimit;
            return (
              <button
                key={artifact.id}
                type="button"
                className={`${styles.item} ${isSelected ? styles.itemSelected : ""} ${isDisabled ? styles.itemDisabled : ""}`}
                role="option"
                aria-selected={isSelected}
                aria-disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return;
                  if (isSelected) {
                    onDeselect(artifact.id);
                  } else {
                    onSelect(artifact.id);
                  }
                }}
              >
                <div className={styles.itemCheckbox} aria-hidden="true">
                  {isSelected && <CheckIcon />}
                </div>
                <div className={styles.itemContent}>
                  <div className={styles.itemHeader}>
                    <span
                      className={`${styles.typeTag} ${styles[`tag_${artifact.type}`]}`}
                    >
                      {artifact.type}
                    </span>
                    <span className={styles.itemTitle}>{artifact.title}</span>
                  </div>
                  {artifact.summary && (
                    <p className={styles.itemMeta}>{artifact.summary}</p>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className={styles.footer}>
        <span className={styles.footerCount}>
          {selectedCount > 0
            ? `${selectedCount}/${MAX_ARTIFACT_REFS} selected`
            : "Select artifacts to attach"}
        </span>
        <button type="button" className={styles.doneBtn} onClick={onClose}>
          {selectedCount > 0 ? "Done" : "Close"}
        </button>
      </div>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0, color: "var(--color-text-muted)" }}
    >
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.35-4.35" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function DocumentIcon() {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 24 24"
      fill="currentColor"
      style={{ opacity: 0.3, color: "var(--color-primary-500)" }}
      aria-hidden="true"
    >
      <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
    </svg>
  );
}
