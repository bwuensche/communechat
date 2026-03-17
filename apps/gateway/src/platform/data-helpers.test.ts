// Unit tests for data-helpers caching (ARCH-008)

import { describe, it, expect, vi, beforeEach } from "vitest";

const mockFindFirst = vi.fn();

vi.mock("@commune/db", () => ({
  db: {
    query: {
      channels: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
    },
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([]),
  },
  messages: { id: "id", channelId: "channelId" },
  channels: { id: "id", serverId: "serverId" },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col, val) => val),
}));

vi.mock("./permissions", () => ({
  checkChannelPermission: vi.fn(),
  checkMembership: vi.fn(),
}));

vi.mock("./result", () => ({
  ok: (value: unknown) => ({ ok: true, value }),
  err: (code: string, message: string) => ({
    ok: false,
    error: { code, message },
  }),
}));

import {
  getChannelWithServer,
  invalidateChannelServerCache,
} from "./data-helpers";

describe("channel-server cache (ARCH-008)", () => {
  beforeEach(() => {
    invalidateChannelServerCache();
    vi.clearAllMocks();
  });

  it("fetches from DB on cache miss", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "ch-1",
      serverId: "srv-1",
    });

    const result = await getChannelWithServer("ch-1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.serverId).toBe("srv-1");
    }
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("returns cached result without DB query on cache hit", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "ch-1",
      serverId: "srv-1",
    });

    await getChannelWithServer("ch-1");
    const result = await getChannelWithServer("ch-1");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.serverId).toBe("srv-1");
    }
    expect(mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("caches different channels independently", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" })
      .mockResolvedValueOnce({ id: "ch-2", serverId: "srv-2" });

    const r1 = await getChannelWithServer("ch-1");
    const r2 = await getChannelWithServer("ch-2");

    expect(r1.ok && r1.value.serverId).toBe("srv-1");
    expect(r2.ok && r2.value.serverId).toBe("srv-2");
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("invalidateChannelServerCache clears specific entry", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" })
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" });

    await getChannelWithServer("ch-1");
    invalidateChannelServerCache("ch-1");
    await getChannelWithServer("ch-1");

    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("invalidateChannelServerCache() clears all entries", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" })
      .mockResolvedValueOnce({ id: "ch-2", serverId: "srv-2" })
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" })
      .mockResolvedValueOnce({ id: "ch-2", serverId: "srv-2" });

    await getChannelWithServer("ch-1");
    await getChannelWithServer("ch-2");
    invalidateChannelServerCache();
    await getChannelWithServer("ch-1");
    await getChannelWithServer("ch-2");

    expect(mockFindFirst).toHaveBeenCalledTimes(4);
  });

  it("refetches after TTL expires", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" })
      .mockResolvedValueOnce({ id: "ch-1", serverId: "srv-1" });

    await getChannelWithServer("ch-1");

    // Advance past 5-minute TTL
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60 * 1000);

    await getChannelWithServer("ch-1");
    expect(mockFindFirst).toHaveBeenCalledTimes(2);

    vi.restoreAllMocks();
  });

  it("returns CHANNEL_NOT_FOUND for missing channels", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await getChannelWithServer("nonexistent");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
    }
  });
});
