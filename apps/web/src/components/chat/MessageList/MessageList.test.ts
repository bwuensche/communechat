/**
 * MessageList Utility Function Tests
 *
 * Tests for the getOldestServerMessage function which filters out
 * pending (optimistic) messages for pagination.
 */

import { describe, it, expect } from "vitest";
import {
  getOldestServerMessage,
  getServerConfirmedMessageIds,
} from "./MessageList";
import type { Message } from "../../../stores/messages";

// Helper to create a mock message
function createMessage(overrides: Partial<Message> & { id: string }): Message {
  return {
    channelId: "channel-1",
    content: "Test message",
    author: {
      id: "user-1",
      username: "testuser",
      displayName: "Test User",
      avatarUrl: null,
    },
    editedAt: null,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("getOldestServerMessage", () => {
  it("should return the first message when no messages are pending", () => {
    const messages: Message[] = [
      createMessage({ id: "uuid-1" }),
      createMessage({ id: "uuid-2" }),
      createMessage({ id: "uuid-3" }),
    ];

    const result = getOldestServerMessage(messages);

    expect(result).toBeDefined();
    expect(result?.id).toBe("uuid-1");
  });

  it("should skip pending messages and return the first server-confirmed message", () => {
    const messages: Message[] = [
      createMessage({
        id: "1768854007052-0bi6stl",
        pending: true,
        nonce: "1768854007052-0bi6stl",
      }),
      createMessage({
        id: "1768854007053-abc123",
        pending: true,
        nonce: "1768854007053-abc123",
      }),
      createMessage({ id: "550e8400-e29b-41d4-a716-446655440000" }),
      createMessage({ id: "550e8400-e29b-41d4-a716-446655440001" }),
    ];

    const result = getOldestServerMessage(messages);

    expect(result).toBeDefined();
    expect(result?.id).toBe("550e8400-e29b-41d4-a716-446655440000");
    expect(result?.pending).toBeFalsy();
  });

  it("should return undefined when all messages are pending", () => {
    const messages: Message[] = [
      createMessage({
        id: "1768854007052-0bi6stl",
        pending: true,
        nonce: "1768854007052-0bi6stl",
      }),
      createMessage({
        id: "1768854007053-abc123",
        pending: true,
        nonce: "1768854007053-abc123",
      }),
    ];

    const result = getOldestServerMessage(messages);

    expect(result).toBeUndefined();
  });

  it("should return undefined for an empty messages array", () => {
    const messages: Message[] = [];

    const result = getOldestServerMessage(messages);

    expect(result).toBeUndefined();
  });

  it("should handle a mix of pending and confirmed messages in various positions", () => {
    const messages: Message[] = [
      createMessage({ id: "nonce-1", pending: true }),
      createMessage({ id: "uuid-confirmed-1" }),
      createMessage({ id: "nonce-2", pending: true }),
      createMessage({ id: "uuid-confirmed-2" }),
    ];

    const result = getOldestServerMessage(messages);

    expect(result).toBeDefined();
    expect(result?.id).toBe("uuid-confirmed-1");
  });

  it("should treat messages with pending=false as server-confirmed", () => {
    const messages: Message[] = [
      createMessage({ id: "uuid-1", pending: false }),
      createMessage({ id: "uuid-2" }),
    ];

    const result = getOldestServerMessage(messages);

    expect(result).toBeDefined();
    expect(result?.id).toBe("uuid-1");
  });

  it("should return single server message when it's the only non-pending message", () => {
    const messages: Message[] = [
      createMessage({ id: "nonce-1", pending: true }),
      createMessage({ id: "nonce-2", pending: true }),
      createMessage({ id: "uuid-only-confirmed" }),
      createMessage({ id: "nonce-3", pending: true }),
    ];

    const result = getOldestServerMessage(messages);

    expect(result).toBeDefined();
    expect(result?.id).toBe("uuid-only-confirmed");
  });
});

describe("getServerConfirmedMessageIds", () => {
  it("should return all message IDs when no messages are pending", () => {
    const messages: Message[] = [
      createMessage({ id: "uuid-1" }),
      createMessage({ id: "uuid-2" }),
      createMessage({ id: "uuid-3" }),
    ];

    const result = getServerConfirmedMessageIds(messages);

    expect(result).toEqual(["uuid-1", "uuid-2", "uuid-3"]);
  });

  it("should filter out pending messages and return only server-confirmed IDs", () => {
    const messages: Message[] = [
      createMessage({
        id: "1768936712875-vuacgmj",
        pending: true,
        nonce: "1768936712875-vuacgmj",
      }),
      createMessage({ id: "550e8400-e29b-41d4-a716-446655440000" }),
      createMessage({
        id: "1768936712876-abc123",
        pending: true,
        nonce: "1768936712876-abc123",
      }),
      createMessage({ id: "550e8400-e29b-41d4-a716-446655440001" }),
    ];

    const result = getServerConfirmedMessageIds(messages);

    expect(result).toEqual([
      "550e8400-e29b-41d4-a716-446655440000",
      "550e8400-e29b-41d4-a716-446655440001",
    ]);
    // Ensure nonce IDs are NOT included
    expect(result).not.toContain("1768936712875-vuacgmj");
    expect(result).not.toContain("1768936712876-abc123");
  });

  it("should return empty array when all messages are pending", () => {
    const messages: Message[] = [
      createMessage({
        id: "1768854007052-0bi6stl",
        pending: true,
        nonce: "1768854007052-0bi6stl",
      }),
      createMessage({
        id: "1768854007053-abc123",
        pending: true,
        nonce: "1768854007053-abc123",
      }),
    ];

    const result = getServerConfirmedMessageIds(messages);

    expect(result).toEqual([]);
  });

  it("should return empty array for an empty messages array", () => {
    const messages: Message[] = [];

    const result = getServerConfirmedMessageIds(messages);

    expect(result).toEqual([]);
  });

  it("should preserve order of server-confirmed messages", () => {
    const messages: Message[] = [
      createMessage({ id: "nonce-1", pending: true }),
      createMessage({ id: "uuid-first" }),
      createMessage({ id: "nonce-2", pending: true }),
      createMessage({ id: "uuid-second" }),
      createMessage({ id: "uuid-third" }),
    ];

    const result = getServerConfirmedMessageIds(messages);

    expect(result).toEqual(["uuid-first", "uuid-second", "uuid-third"]);
  });

  it("should work with single server-confirmed message among pending ones", () => {
    const messages: Message[] = [
      createMessage({ id: "nonce-1", pending: true }),
      createMessage({ id: "nonce-2", pending: true }),
      createMessage({ id: "uuid-only" }),
      createMessage({ id: "nonce-3", pending: true }),
    ];

    const result = getServerConfirmedMessageIds(messages);

    expect(result).toEqual(["uuid-only"]);
  });
});
