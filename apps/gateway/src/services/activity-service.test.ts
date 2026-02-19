// Activity Service tests (F045c)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => {
  const mockReturning = vi.fn();
  const mockDeleteWhere = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockLimit = vi.fn();
  const mockOrderBy = vi.fn().mockReturnValue({ limit: mockLimit });
  const mockSelectWhere = vi.fn().mockReturnValue({ orderBy: mockOrderBy });
  const mockFrom = vi.fn().mockReturnValue({ where: mockSelectWhere });
  const mockInsertReturning = vi.fn();
  const mockInsertValues = vi
    .fn()
    .mockReturnValue({ returning: mockInsertReturning });

  return {
    db: {
      select: vi.fn().mockReturnValue({ from: mockFrom }),
      insert: vi.fn().mockReturnValue({ values: mockInsertValues }),
      delete: vi.fn().mockReturnValue({ where: mockDeleteWhere }),
    },
    activityEvents: {
      id: "id",
      userId: "userId",
      serverId: "serverId",
      eventType: "eventType",
      createdAt: "createdAt",
    },
  };
});

// Mock drizzle-orm operators
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  lt: vi.fn((...args: unknown[]) => ({ type: "lt", args })),
  desc: vi.fn((col: unknown) => ({ type: "desc", col })),
  sql: Object.assign(vi.fn(), { raw: vi.fn() }),
}));

// Helper to get deep mock references
function getMockChain() {
  const selectFrom = (db.select as any)().from;
  const selectFromWhere = selectFrom().where;
  const selectFromWhereOrderBy = selectFromWhere().orderBy;
  const selectFromWhereOrderByLimit = selectFromWhereOrderBy().limit;
  const insertValuesReturning = (db.insert as any)().values().returning;
  const deleteWhere = (db.delete as any)().where;
  const deleteWhereReturning = deleteWhere().returning;

  return {
    selectFrom,
    selectFromWhere,
    selectFromWhereOrderBy,
    selectFromWhereOrderByLimit,
    insertValuesReturning,
    deleteWhere,
    deleteWhereReturning,
  };
}

import * as activityService from "./activity-service";

const NOW = new Date("2024-01-15T10:00:00.000Z");

function makeActivityRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "event-1",
    userId: "user-1",
    serverId: "server-1",
    eventType: "message_sent",
    description: "Sent a message",
    metadata: null,
    createdAt: NOW,
    ...overrides,
  };
}

describe("Activity Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("recordActivity", () => {
    it("should insert and return a formatted activity event", async () => {
      const row = makeActivityRow();
      const mocks = getMockChain();
      mocks.insertValuesReturning.mockResolvedValue([row]);

      const result = await activityService.recordActivity(
        "user-1",
        "server-1",
        "message_sent",
        "Sent a message",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("event-1");
        expect(result.value.userId).toBe("user-1");
        expect(result.value.serverId).toBe("server-1");
        expect(result.value.eventType).toBe("message_sent");
        expect(result.value.description).toBe("Sent a message");
        expect(result.value.createdAt).toBe(NOW.toISOString());
      }
    });

    it("should return INSERT_FAILED when insert returns no rows", async () => {
      const mocks = getMockChain();
      mocks.insertValuesReturning.mockResolvedValue([]);

      const result = await activityService.recordActivity(
        "user-1",
        "server-1",
        "message_sent",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INSERT_FAILED");
      }
    });
  });

  describe("getActivityFeed", () => {
    it("should return paginated events with hasMore=false", async () => {
      const rows = [
        makeActivityRow({ id: "e-1" }),
        makeActivityRow({ id: "e-2" }),
      ];

      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue(rows);

      const result = await activityService.getActivityFeed({
        serverId: "server-1",
        limit: 50,
      });

      expect(result.events).toHaveLength(2);
      expect(result.hasMore).toBe(false);
      const [firstEvent] = result.events;
      expect(firstEvent?.id).toBe("e-1");
      expect(firstEvent?.createdAt).toBe(NOW.toISOString());
    });

    it("should return hasMore=true when more events exist", async () => {
      // Return limit+1 items to trigger hasMore
      const rows = Array.from({ length: 4 }, (_, i) =>
        makeActivityRow({ id: `e-${i}` }),
      );

      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue(rows);

      const result = await activityService.getActivityFeed({
        serverId: "server-1",
        limit: 3,
      });

      expect(result.events).toHaveLength(3);
      expect(result.hasMore).toBe(true);
    });

    it("should apply serverId, userId, and before filters", async () => {
      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue([]);

      const result = await activityService.getActivityFeed({
        serverId: "server-1",
        userId: "user-1",
        before: "2024-01-15T00:00:00.000Z",
        limit: 10,
      });

      expect(result.events).toHaveLength(0);
      expect(result.hasMore).toBe(false);
    });

    it("should handle empty filters (no conditions)", async () => {
      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue([]);

      const result = await activityService.getActivityFeed({});

      expect(result.events).toHaveLength(0);
      expect(result.hasMore).toBe(false);
    });
  });

  describe("cleanupOldEvents", () => {
    it("should delete old events and return count", async () => {
      const mocks = getMockChain();
      mocks.deleteWhereReturning.mockResolvedValue([
        { id: "e-1" },
        { id: "e-2" },
        { id: "e-3" },
      ]);

      const count = await activityService.cleanupOldEvents(30);

      expect(count).toBe(3);
    });

    it("should return 0 when no old events exist", async () => {
      const mocks = getMockChain();
      mocks.deleteWhereReturning.mockResolvedValue([]);

      const count = await activityService.cleanupOldEvents(30);

      expect(count).toBe(0);
    });
  });
});
