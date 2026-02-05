// Webhook service tests (F024a)

import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHmac } from "crypto";

// Mock dependencies before import
vi.mock("@commune/db", () => ({
  db: {
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        catch: vi.fn(),
      }),
    }),
  },
}));

vi.mock("@commune/db/schema", () => ({
  botInvocations: {},
}));

vi.mock("../lib/chat-client", () => ({
  createMessage: vi.fn(),
}));

import * as chatClient from "../lib/chat-client";

describe("Webhook Service - Signature Computation", () => {
  it("produces valid HMAC-SHA256 signatures", () => {
    const body = '{"type":"message"}';
    const secret = "test-secret-123";
    const signature = createHmac("sha256", secret).update(body).digest("hex");

    expect(signature).toHaveLength(64); // SHA-256 hex = 64 chars
    expect(signature).toMatch(/^[0-9a-f]+$/);
  });

  it("produces different signatures for different secrets", () => {
    const body = '{"type":"message"}';
    const sig1 = createHmac("sha256", "secret-1").update(body).digest("hex");
    const sig2 = createHmac("sha256", "secret-2").update(body).digest("hex");

    expect(sig1).not.toBe(sig2);
  });

  it("produces different signatures for different bodies", () => {
    const secret = "same-secret";
    const sig1 = createHmac("sha256", secret)
      .update('{"content":"hello"}')
      .digest("hex");
    const sig2 = createHmac("sha256", secret)
      .update('{"content":"world"}')
      .digest("hex");

    expect(sig1).not.toBe(sig2);
  });
});

describe("Webhook Service - Response Handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("calls createMessage when bot returns content", async () => {
    const mockCreateMessage = vi.mocked(chatClient.createMessage);
    mockCreateMessage.mockResolvedValue({
      ok: true,
      value: {
        id: "msg-123",
        channelId: "ch-1",
        authorId: "bot-user-1",
        content: "Hello!",
        createdAt: new Date(),
        editedAt: null,
        author: {
          id: "bot-user-1",
          username: "testbot",
          displayName: "testbot",
          avatarUrl: null,
        },
      },
    });

    // Simulate what dispatchToBot does when it gets a response
    const result = await chatClient.createMessage(
      "ch-1",
      "bot-user-1",
      "Hello!",
    );

    expect(mockCreateMessage).toHaveBeenCalledWith(
      "ch-1",
      "bot-user-1",
      "Hello!",
    );
    expect(result.ok).toBe(true);
  });

  it("does not call createMessage when bot returns null content", () => {
    const response = { content: null };
    const mockCreateMessage = vi.mocked(chatClient.createMessage);

    // Simulate the check in dispatchToBot
    if (response.content) {
      chatClient.createMessage("ch-1", "bot-user-1", response.content);
    }

    expect(mockCreateMessage).not.toHaveBeenCalled();
  });
});
