import { describe, it, expect, vi, beforeEach } from "vitest";

const mockDb = vi.hoisted(() => ({
  query: {
    platformSettings: {
      findFirst: vi.fn(),
    },
  },
  update: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("@commune/db", () => ({
  db: mockDb,
  platformSettings: { id: "ps.id" },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((a, b) => ({ eq: [a, b] })),
}));

const mockRedis = {
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn().mockResolvedValue("OK"),
};

vi.mock("@commune/utils/redis", () => ({
  getRedis: () => mockRedis,
}));

vi.mock("@commune/types", () => ({
  DEFAULT_PLATFORM_SETTINGS: { registrationEnabled: true },
}));

vi.mock("@commune/types/admin", () => ({
  AdminActionType: { SYSTEM_SETTING_CHANGED: "SYSTEM_SETTING_CHANGED" },
}));

// Track logActivity calls to verify targetId
const mockLogActivity = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../service", () => ({
  logActivity: mockLogActivity,
}));

vi.mock("@commune/gateway-shared", () => ({
  ok: <T>(value: T) => ({ ok: true, value }),
  err: (code: string, message: string) => ({
    ok: false,
    error: { code, message },
  }),
}));

vi.mock("@commune/utils/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import { updatePlatformSettings } from "../settings-service";

describe("Settings Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockDb.query.platformSettings.findFirst.mockResolvedValue(null);
    mockDb.update.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });
    mockDb.insert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined),
    });
  });

  describe("updatePlatformSettings", () => {
    it("passes null targetId to logActivity (not a non-UUID string)", async () => {
      // Regression: previously passed "global" as targetId, but the
      // global_activity_logs.target_id column is UUID type — inserting a
      // non-UUID string caused a Postgres type error.
      const result = await updatePlatformSettings("admin-uuid", {
        registrationEnabled: false,
      });

      expect(result.ok).toBe(true);
      expect(mockLogActivity).toHaveBeenCalledTimes(1);

      const args = mockLogActivity.mock.calls[0]!;
      expect(args[2]).toBe("platform_settings"); // targetType
      expect(args[3]).toBeNull(); // targetId
    });

    it("inserts a new row when no settings exist", async () => {
      const result = await updatePlatformSettings("admin-uuid", {
        registrationEnabled: false,
      });

      expect(result.ok).toBe(true);
      expect(mockDb.insert).toHaveBeenCalled();
    });

    it("updates existing row when settings exist", async () => {
      mockDb.query.platformSettings.findFirst.mockResolvedValue({
        id: "global",
        settings: { registrationEnabled: true },
      });

      const result = await updatePlatformSettings("admin-uuid", {
        registrationEnabled: false,
      });

      expect(result.ok).toBe(true);
      expect(mockDb.update).toHaveBeenCalled();
    });
  });
});
