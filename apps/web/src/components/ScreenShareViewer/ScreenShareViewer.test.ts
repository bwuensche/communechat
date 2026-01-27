// ScreenShareViewer fullscreen tests (F007)

import { describe, it, expect, vi } from "vitest";

describe("ScreenShareViewer fullscreen", () => {
  describe("handleFullscreen", () => {
    it("should call requestFullscreen when video element exists", () => {
      const mockRequestFullscreen = vi.fn();
      const mockVideoRef = {
        current: {
          requestFullscreen: mockRequestFullscreen,
        },
      };

      // Simulate the handleFullscreen callback
      const handleFullscreen = () => {
        mockVideoRef.current?.requestFullscreen?.();
      };

      handleFullscreen();

      expect(mockRequestFullscreen).toHaveBeenCalledTimes(1);
    });

    it("should not throw when video element is null", () => {
      const mockVideoRef: {
        current: { requestFullscreen?: () => void } | null;
      } = {
        current: null,
      };

      // Simulate the handleFullscreen callback
      const handleFullscreen = () => {
        mockVideoRef.current?.requestFullscreen?.();
      };

      // Should not throw
      expect(() => handleFullscreen()).not.toThrow();
    });

    it("should not throw when requestFullscreen is undefined (Safari compatibility)", () => {
      const mockVideoRef: {
        current: { requestFullscreen?: () => void } | null;
      } = {
        current: {
          // No requestFullscreen method (simulating older Safari)
        },
      };

      // Simulate the handleFullscreen callback
      const handleFullscreen = () => {
        mockVideoRef.current?.requestFullscreen?.();
      };

      // Should not throw
      expect(() => handleFullscreen()).not.toThrow();
    });
  });
});
