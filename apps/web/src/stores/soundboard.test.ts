// Soundboard store tests (F027)

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  useSoundboardStore,
  filterSounds,
  sortSoundsWithFavorites,
} from "./soundboard";
import type { ServerSoundWithUrl, SoundPlayedEvent } from "@commune/types";

// Mock WebSocket send function
const mockSend = vi.fn();

// Mock RPC client
const mockServerSoundsGet = vi.fn();
const mockServerSoundsFavoritesGet = vi.fn();
const mockSoundDelete = vi.fn();
const mockSoundPatch = vi.fn();
const mockSoundFavoritePost = vi.fn();
const mockSoundFavoriteDelete = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        servers: {
          [":serverId"]: {
            sounds: {
              $get: (args: unknown) => mockServerSoundsGet(args),
              favorites: {
                $get: (args: unknown) => mockServerSoundsFavoritesGet(args),
              },
            },
          },
        },
        sounds: {
          [":soundId"]: {
            $delete: (args: unknown) => mockSoundDelete(args),
            $patch: (args: unknown) => mockSoundPatch(args),
            favorite: {
              $post: (args: unknown) => mockSoundFavoritePost(args),
              $delete: (args: unknown) => mockSoundFavoriteDelete(args),
            },
          },
        },
      },
    },
  },
}));

// Mock auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: vi.fn(() => ({
      accessToken: "mock-token",
    })),
  },
}));

// Mock WebSocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: vi.fn(() => ({
      send: mockSend,
      connected: true,
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    })),
  },
}));

// Mock audio service
vi.mock("../services/audio", () => ({
  audioService: {
    playSoundboardSound: vi.fn(() => Promise.resolve()),
    stopAll: vi.fn(),
  },
}));

// Helper response factories
function mockOkResponse(body: unknown) {
  return {
    ok: true,
    json: () => Promise.resolve(body),
  };
}

function mockErrorResponse(message: string) {
  return {
    ok: false,
    json: () => Promise.resolve({ message }),
  };
}

// Sample test data
const mockSounds: ServerSoundWithUrl[] = [
  {
    id: "sound-1",
    serverId: "server-1",
    name: "Airhorn",
    filename: "airhorn.mp3",
    s3Key: "soundboard/server-1/sound-1_airhorn.mp3",
    duration: 2000,
    size: 50000,
    contentType: "audio/mpeg",
    uploaderId: "user-1",
    volume: 100,
    playCount: 50,
    createdAt: new Date("2024-01-01"),
    url: "https://cdn.example.com/soundboard/server-1/sound-1_airhorn.mp3",
    uploaderName: "TestUser",
  },
  {
    id: "sound-2",
    serverId: "server-1",
    name: "Drum Roll",
    filename: "drumroll.mp3",
    s3Key: "soundboard/server-1/sound-2_drumroll.mp3",
    duration: 5000,
    size: 100000,
    contentType: "audio/mpeg",
    uploaderId: "user-2",
    volume: 80,
    playCount: 25,
    createdAt: new Date("2024-01-02"),
    url: "https://cdn.example.com/soundboard/server-1/sound-2_drumroll.mp3",
    uploaderName: "AnotherUser",
  },
  {
    id: "sound-3",
    serverId: "server-1",
    name: "Applause",
    filename: "applause.mp3",
    s3Key: "soundboard/server-1/sound-3_applause.mp3",
    duration: 3000,
    size: 75000,
    contentType: "audio/mpeg",
    uploaderId: "user-1",
    volume: 90,
    playCount: 10,
    createdAt: new Date("2024-01-03"),
    url: "https://cdn.example.com/soundboard/server-1/sound-3_applause.mp3",
    uploaderName: "TestUser",
  },
];

describe("Soundboard Store", () => {
  beforeEach(() => {
    // Reset store to initial state
    useSoundboardStore.setState({
      sounds: new Map(),
      favorites: new Map(),
      loading: new Map(),
      uploading: false,
      error: null,
      searchQuery: "",
      previewVolume: 70,
      showPanel: new Map(),
      playingId: null,
    });

    // Reset all mocks
    vi.clearAllMocks();
    mockSend.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("should have empty sounds map", () => {
      const { sounds } = useSoundboardStore.getState();
      expect(sounds.size).toBe(0);
    });

    it("should have empty favorites map", () => {
      const { favorites } = useSoundboardStore.getState();
      expect(favorites.size).toBe(0);
    });

    it("should have default preview volume of 70", () => {
      const { previewVolume } = useSoundboardStore.getState();
      expect(previewVolume).toBe(70);
    });

    it("should have no playing sound", () => {
      const { playingId } = useSoundboardStore.getState();
      expect(playingId).toBeNull();
    });

    it("should not be uploading", () => {
      const { uploading } = useSoundboardStore.getState();
      expect(uploading).toBe(false);
    });
  });

  describe("fetchSounds", () => {
    it("should fetch sounds for a server", async () => {
      mockServerSoundsGet.mockResolvedValueOnce(
        mockOkResponse({ sounds: mockSounds }),
      );

      const { fetchSounds, getSoundsForServer } = useSoundboardStore.getState();
      await fetchSounds("server-1");

      const sounds = getSoundsForServer("server-1");
      expect(sounds).toHaveLength(3);
      expect(sounds[0]?.name).toBe("Airhorn");
    });

    it("should set loading state during fetch", async () => {
      mockServerSoundsGet.mockImplementation(
        () => new Promise((resolve) => setTimeout(resolve, 100)),
      );

      const { fetchSounds } = useSoundboardStore.getState();
      const fetchPromise = fetchSounds("server-1");

      // Check loading state immediately
      expect(useSoundboardStore.getState().loading.get("server-1")).toBe(true);

      // Wait for fetch to complete (or timeout)
      await Promise.race([fetchPromise, new Promise((r) => setTimeout(r, 50))]);
    });

    it("should handle fetch error", async () => {
      mockServerSoundsGet.mockResolvedValueOnce(
        mockErrorResponse("Server error"),
      );

      const { fetchSounds } = useSoundboardStore.getState();
      await fetchSounds("server-1");

      const { error } = useSoundboardStore.getState();
      expect(error).toBe("Server error");
    });
  });

  describe("fetchFavorites", () => {
    it("should fetch favorites for a server", async () => {
      mockServerSoundsFavoritesGet.mockResolvedValueOnce(
        mockOkResponse({ favoriteIds: ["sound-1", "sound-3"] }),
      );

      const { fetchFavorites, getFavoritesForServer } =
        useSoundboardStore.getState();
      await fetchFavorites("server-1");

      const favorites = getFavoritesForServer("server-1");
      expect(favorites.has("sound-1")).toBe(true);
      expect(favorites.has("sound-3")).toBe(true);
      expect(favorites.has("sound-2")).toBe(false);
    });
  });

  describe("panel visibility", () => {
    it("should toggle panel open", () => {
      const { togglePanel, isPanelOpen } = useSoundboardStore.getState();

      expect(isPanelOpen("server-1")).toBe(false);

      togglePanel("server-1");
      expect(useSoundboardStore.getState().isPanelOpen("server-1")).toBe(true);
    });

    it("should toggle panel closed", () => {
      // Set panel to open first
      useSoundboardStore.setState({
        showPanel: new Map([["server-1", true]]),
      });

      const { togglePanel, isPanelOpen } = useSoundboardStore.getState();

      expect(isPanelOpen("server-1")).toBe(true);

      togglePanel("server-1");
      expect(useSoundboardStore.getState().isPanelOpen("server-1")).toBe(false);
    });

    it("should close panel explicitly", () => {
      // Set panel to open first
      useSoundboardStore.setState({
        showPanel: new Map([["server-1", true]]),
      });

      const { closePanel, isPanelOpen } = useSoundboardStore.getState();

      expect(isPanelOpen("server-1")).toBe(true);

      closePanel("server-1");
      expect(useSoundboardStore.getState().isPanelOpen("server-1")).toBe(false);
    });

    it("should fetch sounds when opening panel for first time", async () => {
      mockServerSoundsGet.mockResolvedValueOnce(
        mockOkResponse({ sounds: mockSounds }),
      );
      mockServerSoundsFavoritesGet.mockResolvedValueOnce(
        mockOkResponse({ favoriteIds: [] }),
      );

      const { togglePanel } = useSoundboardStore.getState();
      togglePanel("server-1");

      // Wait for async operations
      await new Promise((r) => setTimeout(r, 10));

      expect(mockServerSoundsGet).toHaveBeenCalledTimes(1);
      expect(mockServerSoundsFavoritesGet).toHaveBeenCalledTimes(1);
    });
  });

  describe("UI state", () => {
    it("should set search query", () => {
      const { setSearchQuery } = useSoundboardStore.getState();

      setSearchQuery("airhorn");
      expect(useSoundboardStore.getState().searchQuery).toBe("airhorn");
    });

    it("should set preview volume", () => {
      const { setPreviewVolume } = useSoundboardStore.getState();

      setPreviewVolume(50);
      expect(useSoundboardStore.getState().previewVolume).toBe(50);
    });

    it("should clamp preview volume to 0-100 range", () => {
      const { setPreviewVolume } = useSoundboardStore.getState();

      setPreviewVolume(150);
      expect(useSoundboardStore.getState().previewVolume).toBe(100);

      setPreviewVolume(-50);
      expect(useSoundboardStore.getState().previewVolume).toBe(0);
    });

    it("should clear error", () => {
      useSoundboardStore.setState({ error: "Some error" });

      const { clearError } = useSoundboardStore.getState();
      clearError();

      expect(useSoundboardStore.getState().error).toBeNull();
    });
  });

  describe("playSound", () => {
    it("should send WebSocket event to broadcast sound", async () => {
      const { playSound } = useSoundboardStore.getState();

      const sound = mockSounds[0];
      if (!sound)
        throw new Error("Test setup error: mockSounds[0] is undefined");

      await playSound(sound, "channel-1");

      expect(mockSend).toHaveBeenCalledWith({
        type: "sound:play",
        channelId: "channel-1",
        soundId: "sound-1",
      });
    });

    it("should set error if not connected", async () => {
      // Mock disconnected state
      const { useWebSocketStore } = await import("./websocket");
      vi.mocked(useWebSocketStore.getState).mockReturnValueOnce({
        socket: null,
        connected: false,
        connecting: false,
        error: null,
        send: mockSend,
        connect: vi.fn(),
        disconnect: vi.fn(),
        addHandler: vi.fn(),
        removeHandler: vi.fn(),
      } as ReturnType<typeof useWebSocketStore.getState>);

      const { playSound } = useSoundboardStore.getState();

      const sound = mockSounds[0];
      if (!sound)
        throw new Error("Test setup error: mockSounds[0] is undefined");

      await playSound(sound, "channel-1");

      expect(useSoundboardStore.getState().error).toBe(
        "Not connected to server",
      );
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe("handleSoundPlayed", () => {
    it("should play sound locally when receiving sound:played event", async () => {
      const { audioService } = await import("../services/audio");
      const { handleSoundPlayed } = useSoundboardStore.getState();

      const event: SoundPlayedEvent = {
        type: "sound:played",
        channelId: "channel-1",
        serverId: "server-1",
        sound: {
          id: "sound-1",
          name: "Airhorn",
          url: "https://cdn.example.com/sound.mp3",
          volume: 100,
          duration: 2000,
        },
        playedBy: {
          userId: "user-1",
          username: "TestUser",
        },
      };

      handleSoundPlayed(event);

      expect(audioService.playSoundboardSound).toHaveBeenCalledWith(
        event.sound.url,
        expect.any(Number),
      );
    });

    it("should set playingId when handling sound:played event", () => {
      const { handleSoundPlayed } = useSoundboardStore.getState();

      const event: SoundPlayedEvent = {
        type: "sound:played",
        channelId: "channel-1",
        serverId: "server-1",
        sound: {
          id: "sound-1",
          name: "Airhorn",
          url: "https://cdn.example.com/sound.mp3",
          volume: 100,
          duration: 2000,
        },
        playedBy: {
          userId: "user-1",
          username: "TestUser",
        },
      };

      handleSoundPlayed(event);

      expect(useSoundboardStore.getState().playingId).toBe("sound-1");
    });

    it("should apply preview volume to playback", async () => {
      const { audioService } = await import("../services/audio");

      // Set preview volume to 50%
      useSoundboardStore.setState({ previewVolume: 50 });

      const { handleSoundPlayed } = useSoundboardStore.getState();

      const event: SoundPlayedEvent = {
        type: "sound:played",
        channelId: "channel-1",
        serverId: "server-1",
        sound: {
          id: "sound-1",
          name: "Airhorn",
          url: "https://cdn.example.com/sound.mp3",
          volume: 100, // Sound volume 100%
          duration: 2000,
        },
        playedBy: {
          userId: "user-1",
          username: "TestUser",
        },
      };

      handleSoundPlayed(event);

      // Should be called with (sound volume / 100) * (preview volume / 100)
      // = (100/100) * (50/100) = 0.5
      expect(audioService.playSoundboardSound).toHaveBeenCalledWith(
        event.sound.url,
        0.5,
      );
    });
  });

  describe("toggleFavorite", () => {
    it("should add sound to favorites (optimistic update)", async () => {
      mockSoundFavoritePost.mockResolvedValueOnce({ ok: true });

      const { toggleFavorite } = useSoundboardStore.getState();
      await toggleFavorite("sound-1", "server-1");

      const favorites = useSoundboardStore
        .getState()
        .getFavoritesForServer("server-1");
      expect(favorites.has("sound-1")).toBe(true);
    });

    it("should remove sound from favorites (optimistic update)", async () => {
      // Set initial favorite
      useSoundboardStore.setState({
        favorites: new Map([["server-1", new Set(["sound-1"])]]),
      });

      mockSoundFavoriteDelete.mockResolvedValueOnce({ ok: true });

      const { toggleFavorite } = useSoundboardStore.getState();
      await toggleFavorite("sound-1", "server-1");

      const favorites = useSoundboardStore
        .getState()
        .getFavoritesForServer("server-1");
      expect(favorites.has("sound-1")).toBe(false);
    });

    it("should revert on API failure", async () => {
      mockSoundFavoritePost.mockResolvedValueOnce(mockErrorResponse("Failed"));

      const { toggleFavorite } = useSoundboardStore.getState();

      // Try to add favorite - should be reverted
      await toggleFavorite("sound-1", "server-1");

      const favorites = useSoundboardStore
        .getState()
        .getFavoritesForServer("server-1");
      expect(favorites.has("sound-1")).toBe(false);
    });
  });

  describe("deleteSound", () => {
    it("should remove sound from store after successful delete", async () => {
      // Set initial sounds
      useSoundboardStore.setState({
        sounds: new Map([["server-1", [...mockSounds]]]),
      });

      mockSoundDelete.mockResolvedValueOnce({ ok: true });

      const { deleteSound } = useSoundboardStore.getState();
      await deleteSound("sound-1");

      const sounds = useSoundboardStore
        .getState()
        .getSoundsForServer("server-1");
      expect(sounds.find((s) => s.id === "sound-1")).toBeUndefined();
      expect(sounds).toHaveLength(2);
    });

    it("should set error on delete failure", async () => {
      useSoundboardStore.setState({
        sounds: new Map([["server-1", [...mockSounds]]]),
      });

      mockSoundDelete.mockResolvedValueOnce(mockErrorResponse("Delete failed"));

      const { deleteSound } = useSoundboardStore.getState();

      await expect(deleteSound("sound-1")).rejects.toThrow("Delete failed");
      expect(useSoundboardStore.getState().error).toBe("Delete failed");
    });
  });
});

describe("filterSounds", () => {
  it("should return all sounds when query is empty", () => {
    const result = filterSounds(mockSounds, "");
    expect(result).toHaveLength(3);
  });

  it("should filter sounds by name (case insensitive)", () => {
    const result = filterSounds(mockSounds, "air");
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("Airhorn");
  });

  it("should return empty array when no matches", () => {
    const result = filterSounds(mockSounds, "nonexistent");
    expect(result).toHaveLength(0);
  });

  it("should trim whitespace from query", () => {
    const result = filterSounds(mockSounds, "  drum  ");
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("Drum Roll");
  });
});

describe("sortSoundsWithFavorites", () => {
  it("should sort favorites first", () => {
    const favorites = new Set(["sound-3"]); // Applause is favorite
    const result = sortSoundsWithFavorites(mockSounds, favorites);

    expect(result[0]?.id).toBe("sound-3"); // Favorite first
  });

  it("should sort by play count within non-favorites", () => {
    const favorites = new Set<string>(); // No favorites
    const result = sortSoundsWithFavorites(mockSounds, favorites);

    // Should be sorted by playCount descending: 50, 25, 10
    expect(result[0]?.playCount).toBe(50);
    expect(result[1]?.playCount).toBe(25);
    expect(result[2]?.playCount).toBe(10);
  });

  it("should not mutate original array", () => {
    const favorites = new Set(["sound-2"]);
    const original = [...mockSounds];
    sortSoundsWithFavorites(mockSounds, favorites);

    expect(mockSounds).toEqual(original);
  });
});
