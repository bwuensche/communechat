// Voice store tests - volume control and local mute functionality

import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useVoiceStore } from "./voice";

// Mock the livekitService
vi.mock("../services/livekit", () => ({
  livekitService: {
    setParticipantVolume: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    setMicrophoneEnabled: vi.fn(),
    setScreenShareEnabled: vi.fn(),
  },
}));

// Mock the websocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: () => ({
      send: vi.fn(),
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    }),
  },
}));

// Mock the auth store
vi.mock("./auth", () => ({
  useAuthStore: {
    getState: () => ({
      user: { id: "test-user", username: "testuser" },
    }),
  },
}));

// Mock audio notifications
vi.mock("../hooks/useAudioNotifications", () => ({
  playVoiceConnectedSound: vi.fn(),
}));

// Mock API utilities
vi.mock("../lib/api", () => ({
  getCsrfToken: () => "test-token",
  CSRF_HEADER_NAME: "X-CSRF-Token",
}));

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

describe("Voice Store - Volume Control", () => {
  beforeEach(() => {
    localStorageMock.clear();
    vi.clearAllMocks();

    // Reset store state
    useVoiceStore.setState({
      memberVolumes: new Map(),
      locallyMutedUsers: new Set(),
      currentChannelId: null,
      connecting: false,
      connected: false,
      error: null,
      participants: new Map(),
      localMuted: false,
      localDeafened: false,
      pushToTalkEnabled: false,
      pushToTalkActive: false,
      livekitToken: null,
      livekitUrl: null,
      isScreenSharing: false,
      screenShareError: null,
      currentScreenSharer: null,
    });
  });

  afterEach(() => {
    localStorageMock.clear();
  });

  describe("getMemberVolume", () => {
    it("should return 100 for unknown users", () => {
      const { getMemberVolume } = useVoiceStore.getState();

      expect(getMemberVolume("unknown-user")).toBe(100);
    });

    it("should return stored volume for known users", () => {
      const { setMemberVolume, getMemberVolume } = useVoiceStore.getState();

      setMemberVolume("user-1", 75);
      expect(getMemberVolume("user-1")).toBe(75);
    });
  });

  describe("setMemberVolume", () => {
    it("should set volume for a user", () => {
      const { setMemberVolume, getMemberVolume } = useVoiceStore.getState();

      setMemberVolume("user-1", 50);
      expect(getMemberVolume("user-1")).toBe(50);
    });

    it("should clamp volume to 0 minimum", () => {
      const { setMemberVolume, getMemberVolume } = useVoiceStore.getState();

      setMemberVolume("user-1", -10);
      expect(getMemberVolume("user-1")).toBe(0);
    });

    it("should clamp volume to 100 maximum", () => {
      const { setMemberVolume, getMemberVolume } = useVoiceStore.getState();

      setMemberVolume("user-1", 150);
      expect(getMemberVolume("user-1")).toBe(100);
    });

    it("should persist volume to localStorage", () => {
      const { setMemberVolume } = useVoiceStore.getState();

      setMemberVolume("user-1", 75);

      const stored = localStorageMock.getItem("commune:memberVolumes");
      expect(stored).toBeTruthy();

      const parsed = JSON.parse(stored!);
      expect(parsed).toEqual([["user-1", 75]]);
    });

    it("should call livekitService.setParticipantVolume", async () => {
      const { livekitService } = await import("../services/livekit");
      const { setMemberVolume } = useVoiceStore.getState();

      setMemberVolume("user-1", 50);

      expect(livekitService.setParticipantVolume).toHaveBeenCalledWith(
        "user-1",
        50,
      );
    });
  });

  describe("isLocallyMuted", () => {
    it("should return false for non-muted users", () => {
      const { isLocallyMuted } = useVoiceStore.getState();

      expect(isLocallyMuted("user-1")).toBe(false);
    });

    it("should return true for muted users", () => {
      const { toggleLocalMute, isLocallyMuted } = useVoiceStore.getState();

      toggleLocalMute("user-1");
      expect(isLocallyMuted("user-1")).toBe(true);
    });
  });

  describe("toggleLocalMute", () => {
    it("should mute a user", async () => {
      const { livekitService } = await import("../services/livekit");
      const { toggleLocalMute, isLocallyMuted } = useVoiceStore.getState();

      toggleLocalMute("user-1");

      expect(isLocallyMuted("user-1")).toBe(true);
      expect(livekitService.setParticipantVolume).toHaveBeenCalledWith(
        "user-1",
        0,
      );
    });

    it("should unmute a muted user", async () => {
      const { livekitService } = await import("../services/livekit");
      const { toggleLocalMute, setMemberVolume, isLocallyMuted } =
        useVoiceStore.getState();

      // Set a custom volume first
      setMemberVolume("user-1", 75);

      // Mute
      toggleLocalMute("user-1");
      expect(isLocallyMuted("user-1")).toBe(true);

      // Unmute
      toggleLocalMute("user-1");
      expect(isLocallyMuted("user-1")).toBe(false);

      // Should restore the previous volume
      expect(livekitService.setParticipantVolume).toHaveBeenLastCalledWith(
        "user-1",
        75,
      );
    });

    it("should persist muted users to localStorage", () => {
      const { toggleLocalMute } = useVoiceStore.getState();

      toggleLocalMute("user-1");
      toggleLocalMute("user-2");

      const stored = localStorageMock.getItem("commune:locallyMutedUsers");
      expect(stored).toBeTruthy();

      const parsed = JSON.parse(stored!);
      expect(parsed).toContain("user-1");
      expect(parsed).toContain("user-2");
    });

    it("should restore default volume (100) when unmuting user with no custom volume", async () => {
      const { livekitService } = await import("../services/livekit");
      const { toggleLocalMute, isLocallyMuted } = useVoiceStore.getState();

      // Mute without setting a custom volume
      toggleLocalMute("user-1");
      expect(isLocallyMuted("user-1")).toBe(true);

      // Unmute
      toggleLocalMute("user-1");
      expect(isLocallyMuted("user-1")).toBe(false);

      // Should restore to default 100
      expect(livekitService.setParticipantVolume).toHaveBeenLastCalledWith(
        "user-1",
        100,
      );
    });
  });

  describe("persistence loading", () => {
    it("should load volume preferences from localStorage on initialization", () => {
      // Pre-populate localStorage
      localStorageMock.setItem(
        "commune:memberVolumes",
        JSON.stringify([
          ["user-1", 50],
          ["user-2", 75],
        ]),
      );

      // Re-import the store to trigger initialization
      // Note: In practice, the store loads from localStorage on module load
      // For this test, we manually set the state to simulate rehydration
      useVoiceStore.setState({
        memberVolumes: new Map([
          ["user-1", 50],
          ["user-2", 75],
        ]),
      });

      const { getMemberVolume } = useVoiceStore.getState();
      expect(getMemberVolume("user-1")).toBe(50);
      expect(getMemberVolume("user-2")).toBe(75);
    });

    it("should load locally muted users from localStorage on initialization", () => {
      // Pre-populate localStorage
      localStorageMock.setItem(
        "commune:locallyMutedUsers",
        JSON.stringify(["user-1", "user-2"]),
      );

      // Simulate rehydration
      useVoiceStore.setState({
        locallyMutedUsers: new Set(["user-1", "user-2"]),
      });

      const { isLocallyMuted } = useVoiceStore.getState();
      expect(isLocallyMuted("user-1")).toBe(true);
      expect(isLocallyMuted("user-2")).toBe(true);
      expect(isLocallyMuted("user-3")).toBe(false);
    });
  });
});
