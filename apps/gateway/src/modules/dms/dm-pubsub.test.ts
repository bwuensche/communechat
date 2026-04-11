// Unit tests for DM pub/sub parallel publishing (ARCH-010)

import { describe, it, expect, vi, beforeEach } from "vitest";

const mockPublish = vi.fn().mockResolvedValue(1);

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => ({ publish: mockPublish }),
}));

import { publishDMMessageNew, publishDMConversationNew } from "./dm-pubsub";

const fakeMessage = {
  id: "msg-1",
  conversationId: "conv-1",
  content: "hello",
  editedAt: null,
  createdAt: new Date(),
  author: {
    id: "user-1",
    username: "alice",
    displayName: "Alice",
    avatarUrl: null,
  },
  attachments: [],
  reactions: [],
} as any;

describe("DM pub/sub parallel publishing (ARCH-010)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publishes to all user channels in parallel", async () => {
    const participantIds = ["user-a", "user-b", "user-c"];

    await publishDMMessageNew("conv-1", participantIds, fakeMessage);

    // Should publish to conversation channel + all user channels
    // 1 conversation publish + 3 user publishes = 4 total
    expect(mockPublish).toHaveBeenCalledTimes(4);

    // Verify user channel publications
    expect(mockPublish).toHaveBeenCalledWith(
      "dm:user:user-a",
      expect.any(String),
    );
    expect(mockPublish).toHaveBeenCalledWith(
      "dm:user:user-b",
      expect.any(String),
    );
    expect(mockPublish).toHaveBeenCalledWith(
      "dm:user:user-c",
      expect.any(String),
    );
  });

  it("serializes JSON once for all user publishes", async () => {
    const participantIds = ["user-a", "user-b"];

    await publishDMConversationNew({ id: "conv-1" } as any, participantIds);

    // Both user publishes should receive the same JSON string
    const call1Json = mockPublish.mock.calls[0]![1];
    const call2Json = mockPublish.mock.calls[1]![1];
    expect(call1Json).toBe(call2Json); // Same reference (serialized once)
  });

  it("handles empty participant list without publishing", async () => {
    await publishDMConversationNew({ id: "conv-1" } as any, []);

    expect(mockPublish).not.toHaveBeenCalled();
  });

  it("does not block on individual publish failures", async () => {
    mockPublish
      .mockResolvedValueOnce(1) // conversation channel
      .mockRejectedValueOnce(new Error("redis down")) // user-a fails
      .mockResolvedValueOnce(1); // user-b succeeds

    await expect(
      publishDMMessageNew("conv-1", ["user-a", "user-b"], fakeMessage),
    ).rejects.toThrow("redis down");

    // All publishes were attempted (parallel)
    expect(mockPublish).toHaveBeenCalledTimes(3);
  });
});
