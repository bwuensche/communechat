// Bot Memory Service tests (F038)
// Tests persistent key-value storage CRUD operations for bots

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock @commune/db before importing service
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    delete: vi.fn(),
    query: {
      bots: {
        findFirst: vi.fn(),
      },
      botMemory: {
        findFirst: vi.fn(),
      },
    },
  },
  bots: {
    id: "id",
    userId: "userId",
  },
  botMemory: {
    id: "id",
    botId: "botId",
    key: "key",
    value: "value",
    createdAt: "createdAt",
    updatedAt: "updatedAt",
  },
}));

import { db } from "@commune/db";
import {
  getBotIdForUser,
  getMemoryValue,
  setMemoryValue,
  deleteMemoryValue,
  listMemoryKeys,
} from "./bot-memory-service";

describe("Bot Memory Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // =========================================================================
  // getBotIdForUser
  // =========================================================================
  describe("getBotIdForUser", () => {
    it("returns NOT_A_BOT when user is not a bot", async () => {
      (db.query.bots.findFirst as any).mockResolvedValue(null);

      const result = await getBotIdForUser("regular-user-id");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_A_BOT");
        expect(result.error.message).toBe("User is not a bot");
      }
    });

    it("returns botId when user is a bot", async () => {
      (db.query.bots.findFirst as any).mockResolvedValue({
        id: "bot-123",
        userId: "bot-user-id",
        name: "TestBot",
      });

      const result = await getBotIdForUser("bot-user-id");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe("bot-123");
      }
    });
  });

  // =========================================================================
  // getMemoryValue
  // =========================================================================
  describe("getMemoryValue", () => {
    it("returns KEY_NOT_FOUND when key does not exist", async () => {
      (db.query.botMemory.findFirst as any).mockResolvedValue(null);

      const result = await getMemoryValue("bot-123", "nonexistent-key");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("KEY_NOT_FOUND");
        expect(result.error.message).toContain("nonexistent-key");
      }
    });

    it("returns the entry when key exists", async () => {
      const now = new Date("2025-01-15T10:00:00Z");
      (db.query.botMemory.findFirst as any).mockResolvedValue({
        key: "user-prefs",
        value: { theme: "dark", lang: "en" },
        createdAt: now,
        updatedAt: now,
      });

      const result = await getMemoryValue("bot-123", "user-prefs");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.key).toBe("user-prefs");
        expect(result.value.value).toEqual({ theme: "dark", lang: "en" });
        expect(result.value.createdAt).toBe("2025-01-15T10:00:00.000Z");
        expect(result.value.updatedAt).toBe("2025-01-15T10:00:00.000Z");
      }
    });
  });

  // =========================================================================
  // setMemoryValue
  // =========================================================================
  describe("setMemoryValue", () => {
    it("creates a new entry (insert)", async () => {
      const now = new Date("2025-01-15T10:00:00Z");
      const returningMock = vi.fn().mockResolvedValue([
        {
          key: "new-key",
          value: { data: "hello" },
          createdAt: now,
          updatedAt: now,
        },
      ]);

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockReturnValue({
            returning: returningMock,
          }),
        }),
      });

      const result = await setMemoryValue("bot-123", "new-key", {
        data: "hello",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.key).toBe("new-key");
        expect(result.value.value).toEqual({ data: "hello" });
        expect(result.value.createdAt).toBe("2025-01-15T10:00:00.000Z");
        expect(result.value.updatedAt).toBe("2025-01-15T10:00:00.000Z");
      }
      expect(db.insert).toHaveBeenCalled();
    });

    it("updates an existing entry (upsert)", async () => {
      const created = new Date("2025-01-10T08:00:00Z");
      const updated = new Date("2025-01-15T12:00:00Z");

      const returningMock = vi.fn().mockResolvedValue([
        {
          key: "existing-key",
          value: { data: "updated" },
          createdAt: created,
          updatedAt: updated,
        },
      ]);

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockReturnValue({
            returning: returningMock,
          }),
        }),
      });

      const result = await setMemoryValue("bot-123", "existing-key", {
        data: "updated",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.key).toBe("existing-key");
        expect(result.value.value).toEqual({ data: "updated" });
        // createdAt stays the original time
        expect(result.value.createdAt).toBe("2025-01-10T08:00:00.000Z");
        // updatedAt is the new time
        expect(result.value.updatedAt).toBe("2025-01-15T12:00:00.000Z");
      }
    });
  });

  // =========================================================================
  // deleteMemoryValue
  // =========================================================================
  describe("deleteMemoryValue", () => {
    it("returns KEY_NOT_FOUND when key does not exist", async () => {
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await deleteMemoryValue("bot-123", "nonexistent-key");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("KEY_NOT_FOUND");
        expect(result.error.message).toContain("nonexistent-key");
      }
    });

    it("deletes an existing entry", async () => {
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: "entry-uuid" }]),
        }),
      });

      const result = await deleteMemoryValue("bot-123", "old-key");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe(true);
      }
      expect(db.delete).toHaveBeenCalled();
    });
  });

  // =========================================================================
  // listMemoryKeys
  // =========================================================================
  describe("listMemoryKeys", () => {
    it("returns all keys for a bot", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi
              .fn()
              .mockResolvedValue([
                { key: "config" },
                { key: "state" },
                { key: "user-prefs" },
              ]),
          }),
        }),
      });

      const result = await listMemoryKeys("bot-123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(["config", "state", "user-prefs"]);
      }
    });

    it("filters by prefix when provided", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi
              .fn()
              .mockResolvedValue([{ key: "user:alice" }, { key: "user:bob" }]),
          }),
        }),
      });

      const result = await listMemoryKeys("bot-123", "user:");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(["user:alice", "user:bob"]);
      }
      // Verify the select chain was called (prefix triggers a different code path with LIKE)
      expect(db.select).toHaveBeenCalled();
    });

    it("returns empty array when no keys exist", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const result = await listMemoryKeys("bot-123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });
  });
});
