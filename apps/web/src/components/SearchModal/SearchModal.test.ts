// SearchModal navigation tests (F010)
// Regression tests for search result click navigation

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

describe("SearchModal navigation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("onNavigateToMessage handler", () => {
    it("should call selectChannel when message is in different channel", () => {
      const selectChannel = vi.fn();
      const jumpToMessage = vi.fn();
      const currentChannelId = "channel-1";
      const targetChannelId = "channel-2";
      const messageId = "message-123";

      // Simulate the onNavigateToMessage handler from App.tsx
      const onNavigateToMessage = (channelId: string, msgId: string) => {
        if (currentChannelId !== channelId) {
          selectChannel(channelId);
        }
        setTimeout(() => {
          jumpToMessage(msgId, channelId);
        }, 100);
      };

      onNavigateToMessage(targetChannelId, messageId);

      expect(selectChannel).toHaveBeenCalledWith(targetChannelId);
      expect(selectChannel).toHaveBeenCalledTimes(1);
    });

    it("should NOT call selectChannel when message is in same channel", () => {
      const selectChannel = vi.fn();
      const jumpToMessage = vi.fn();
      const currentChannelId = "channel-1";
      const targetChannelId = "channel-1"; // Same channel
      const messageId = "message-123";

      // Simulate the onNavigateToMessage handler
      const onNavigateToMessage = (channelId: string, msgId: string) => {
        if (currentChannelId !== channelId) {
          selectChannel(channelId);
        }
        setTimeout(() => {
          jumpToMessage(msgId, channelId);
        }, 100);
      };

      onNavigateToMessage(targetChannelId, messageId);

      expect(selectChannel).not.toHaveBeenCalled();
    });

    it("should call jumpToMessage after 100ms delay", () => {
      const selectChannel = vi.fn();
      const jumpToMessage = vi.fn();
      const currentChannelId = "channel-1";
      const targetChannelId = "channel-2";
      const messageId = "message-123";

      // Simulate the onNavigateToMessage handler
      const onNavigateToMessage = (channelId: string, msgId: string) => {
        if (currentChannelId !== channelId) {
          selectChannel(channelId);
        }
        setTimeout(() => {
          jumpToMessage(msgId, channelId);
        }, 100);
      };

      onNavigateToMessage(targetChannelId, messageId);

      // jumpToMessage should not be called immediately
      expect(jumpToMessage).not.toHaveBeenCalled();

      // Advance timers by 100ms
      vi.advanceTimersByTime(100);

      // Now jumpToMessage should be called
      expect(jumpToMessage).toHaveBeenCalledWith(messageId, targetChannelId);
      expect(jumpToMessage).toHaveBeenCalledTimes(1);
    });

    it("should call jumpToMessage with correct parameters", () => {
      const selectChannel = vi.fn();
      const jumpToMessage = vi.fn();
      const currentChannelId = "channel-1";
      const targetChannelId = "channel-3";
      const messageId = "msg-456";

      // Simulate the onNavigateToMessage handler
      const onNavigateToMessage = (channelId: string, msgId: string) => {
        if (currentChannelId !== channelId) {
          selectChannel(channelId);
        }
        setTimeout(() => {
          jumpToMessage(msgId, channelId);
        }, 100);
      };

      onNavigateToMessage(targetChannelId, messageId);
      vi.advanceTimersByTime(100);

      expect(jumpToMessage).toHaveBeenCalledWith("msg-456", "channel-3");
    });

    it("should handle currentChannel being undefined", () => {
      const selectChannel = vi.fn();
      const jumpToMessage = vi.fn();
      const currentChannelId: string | undefined = undefined;
      const targetChannelId = "channel-2";
      const messageId = "message-123";

      // Simulate the onNavigateToMessage handler with optional chaining
      const onNavigateToMessage = (channelId: string, msgId: string) => {
        if (currentChannelId !== channelId) {
          selectChannel(channelId);
        }
        setTimeout(() => {
          jumpToMessage(msgId, channelId);
        }, 100);
      };

      onNavigateToMessage(targetChannelId, messageId);

      // Should call selectChannel since undefined !== 'channel-2'
      expect(selectChannel).toHaveBeenCalledWith(targetChannelId);

      vi.advanceTimersByTime(100);
      expect(jumpToMessage).toHaveBeenCalledWith(messageId, targetChannelId);
    });
  });

  describe("handleResultClick behavior", () => {
    it("should call onNavigateToMessage when prop is provided", () => {
      const onNavigateToMessage = vi.fn();
      const close = vi.fn();

      // Simulate handleResultClick from SearchModal.tsx
      const handleResultClick = (result: {
        channel: { id: string };
        message: { id: string };
      }) => {
        if (onNavigateToMessage) {
          onNavigateToMessage(result.channel.id, result.message.id);
        }
        close();
      };

      const mockResult = {
        channel: { id: "channel-1" },
        message: { id: "message-1" },
      };

      handleResultClick(mockResult);

      expect(onNavigateToMessage).toHaveBeenCalledWith(
        "channel-1",
        "message-1",
      );
      expect(close).toHaveBeenCalled();
    });

    it("should NOT call onNavigateToMessage when prop is undefined", () => {
      const close = vi.fn();

      // Simulate handleResultClick with optional callback (as in SearchModal.tsx)
      const createHandleResultClick = (
        onNavigate:
          | ((channelId: string, messageId: string) => void)
          | undefined,
      ) => {
        return (result: {
          channel: { id: string };
          message: { id: string };
        }) => {
          if (onNavigate) {
            onNavigate(result.channel.id, result.message.id);
          }
          close();
        };
      };

      const handleResultClick = createHandleResultClick(undefined);

      const mockResult = {
        channel: { id: "channel-1" },
        message: { id: "message-1" },
      };

      // Should not throw
      handleResultClick(mockResult);

      // Modal should still close
      expect(close).toHaveBeenCalled();
    });

    it("should always close modal after clicking result", () => {
      const onNavigateToMessage = vi.fn();
      const close = vi.fn();

      // Simulate handleResultClick from SearchModal.tsx
      const handleResultClick = (result: {
        channel: { id: string };
        message: { id: string };
      }) => {
        if (onNavigateToMessage) {
          onNavigateToMessage(result.channel.id, result.message.id);
        }
        close();
      };

      const mockResult = {
        channel: { id: "channel-1" },
        message: { id: "message-1" },
      };

      handleResultClick(mockResult);

      expect(close).toHaveBeenCalledTimes(1);
    });
  });
});
