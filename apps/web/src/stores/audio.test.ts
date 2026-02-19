// Audio store tests (F018)

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useAudioStore } from "./audio";
import { getDefaultAudioPreferences } from "@commune/types";

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};

  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

Object.defineProperty(window, "localStorage", {
  value: localStorageMock,
});

// Mock presence store
vi.mock("./presence", () => ({
  usePresenceStore: {
    getState: vi.fn(() => ({ myStatus: "online" })),
  },
}));

// Mock audio service
vi.mock("../services/audio", () => ({
  audioService: {
    play: vi.fn(),
    playPreview: vi.fn(),
    preload: vi.fn(() => Promise.resolve()),
    setOptions: vi.fn(),
  },
}));

describe("Audio Store", () => {
  beforeEach(async () => {
    localStorageMock.clear();

    // Reset store to defaults
    const defaults = getDefaultAudioPreferences();
    useAudioStore.setState({
      preferences: defaults,
      isInitialized: false,
    });

    // Reset all mocks and restore original implementations
    vi.clearAllMocks();

    // Reset presence store mock to return 'online'
    const { usePresenceStore } = await import("./presence");
    vi.mocked(usePresenceStore.getState).mockReturnValue({
      myStatus: "online",
    } as ReturnType<typeof usePresenceStore.getState>);
  });

  afterEach(() => {
    localStorageMock.clear();
  });

  describe("initialization", () => {
    it("should start with default preferences", () => {
      const { preferences } = useAudioStore.getState();
      const defaults = getDefaultAudioPreferences();

      expect(preferences.masterEnabled).toBe(defaults.masterEnabled);
      expect(preferences.masterVolume).toBe(defaults.masterVolume);
      expect(preferences.respectDnd).toBe(defaults.respectDnd);
    });

    it("should not be initialized by default", () => {
      const { isInitialized } = useAudioStore.getState();
      expect(isInitialized).toBe(false);
    });

    it("should initialize when init is called", () => {
      const { init } = useAudioStore.getState();
      init();

      const { isInitialized } = useAudioStore.getState();
      expect(isInitialized).toBe(true);
    });
  });

  describe("master controls", () => {
    it("should set master enabled state", () => {
      const { setMasterEnabled } = useAudioStore.getState();

      setMasterEnabled(false);
      expect(useAudioStore.getState().preferences.masterEnabled).toBe(false);

      setMasterEnabled(true);
      expect(useAudioStore.getState().preferences.masterEnabled).toBe(true);
    });

    it("should set master volume", () => {
      const { setMasterVolume } = useAudioStore.getState();

      setMasterVolume(50);
      expect(useAudioStore.getState().preferences.masterVolume).toBe(50);

      setMasterVolume(100);
      expect(useAudioStore.getState().preferences.masterVolume).toBe(100);
    });

    it("should clamp master volume between 0 and 100", () => {
      const { setMasterVolume } = useAudioStore.getState();

      setMasterVolume(-10);
      expect(useAudioStore.getState().preferences.masterVolume).toBe(0);

      setMasterVolume(150);
      expect(useAudioStore.getState().preferences.masterVolume).toBe(100);
    });

    it("should set respectDnd", () => {
      const { setRespectDnd } = useAudioStore.getState();

      setRespectDnd(false);
      expect(useAudioStore.getState().preferences.respectDnd).toBe(false);

      setRespectDnd(true);
      expect(useAudioStore.getState().preferences.respectDnd).toBe(true);
    });
  });

  describe("individual sound controls", () => {
    it("should set sound enabled state", () => {
      const { setSoundEnabled } = useAudioStore.getState();

      setSoundEnabled("message:sent", false);
      expect(
        useAudioStore.getState().preferences.sounds["message:sent"].enabled,
      ).toBe(false);

      setSoundEnabled("message:sent", true);
      expect(
        useAudioStore.getState().preferences.sounds["message:sent"].enabled,
      ).toBe(true);
    });

    it("should set sound volume", () => {
      const { setSoundVolume } = useAudioStore.getState();

      setSoundVolume("mention:received", 80);
      expect(
        useAudioStore.getState().preferences.sounds["mention:received"].volume,
      ).toBe(80);
    });

    it("should clamp sound volume between 0 and 100", () => {
      const { setSoundVolume } = useAudioStore.getState();

      setSoundVolume("mention:received", -5);
      expect(
        useAudioStore.getState().preferences.sounds["mention:received"].volume,
      ).toBe(0);

      setSoundVolume("mention:received", 200);
      expect(
        useAudioStore.getState().preferences.sounds["mention:received"].volume,
      ).toBe(100);
    });
  });

  describe("reset to defaults", () => {
    it("should reset all preferences to defaults", () => {
      const { setMasterVolume, setSoundEnabled, resetToDefaults } =
        useAudioStore.getState();

      // Make some changes
      setMasterVolume(30);
      setSoundEnabled("message:sent", false);

      // Reset
      resetToDefaults();

      const { preferences } = useAudioStore.getState();
      const defaults = getDefaultAudioPreferences();

      expect(preferences.masterVolume).toBe(defaults.masterVolume);
      expect(preferences.sounds["message:sent"].enabled).toBe(
        defaults.sounds["message:sent"].enabled,
      );
    });
  });

  describe("playSound", () => {
    it("should not play when master is disabled", async () => {
      const { audioService } = await import("../services/audio");
      const store = useAudioStore.getState();

      store.setMasterEnabled(false);
      await store.playSound("message:sent");

      expect(audioService.play).not.toHaveBeenCalled();
    });

    it("should not play when sound is individually disabled", async () => {
      const { audioService } = await import("../services/audio");
      const store = useAudioStore.getState();

      store.setSoundEnabled("message:sent", false);
      await store.playSound("message:sent");

      expect(audioService.play).not.toHaveBeenCalled();
    });

    it("should not play when DND is active and respectDnd is true", async () => {
      const { usePresenceStore } = await import("./presence");
      const { audioService } = await import("../services/audio");
      const store = useAudioStore.getState();

      // Mock DND status
      vi.mocked(usePresenceStore.getState).mockReturnValue({
        myStatus: "dnd",
      } as ReturnType<typeof usePresenceStore.getState>);

      await store.playSound("message:sent");

      expect(audioService.play).not.toHaveBeenCalled();
    });

    it("should play when all conditions are met", async () => {
      const { audioService } = await import("../services/audio");
      const store = useAudioStore.getState();

      // Ensure sound is enabled in preferences
      expect(store.preferences.masterEnabled).toBe(true);
      expect(store.preferences.sounds["message:sent"].enabled).toBe(true);

      await store.playSound("message:sent");

      expect(audioService.play).toHaveBeenCalledWith(
        "message:sent",
        expect.any(Number),
      );
    });

    it("should calculate correct volume (master * sound)", async () => {
      const { audioService } = await import("../services/audio");
      const store = useAudioStore.getState();

      store.setMasterVolume(50); // 50%
      store.setSoundVolume("message:sent", 80); // 80%

      await store.playSound("message:sent");

      // Expected: 0.5 * 0.8 = 0.4
      expect(audioService.play).toHaveBeenCalledWith("message:sent", 0.4);
    });
  });

  describe("previewSound", () => {
    it("should use playPreview method", async () => {
      const { audioService } = await import("../services/audio");
      const { previewSound } = useAudioStore.getState();

      await previewSound("message:sent");

      expect(audioService.playPreview).toHaveBeenCalledWith(
        "message:sent",
        expect.any(Number),
      );
    });

    it("should calculate correct preview volume", async () => {
      const { audioService } = await import("../services/audio");
      const { setMasterVolume, setSoundVolume, previewSound } =
        useAudioStore.getState();

      setMasterVolume(70);
      setSoundVolume("voice:join", 60);

      await previewSound("voice:join");

      // Expected: 0.7 * 0.6 = 0.42
      expect(audioService.playPreview).toHaveBeenCalledWith("voice:join", 0.42);
    });
  });
});
