// Soundboard Panel component (F027)

import { useEffect, useState, useCallback, useId, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  useSoundboardStore,
  filterSounds,
  sortSoundsWithFavorites,
} from "../../../stores/soundboard";
import { ConfirmationModal } from "../../ui";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import type { ServerSoundWithUrl } from "@commune/types";
import styles from "./SoundboardPanel.module.css";

interface SoundboardPanelProps {
  serverId: string;
  channelId: string;
  canManage: boolean;
  onClose: () => void;
}

export function SoundboardPanel({
  serverId,
  channelId,
  canManage,
  onClose,
}: SoundboardPanelProps) {
  const {
    fetchSounds,
    fetchFavorites,
    getSoundsForServer,
    getFavoritesForServer,
    isLoading,
    uploading,
    error,
    searchQuery,
    setSearchQuery,
    previewVolume,
    setPreviewVolume,
    playSound,
    playingId,
    toggleFavorite,
    uploadSound,
    deleteSound,
    clearError,
  } = useSoundboardStore(
    useShallow((s) => ({
      fetchSounds: s.fetchSounds,
      fetchFavorites: s.fetchFavorites,
      getSoundsForServer: s.getSoundsForServer,
      getFavoritesForServer: s.getFavoritesForServer,
      isLoading: s.isLoading,
      uploading: s.uploading,
      error: s.error,
      searchQuery: s.searchQuery,
      setSearchQuery: s.setSearchQuery,
      previewVolume: s.previewVolume,
      setPreviewVolume: s.setPreviewVolume,
      playSound: s.playSound,
      playingId: s.playingId,
      toggleFavorite: s.toggleFavorite,
      uploadSound: s.uploadSound,
      deleteSound: s.deleteSound,
      clearError: s.clearError,
    })),
  );

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [soundToDelete, setSoundToDelete] = useState<ServerSoundWithUrl | null>(
    null,
  );
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const gridRef = useRef<HTMLDivElement>(null);

  const sounds = getSoundsForServer(serverId);
  const favorites = getFavoritesForServer(serverId);
  const loading = isLoading(serverId);

  useEffect(() => {
    fetchSounds(serverId);
    fetchFavorites(serverId);
  }, [serverId, fetchSounds, fetchFavorites]);

  // Filter and sort sounds
  const filteredSounds = filterSounds(sounds, searchQuery);
  const displaySounds = showFavoritesOnly
    ? filteredSounds.filter((s) => favorites.has(s.id))
    : sortSoundsWithFavorites(filteredSounds, favorites);

  const handlePlay = useCallback(
    (sound: ServerSoundWithUrl) => {
      playSound(sound, channelId);
    },
    [playSound, channelId],
  );

  const handleToggleFavorite = useCallback(
    (soundId: string) => {
      toggleFavorite(soundId, serverId);
    },
    [toggleFavorite, serverId],
  );

  const handleDeleteRequest = useCallback((sound: ServerSoundWithUrl) => {
    setSoundToDelete(sound);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (soundToDelete) {
      await deleteSound(soundToDelete.id);
      setSoundToDelete(null);
    }
  }, [deleteSound, soundToDelete]);

  const handleDeleteCancel = useCallback(() => {
    setSoundToDelete(null);
  }, []);

  // Calculate number of columns in the grid dynamically
  const getGridColumns = useCallback(() => {
    if (!gridRef.current) return 1;
    const gridStyles = window.getComputedStyle(gridRef.current);
    const columns = gridStyles
      .getPropertyValue("grid-template-columns")
      .split(" ").length;
    return columns || 1;
  }, []);

  // Keyboard navigation for the sound grid
  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent, index: number, sound: ServerSoundWithUrl) => {
      const columns = getGridColumns();
      const totalSounds = displaySounds.length;

      switch (e.key) {
        case "ArrowRight": {
          e.preventDefault();
          const nextIndex = index + 1;
          if (nextIndex < totalSounds) {
            setFocusedIndex(nextIndex);
          }
          break;
        }
        case "ArrowLeft": {
          e.preventDefault();
          const prevIndex = index - 1;
          if (prevIndex >= 0) {
            setFocusedIndex(prevIndex);
          }
          break;
        }
        case "ArrowDown": {
          e.preventDefault();
          const nextRowIndex = index + columns;
          if (nextRowIndex < totalSounds) {
            setFocusedIndex(nextRowIndex);
          }
          break;
        }
        case "ArrowUp": {
          e.preventDefault();
          const prevRowIndex = index - columns;
          if (prevRowIndex >= 0) {
            setFocusedIndex(prevRowIndex);
          }
          break;
        }
        case "f":
        case "F":
          e.preventDefault();
          handleToggleFavorite(sound.id);
          break;
        case "d":
        case "Delete":
          if (canManage) {
            e.preventDefault();
            handleDeleteRequest(sound);
          }
          break;
        case "Escape":
          e.preventDefault();
          onClose();
          break;
      }
    },
    [
      getGridColumns,
      displaySounds.length,
      handleToggleFavorite,
      handleDeleteRequest,
      canManage,
      onClose,
    ],
  );

  // Focus the button when focusedIndex changes
  useEffect(() => {
    if (focusedIndex >= 0 && gridRef.current) {
      const buttons = gridRef.current.querySelectorAll<HTMLButtonElement>(
        `.${styles.playButton}`,
      );
      buttons[focusedIndex]?.focus();
    }
  }, [focusedIndex]);

  // Handle Escape key at panel level
  const handlePanelKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape" && !showUploadModal && !soundToDelete) {
        e.preventDefault();
        onClose();
      }
    },
    [onClose, showUploadModal, soundToDelete],
  );

  const formatDuration = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
  };

  return (
    <div className={styles.panel} onKeyDown={handlePanelKeyDown}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <svg
            className={styles.headerIcon}
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6zm-2 16c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z" />
          </svg>
          <h2 className={styles.title}>Soundboard</h2>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close soundboard"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Controls */}
      <div className={styles.controls}>
        {/* Search */}
        <div className={styles.searchContainer}>
          <svg
            className={styles.searchIcon}
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
          </svg>
          <input
            type="text"
            placeholder="Search sounds..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={styles.searchInput}
          />
        </div>

        {/* Tabs */}
        <div className={styles.tabs}>
          <button
            className={`${styles.tab} ${!showFavoritesOnly ? styles.tabActive : ""}`}
            onClick={() => setShowFavoritesOnly(false)}
            type="button"
          >
            All ({sounds.length})
          </button>
          <button
            className={`${styles.tab} ${showFavoritesOnly ? styles.tabActive : ""}`}
            onClick={() => setShowFavoritesOnly(true)}
            type="button"
          >
            Favorites ({favorites.size})
          </button>
        </div>

        {/* Volume slider */}
        <div className={styles.volumeControl}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="currentColor"
            className={styles.volumeIcon}
          >
            <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
          </svg>
          <input
            type="range"
            min="0"
            max="100"
            value={previewVolume}
            onChange={(e) => setPreviewVolume(Number(e.target.value))}
            className={styles.volumeSlider}
          />
          <span className={styles.volumeValue}>{previewVolume}%</span>
        </div>

        {/* Upload button */}
        {canManage && (
          <button
            className={styles.uploadButton}
            onClick={() => setShowUploadModal(true)}
            disabled={uploading}
            type="button"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" />
            </svg>
            Add Sound
          </button>
        )}
      </div>

      {/* Error message */}
      {error && (
        <div className={styles.errorBanner}>
          <span>{error}</span>
          <button onClick={clearError} type="button">
            Dismiss
          </button>
        </div>
      )}

      {/* Sound Grid */}
      <div className={styles.soundGridWrapper}>
        <div
          ref={gridRef}
          className={styles.soundGrid}
          role="grid"
          aria-label="Sound buttons"
        >
          {loading && sounds.length === 0 ? (
            <div className={styles.loadingState}>
              <div className={styles.spinner} />
              <p>Loading sounds...</p>
            </div>
          ) : displaySounds.length === 0 ? (
            <div className={styles.emptyState}>
              <svg
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="currentColor"
                className={styles.emptyIcon}
              >
                <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
              </svg>
              <p>
                {showFavoritesOnly
                  ? "No favorite sounds yet"
                  : searchQuery
                    ? "No sounds match your search"
                    : "No sounds uploaded yet"}
              </p>
              {canManage && !searchQuery && !showFavoritesOnly && (
                <button
                  className={styles.addFirstButton}
                  onClick={() => setShowUploadModal(true)}
                  type="button"
                >
                  Add your first sound
                </button>
              )}
            </div>
          ) : (
            displaySounds.map((sound, index) => (
              <SoundButton
                key={sound.id}
                sound={sound}
                isFavorite={favorites.has(sound.id)}
                isPlaying={playingId === sound.id}
                canManage={canManage}
                onPlay={() => handlePlay(sound)}
                onFavorite={() => handleToggleFavorite(sound.id)}
                onDelete={() => handleDeleteRequest(sound)}
                onKeyDown={(e) => handleGridKeyDown(e, index, sound)}
                formatDuration={formatDuration}
              />
            ))
          )}
        </div>
      </div>

      {/* Upload Modal */}
      {showUploadModal && (
        <UploadSoundModal
          serverId={serverId}
          onClose={() => setShowUploadModal(false)}
          onUpload={uploadSound}
          uploading={uploading}
        />
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={soundToDelete !== null}
        title="Delete Sound"
        message={`Are you sure you want to delete "${soundToDelete?.name ?? ""}"? This action cannot be undone.`}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
      />
    </div>
  );
}

// Sound Button Component
interface SoundButtonProps {
  sound: ServerSoundWithUrl;
  isFavorite: boolean;
  isPlaying: boolean;
  canManage: boolean;
  onPlay: () => void;
  onFavorite: () => void;
  onDelete: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  formatDuration: (ms: number) => string;
}

function SoundButton({
  sound,
  isFavorite,
  isPlaying,
  canManage,
  onPlay,
  onFavorite,
  onDelete,
  onKeyDown,
  formatDuration,
}: SoundButtonProps) {
  return (
    <div
      className={`${styles.soundButton} ${isPlaying ? styles.soundPlaying : ""}`}
      role="gridcell"
    >
      <button
        className={styles.playButton}
        onClick={onPlay}
        onKeyDown={onKeyDown}
        type="button"
        title={`Play ${sound.name}. Press F to favorite, ${canManage ? "D to delete, " : ""}arrow keys to navigate.`}
        aria-label={`${sound.name}, ${formatDuration(sound.duration)}${isFavorite ? ", favorited" : ""}${isPlaying ? ", playing" : ""}`}
      >
        <div className={styles.soundInfo}>
          <span className={styles.soundName}>{sound.name}</span>
          <span className={styles.soundDuration}>
            {formatDuration(sound.duration)}
          </span>
        </div>
        {isPlaying && (
          <div className={styles.playingIndicator}>
            <span></span>
            <span></span>
            <span></span>
          </div>
        )}
      </button>
      <div className={styles.soundActions}>
        <button
          className={`${styles.actionButton} ${isFavorite ? styles.favorited : ""}`}
          onClick={onFavorite}
          type="button"
          title={isFavorite ? "Remove from favorites" : "Add to favorites"}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            {isFavorite ? (
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
            ) : (
              <path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z" />
            )}
          </svg>
        </button>
        {canManage && (
          <button
            className={styles.actionButton}
            onClick={onDelete}
            type="button"
            title="Delete sound"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

// Upload Modal Component
interface UploadSoundModalProps {
  serverId: string;
  onClose: () => void;
  onUpload: (serverId: string, file: File, name: string) => Promise<void>;
  uploading: boolean;
}

function UploadSoundModal({
  serverId,
  onClose,
  onUpload,
  uploading,
}: UploadSoundModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const modalId = useId();

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: true,
    autoFocus: true,
    restoreFocus: true,
  });

  const handleFileSelect = (selectedFile: File) => {
    // Validate file type
    const allowedTypes = [
      "audio/mpeg",
      "audio/wav",
      "audio/ogg",
      "audio/aac",
      "audio/mp4",
    ];
    if (!allowedTypes.includes(selectedFile.type)) {
      setError("Invalid file type. Please upload MP3, WAV, OGG, or AAC files.");
      return;
    }

    // Validate file size (5MB)
    if (selectedFile.size > 5 * 1024 * 1024) {
      setError("File too large. Maximum size is 5MB.");
      return;
    }

    setFile(selectedFile);
    setError(null);

    // Auto-fill name from filename
    if (!name) {
      const nameFromFile = selectedFile.name
        .replace(/\.[^/.]+$/, "")
        .slice(0, 64);
      setName(nameFromFile);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);

    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) {
      handleFileSelect(droppedFile);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!file || !name.trim()) {
      setError("Please select a file and enter a name.");
      return;
    }

    try {
      await onUpload(serverId, file, name.trim());
      onClose();
    } catch {
      // Error is handled by the store
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && !uploading) {
      onClose();
    }
  };

  return (
    <div
      className={styles.modalOverlay}
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${modalId}-title`}
      >
        <header className={styles.modalHeader}>
          <h3 id={`${modalId}-title`}>Upload Sound</h3>
          <button
            className={styles.closeButton}
            onClick={onClose}
            type="button"
            disabled={uploading}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </header>

        <form onSubmit={handleSubmit} className={styles.modalContent}>
          {/* Drop zone */}
          <div
            className={`${styles.dropZone} ${dragOver ? styles.dropZoneActive : ""} ${file ? styles.dropZoneHasFile : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            {file ? (
              <div className={styles.filePreview}>
                <svg
                  width="32"
                  height="32"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />
                </svg>
                <span>{file.name}</span>
                <span className={styles.fileSize}>
                  {(file.size / 1024).toFixed(1)} KB
                </span>
              </div>
            ) : (
              <>
                <svg
                  width="48"
                  height="48"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z" />
                </svg>
                <p>Drag & drop an audio file here</p>
                <p className={styles.dropZoneHint}>or click to browse</p>
              </>
            )}
            <input
              type="file"
              accept="audio/mpeg,audio/wav,audio/ogg,audio/aac,audio/mp4"
              onChange={(e) => {
                const selectedFile = e.target.files?.[0];
                if (selectedFile) handleFileSelect(selectedFile);
              }}
              className={styles.fileInput}
            />
          </div>

          {/* Name input */}
          <div className={styles.inputGroup}>
            <label htmlFor="sound-name">Sound Name</label>
            <input
              id="sound-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter sound name"
              maxLength={64}
              className={styles.textInput}
            />
          </div>

          {/* Error */}
          {error && <div className={styles.modalError}>{error}</div>}

          {/* Actions */}
          <div className={styles.modalActions}>
            <button
              type="button"
              onClick={onClose}
              className={styles.cancelButton}
              disabled={uploading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={styles.submitButton}
              disabled={uploading || !file || !name.trim()}
            >
              {uploading ? "Uploading..." : "Upload"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
