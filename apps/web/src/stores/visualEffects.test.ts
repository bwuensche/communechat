// Visual Effects store tests (F028)

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  useVisualEffectsStore,
  getEffectMetadata,
  EFFECT_TYPES,
} from "./visualEffects";
import type { VisualEffect } from "@commune/types";

// Node.js 25+ has a built-in localStorage without setItem, which breaks
// Zustand's persist middleware. Mock persist as a passthrough.
vi.mock("zustand/middleware", async (importOriginal) => {
  const actual = await importOriginal<typeof import("zustand/middleware")>();
  return {
    ...actual,
    persist: (fn: (...args: never[]) => unknown) => fn,
  };
});

// Mock the websocket store
vi.mock("./websocket", () => ({
  useWebSocketStore: {
    getState: vi.fn(() => ({
      send: vi.fn(),
      connected: true,
      addHandler: vi.fn(),
      removeHandler: vi.fn(),
    })),
  },
}));

// Mock the audio service
vi.mock("../services/audio", () => ({
  audioService: {
    playSoundboardSound: vi.fn().mockResolvedValue(undefined),
  },
}));

describe("useVisualEffectsStore", () => {
  beforeEach(() => {
    // Reset store to initial state using setState
    useVisualEffectsStore.setState({
      effectsEnabled: true,
      soundEnabled: true,
      effectVolume: 70,
      activeEffects: [],
      lastTriggered: 0,
      error: null,
      panelOpen: new Map(),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("should have effects enabled by default", () => {
      const { effectsEnabled } = useVisualEffectsStore.getState();
      expect(effectsEnabled).toBe(true);
    });

    it("should have sound enabled by default", () => {
      const { soundEnabled } = useVisualEffectsStore.getState();
      expect(soundEnabled).toBe(true);
    });

    it("should have default volume of 70", () => {
      const { effectVolume } = useVisualEffectsStore.getState();
      expect(effectVolume).toBe(70);
    });

    it("should have empty active effects", () => {
      const { activeEffects } = useVisualEffectsStore.getState();
      expect(activeEffects).toHaveLength(0);
    });
  });

  describe("panel actions", () => {
    const testServerId = "test-server-123";

    it("should toggle panel open and closed", () => {
      expect(useVisualEffectsStore.getState().isPanelOpen(testServerId)).toBe(
        false,
      );

      useVisualEffectsStore.getState().togglePanel(testServerId);
      expect(useVisualEffectsStore.getState().isPanelOpen(testServerId)).toBe(
        true,
      );

      useVisualEffectsStore.getState().togglePanel(testServerId);
      expect(useVisualEffectsStore.getState().isPanelOpen(testServerId)).toBe(
        false,
      );
    });

    it("should close panel", () => {
      useVisualEffectsStore.getState().togglePanel(testServerId);
      expect(useVisualEffectsStore.getState().isPanelOpen(testServerId)).toBe(
        true,
      );

      useVisualEffectsStore.getState().closePanel(testServerId);
      expect(useVisualEffectsStore.getState().isPanelOpen(testServerId)).toBe(
        false,
      );
    });

    it("should handle multiple servers independently", () => {
      const serverId1 = "server-1";
      const serverId2 = "server-2";

      useVisualEffectsStore.getState().togglePanel(serverId1);
      expect(useVisualEffectsStore.getState().isPanelOpen(serverId1)).toBe(
        true,
      );
      expect(useVisualEffectsStore.getState().isPanelOpen(serverId2)).toBe(
        false,
      );

      useVisualEffectsStore.getState().togglePanel(serverId2);
      expect(useVisualEffectsStore.getState().isPanelOpen(serverId1)).toBe(
        true,
      );
      expect(useVisualEffectsStore.getState().isPanelOpen(serverId2)).toBe(
        true,
      );
    });
  });

  describe("settings actions", () => {
    it("should enable/disable effects", () => {
      useVisualEffectsStore.getState().setEffectsEnabled(false);
      expect(useVisualEffectsStore.getState().effectsEnabled).toBe(false);

      useVisualEffectsStore.getState().setEffectsEnabled(true);
      expect(useVisualEffectsStore.getState().effectsEnabled).toBe(true);
    });

    it("should clear active effects when disabling", () => {
      // Add an effect
      const effect: VisualEffect = {
        id: "effect-1",
        type: "fireworks",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-1", username: "TestUser" },
        startedAt: Date.now(),
        duration: 4000,
      };
      useVisualEffectsStore.getState().playEffect(effect);
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(1);

      // Disable effects
      useVisualEffectsStore.getState().setEffectsEnabled(false);
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(0);
    });

    it("should enable/disable sound", () => {
      useVisualEffectsStore.getState().setSoundEnabled(false);
      expect(useVisualEffectsStore.getState().soundEnabled).toBe(false);

      useVisualEffectsStore.getState().setSoundEnabled(true);
      expect(useVisualEffectsStore.getState().soundEnabled).toBe(true);
    });

    it("should set volume within bounds", () => {
      useVisualEffectsStore.getState().setEffectVolume(50);
      expect(useVisualEffectsStore.getState().effectVolume).toBe(50);

      // Test bounds
      useVisualEffectsStore.getState().setEffectVolume(-10);
      expect(useVisualEffectsStore.getState().effectVolume).toBe(0);

      useVisualEffectsStore.getState().setEffectVolume(150);
      expect(useVisualEffectsStore.getState().effectVolume).toBe(100);
    });
  });

  describe("cooldown", () => {
    it("should report not on cooldown initially", () => {
      expect(useVisualEffectsStore.getState().isOnCooldown()).toBe(false);
    });

    it("should report on cooldown after triggering", () => {
      // Manually set lastTriggered to now
      useVisualEffectsStore.setState({ lastTriggered: Date.now() });

      expect(useVisualEffectsStore.getState().isOnCooldown()).toBe(true);
    });

    it("should calculate remaining cooldown correctly", () => {
      // Set lastTriggered to 2 seconds ago
      const twoSecondsAgo = Date.now() - 2000;
      useVisualEffectsStore.setState({ lastTriggered: twoSecondsAgo });

      const remaining = useVisualEffectsStore.getState().getCooldownRemaining();
      // Should be approximately 3 seconds remaining (5s cooldown - 2s elapsed)
      expect(remaining).toBeGreaterThan(2500);
      expect(remaining).toBeLessThan(3500);
    });

    it("should return 0 when cooldown has expired", () => {
      // Set lastTriggered to 10 seconds ago (past cooldown)
      const tenSecondsAgo = Date.now() - 10000;
      useVisualEffectsStore.setState({ lastTriggered: tenSecondsAgo });

      expect(useVisualEffectsStore.getState().getCooldownRemaining()).toBe(0);
    });
  });

  describe("effect playback", () => {
    it("should add effect to active effects", () => {
      const effect: VisualEffect = {
        id: "effect-1",
        type: "hearts",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-1", username: "TestUser" },
        startedAt: Date.now(),
        duration: 3000,
      };

      useVisualEffectsStore.getState().playEffect(effect);
      expect(useVisualEffectsStore.getState().activeEffects).toContainEqual(
        effect,
      );
    });

    it("should not play effect when effects are disabled", () => {
      useVisualEffectsStore.getState().setEffectsEnabled(false);

      const effect: VisualEffect = {
        id: "effect-1",
        type: "confetti",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-1", username: "TestUser" },
        startedAt: Date.now(),
        duration: 4000,
      };

      useVisualEffectsStore.getState().playEffect(effect);
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(0);
    });

    it("should remove effect by id", () => {
      const effect1: VisualEffect = {
        id: "effect-1",
        type: "sparkles",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-1", username: "TestUser" },
        startedAt: Date.now(),
        duration: 3000,
      };

      const effect2: VisualEffect = {
        id: "effect-2",
        type: "thumbsUp",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-2", username: "TestUser2" },
        startedAt: Date.now(),
        duration: 3000,
      };

      useVisualEffectsStore.getState().playEffect(effect1);
      useVisualEffectsStore.getState().playEffect(effect2);
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(2);

      useVisualEffectsStore.getState().removeEffect("effect-1");
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(1);
      expect(useVisualEffectsStore.getState().activeEffects[0]?.id).toBe(
        "effect-2",
      );
    });

    it("should clear all effects", () => {
      const effect1: VisualEffect = {
        id: "effect-1",
        type: "fireworks",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-1", username: "TestUser" },
        startedAt: Date.now(),
        duration: 4000,
      };

      const effect2: VisualEffect = {
        id: "effect-2",
        type: "hearts",
        channelId: "channel-1",
        serverId: "server-1",
        triggeredBy: { userId: "user-2", username: "TestUser2" },
        startedAt: Date.now(),
        duration: 3000,
      };

      useVisualEffectsStore.getState().playEffect(effect1);
      useVisualEffectsStore.getState().playEffect(effect2);
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(2);

      useVisualEffectsStore.getState().clearAllEffects();
      expect(useVisualEffectsStore.getState().activeEffects).toHaveLength(0);
    });
  });

  describe("error handling", () => {
    it("should set error when effects are disabled", async () => {
      useVisualEffectsStore.getState().setEffectsEnabled(false);

      await useVisualEffectsStore
        .getState()
        .triggerEffect("fireworks", "channel-1", "server-1");

      expect(useVisualEffectsStore.getState().error).toBe(
        "Visual effects are disabled",
      );
    });

    it("should set error when on cooldown", async () => {
      // Set recently triggered
      useVisualEffectsStore.setState({ lastTriggered: Date.now() });

      await useVisualEffectsStore
        .getState()
        .triggerEffect("hearts", "channel-1", "server-1");

      expect(useVisualEffectsStore.getState().error).toBe(
        "Please wait before sending another effect",
      );
    });

    it("should clear error", () => {
      useVisualEffectsStore.setState({ error: "Test error" });
      expect(useVisualEffectsStore.getState().error).toBe("Test error");

      useVisualEffectsStore.getState().clearError();
      expect(useVisualEffectsStore.getState().error).toBeNull();
    });
  });
});

describe("getEffectMetadata", () => {
  it("should return correct metadata for fireworks", () => {
    const metadata = getEffectMetadata("fireworks");
    expect(metadata.label).toBe("Fireworks");
    expect(metadata.emoji).toBe("🎆");
    expect(metadata.duration).toBe(4000);
  });

  it("should return correct metadata for hearts", () => {
    const metadata = getEffectMetadata("hearts");
    expect(metadata.label).toBe("Hearts");
    expect(metadata.emoji).toBe("❤️");
    expect(metadata.duration).toBe(3000);
  });

  it("should return correct metadata for spaghetti monster", () => {
    const metadata = getEffectMetadata("spaghettiMonster");
    expect(metadata.label).toBe("Spaghetti Monster");
    expect(metadata.emoji).toBe("🍝");
    expect(metadata.duration).toBe(5000);
  });
});

describe("EFFECT_TYPES", () => {
  it("should contain all eight effect types", () => {
    expect(EFFECT_TYPES).toHaveLength(8);
    expect(EFFECT_TYPES).toContain("fireworks");
    expect(EFFECT_TYPES).toContain("hearts");
    expect(EFFECT_TYPES).toContain("thumbsUp");
    expect(EFFECT_TYPES).toContain("confetti");
    expect(EFFECT_TYPES).toContain("spaghettiMonster");
    expect(EFFECT_TYPES).toContain("sparkles");
    expect(EFFECT_TYPES).toContain("whaleAndPetunias");
    expect(EFFECT_TYPES).toContain("timeToPause");
  });
});
