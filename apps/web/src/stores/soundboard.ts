// Soundboard state management (F027)

import { create } from "zustand";
import type { ServerSoundWithUrl, SoundPlayedEvent } from "@commune/types";
import { audioService } from "../services/audio";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";
import { useWebSocketStore } from "./websocket";

interface SoundboardState {
  // Data
  sounds: Map<string, ServerSoundWithUrl[]>; // keyed by serverId
  favorites: Map<string, Set<string>>; // keyed by serverId, contains soundIds

  // UI state
  loading: Map<string, boolean>; // keyed by serverId
  uploading: boolean;
  error: string | null;
  searchQuery: string;
  previewVolume: number;
  showPanel: Map<string, boolean>; // keyed by serverId - panel visibility

  // Currently playing sound
  playingId: string | null;

  // Actions - Data fetching
  fetchSounds: (serverId: string) => Promise<void>;
  fetchFavorites: (serverId: string) => Promise<void>;

  // Actions - Sound management
  uploadSound: (serverId: string, file: File, name: string) => Promise<void>;
  deleteSound: (soundId: string) => Promise<void>;
  updateSound: (
    soundId: string,
    updates: { name?: string; volume?: number },
  ) => Promise<void>;

  // Actions - Playback
  playSound: (sound: ServerSoundWithUrl, channelId: string) => Promise<void>;
  handleSoundPlayed: (event: SoundPlayedEvent) => void;
  stopSound: () => void;

  // Actions - Favorites
  toggleFavorite: (soundId: string, serverId: string) => Promise<void>;

  // Actions - UI
  setSearchQuery: (query: string) => void;
  setPreviewVolume: (volume: number) => void;
  clearError: () => void;
  togglePanel: (serverId: string) => void;
  closePanel: (serverId: string) => void;

  // Getters
  getSoundsForServer: (serverId: string) => ServerSoundWithUrl[];
  getFavoritesForServer: (serverId: string) => Set<string>;
  isLoading: (serverId: string) => boolean;
  isPanelOpen: (serverId: string) => boolean;
}

export const useSoundboardStore = create<SoundboardState>((set, get) => ({
  sounds: new Map(),
  favorites: new Map(),
  loading: new Map(),
  uploading: false,
  error: null,
  searchQuery: "",
  previewVolume: 70,
  showPanel: new Map(),
  playingId: null,

  fetchSounds: async (serverId: string) => {
    // Set loading state
    set((state) => ({
      loading: new Map(state.loading).set(serverId, true),
      error: null,
    }));

    try {
      const response = await fetch(`/api/v1/servers/${serverId}/sounds`, {
        credentials: "include",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch sounds");
      }

      const data = await response.json();

      set((state) => {
        const newSounds = new Map(state.sounds);
        newSounds.set(serverId, data.sounds);
        const newLoading = new Map(state.loading);
        newLoading.set(serverId, false);
        return { sounds: newSounds, loading: newLoading };
      });
    } catch (err) {
      set((state) => {
        const newLoading = new Map(state.loading);
        newLoading.set(serverId, false);
        return {
          loading: newLoading,
          error: err instanceof Error ? err.message : "Failed to fetch sounds",
        };
      });
    }
  },

  fetchFavorites: async (serverId: string) => {
    try {
      const response = await fetch(
        `/api/v1/servers/${serverId}/sounds/favorites`,
        {
          credentials: "include",
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to fetch favorites");
      }

      const data = await response.json();

      set((state) => {
        const newFavorites = new Map(state.favorites);
        newFavorites.set(serverId, new Set(data.favoriteIds));
        return { favorites: newFavorites };
      });
    } catch (err) {
      console.error("Failed to fetch favorites:", err);
    }
  },

  uploadSound: async (serverId: string, file: File, name: string) => {
    set({ uploading: true, error: null });

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("name", name);

      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/servers/${serverId}/sounds`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        body: formData,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to upload sound");
      }

      const data = await response.json();

      // Add the new sound to the store
      set((state) => {
        const newSounds = new Map(state.sounds);
        const serverSounds = newSounds.get(serverId) || [];
        newSounds.set(serverId, [data.sound, ...serverSounds]);
        return { sounds: newSounds, uploading: false };
      });
    } catch (err) {
      set({
        uploading: false,
        error: err instanceof Error ? err.message : "Failed to upload sound",
      });
      throw err;
    }
  },

  deleteSound: async (soundId: string) => {
    set({ error: null });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/sounds/${soundId}`, {
        method: "DELETE",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to delete sound");
      }

      // Remove the sound from the store
      set((state) => {
        const newSounds = new Map(state.sounds);
        for (const [serverId, serverSounds] of newSounds) {
          newSounds.set(
            serverId,
            serverSounds.filter((s) => s.id !== soundId),
          );
        }
        return { sounds: newSounds };
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to delete sound",
      });
      throw err;
    }
  },

  updateSound: async (
    soundId: string,
    updates: { name?: string; volume?: number },
  ) => {
    set({ error: null });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/sounds/${soundId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(updates),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update sound");
      }

      const data = await response.json();

      // Update the sound in the store
      set((state) => {
        const newSounds = new Map(state.sounds);
        for (const [serverId, serverSounds] of newSounds) {
          const index = serverSounds.findIndex((s) => s.id === soundId);
          if (index !== -1) {
            const updated = [...serverSounds];
            updated[index] = data.sound;
            newSounds.set(serverId, updated);
          }
        }
        return { sounds: newSounds };
      });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to update sound",
      });
      throw err;
    }
  },

  playSound: async (sound: ServerSoundWithUrl, channelId: string) => {
    // Send WebSocket event to broadcast sound to channel
    const { send, connected } = useWebSocketStore.getState();

    if (!connected) {
      set({ error: "Not connected to server" });
      return;
    }

    // Send sound:play event - server will broadcast to all channel members
    // We'll receive sound:played back and play the sound then
    send({
      type: "sound:play",
      channelId,
      soundId: sound.id,
    });
  },

  handleSoundPlayed: (event: SoundPlayedEvent) => {
    const { previewVolume, playingId } = get();

    // Stop current sound if playing
    if (playingId) {
      audioService.stopAll();
    }

    set({ playingId: event.sound.id });

    // Calculate effective volume
    const effectiveVolume = (event.sound.volume / 100) * (previewVolume / 100);

    // Play the sound locally
    audioService
      .playSoundboardSound(event.sound.url, effectiveVolume)
      .then(() => {
        set({ playingId: null });
      })
      .catch((err) => {
        set({ playingId: null });
        console.error("Failed to play sound:", err);
      });
  },

  stopSound: () => {
    audioService.stopAll();
    set({ playingId: null });
  },

  toggleFavorite: async (soundId: string, serverId: string) => {
    const { favorites } = get();
    const serverFavorites = favorites.get(serverId) || new Set();
    const isFavorite = serverFavorites.has(soundId);

    // Optimistic update
    set((state) => {
      const newFavorites = new Map(state.favorites);
      const updated = new Set(serverFavorites);
      if (isFavorite) {
        updated.delete(soundId);
      } else {
        updated.add(soundId);
      }
      newFavorites.set(serverId, updated);
      return { favorites: newFavorites };
    });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/sounds/${soundId}/favorite`, {
        method: isFavorite ? "DELETE" : "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        // Revert on failure
        set((state) => {
          const newFavorites = new Map(state.favorites);
          newFavorites.set(serverId, serverFavorites);
          return { favorites: newFavorites };
        });

        const error = await response.json();
        throw new Error(error.message || "Failed to update favorite");
      }
    } catch (err) {
      console.error("Failed to toggle favorite:", err);
    }
  },

  setSearchQuery: (query: string) => {
    set({ searchQuery: query });
  },

  setPreviewVolume: (volume: number) => {
    set({ previewVolume: Math.max(0, Math.min(100, volume)) });
  },

  clearError: () => {
    set({ error: null });
  },

  togglePanel: (serverId: string) => {
    set((state) => {
      const newShowPanel = new Map(state.showPanel);
      const isCurrentlyOpen = newShowPanel.get(serverId) || false;
      newShowPanel.set(serverId, !isCurrentlyOpen);
      return { showPanel: newShowPanel };
    });
    // If opening panel, fetch sounds and favorites
    const isNowOpen = get().showPanel.get(serverId);
    if (isNowOpen) {
      const hasSounds = get().sounds.has(serverId);
      if (!hasSounds) {
        get().fetchSounds(serverId);
        get().fetchFavorites(serverId);
      }
    }
  },

  closePanel: (serverId: string) => {
    set((state) => {
      const newShowPanel = new Map(state.showPanel);
      newShowPanel.set(serverId, false);
      return { showPanel: newShowPanel };
    });
  },

  getSoundsForServer: (serverId: string) => {
    return get().sounds.get(serverId) || [];
  },

  getFavoritesForServer: (serverId: string) => {
    return get().favorites.get(serverId) || new Set();
  },

  isLoading: (serverId: string) => {
    return get().loading.get(serverId) || false;
  },

  isPanelOpen: (serverId: string) => {
    return get().showPanel.get(serverId) || false;
  },
}));

/**
 * Filter sounds by search query
 */
export function filterSounds(
  sounds: ServerSoundWithUrl[],
  query: string,
): ServerSoundWithUrl[] {
  if (!query.trim()) return sounds;

  const lowerQuery = query.toLowerCase().trim();
  return sounds.filter((sound) =>
    sound.name.toLowerCase().includes(lowerQuery),
  );
}

/**
 * Sort sounds with favorites first
 */
export function sortSoundsWithFavorites(
  sounds: ServerSoundWithUrl[],
  favorites: Set<string>,
): ServerSoundWithUrl[] {
  return [...sounds].sort((a, b) => {
    const aFav = favorites.has(a.id) ? 0 : 1;
    const bFav = favorites.has(b.id) ? 0 : 1;
    if (aFav !== bFav) return aFav - bFav;
    return b.playCount - a.playCount; // Then by play count
  });
}

/**
 * Setup WebSocket event handlers for soundboard broadcasting
 */
export function setupSoundboardHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();

  const handleSoundPlayed = (data: unknown) => {
    const event = data as SoundPlayedEvent;
    if (event.type === "sound:played") {
      useSoundboardStore.getState().handleSoundPlayed(event);
    }
  };

  addHandler("sound:played", handleSoundPlayed);

  // Return cleanup function
  return () => {
    removeHandler("sound:played", handleSoundPlayed);
  };
}
