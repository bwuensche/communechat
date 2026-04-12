import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "crypto";

// Mock argon2
const mockArgon2 = vi.hoisted(() => ({
  default: {
    hash: vi.fn().mockResolvedValue("$argon2id$hashed"),
    argon2id: 2,
  },
}));

vi.mock("argon2", () => mockArgon2);

// Mock DB
const mockDb = vi.hoisted(() => ({
  query: {
    users: {
      findFirst: vi.fn(),
    },
    userCredentials: {
      findFirst: vi.fn(),
    },
    globalAdmins: {
      findFirst: vi.fn(),
    },
    userSuspensions: {
      findFirst: vi.fn(),
    },
  },
  select: vi.fn().mockReturnThis(),
  from: vi.fn().mockReturnThis(),
  where: vi.fn().mockReturnThis(),
  insert: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  delete: vi.fn().mockReturnThis(),
  set: vi.fn().mockReturnThis(),
  values: vi.fn().mockReturnThis(),
  returning: vi.fn().mockResolvedValue([{ id: "user-1", username: "test" }]),
  transaction: vi.fn(),
}));

vi.mock("@commune/db", () => ({
  db: mockDb,
  users: { id: "users.id", username: "users.username" },
  userCredentials: {
    actorId: "uc.actorId",
    email: "uc.email",
    passwordHash: "uc.passwordHash",
  },
  globalAdmins: { userId: "ga.userId", revokedAt: "ga.revokedAt" },
  userSuspensions: {
    userId: "us.userId",
    liftedAt: "us.liftedAt",
    id: "us.id",
  },
  globalActivityLogs: {},
  userLoginHistory: {},
  servers: {},
  channels: {},
  messages: {},
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((a, b) => ({ eq: [a, b] })),
  and: vi.fn((...args: unknown[]) => ({ and: args })),
  isNull: vi.fn((a) => ({ isNull: a })),
  isNotNull: vi.fn((a) => ({ isNotNull: a })),
  desc: vi.fn(),
  gt: vi.fn(),
  gte: vi.fn(),
  lte: vi.fn(),
  count: vi.fn(() => "count"),
  sql: vi.fn(),
}));

vi.mock("@commune/gateway-shared", () => ({
  ok: <T>(value: T) => ({ ok: true, value }),
  err: (code: string, message: string) => ({
    ok: false,
    error: { code, message },
  }),
  redis: {
    set: vi.fn().mockResolvedValue("OK"),
    get: vi.fn().mockResolvedValue(null),
    del: vi.fn().mockResolvedValue(1),
  },
  invalidateAllUserSessions: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@commune/utils/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

import {
  deleteUser,
  updateUser,
  hashPlaintextPassword,
  createUserWithVerification,
} from "../service";

describe("Admin Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("hashPlaintextPassword", () => {
    it("applies SHA-256 then Argon2id", async () => {
      const result = await hashPlaintextPassword("mypassword");

      expect(mockArgon2.default.hash).toHaveBeenCalledTimes(1);
      const calledWith = mockArgon2.default.hash.mock.calls[0]![0];
      // Should be the SHA-256 hex of "mypassword"
      const expectedSha256 = createHash("sha256")
        .update("mypassword")
        .digest("hex");
      expect(calledWith).toBe(expectedSha256);
      expect(result).toBe("$argon2id$hashed");
    });

    it("uses Argon2id with correct parameters", async () => {
      await hashPlaintextPassword("test");

      const options = mockArgon2.default.hash.mock.calls[0]![1];
      expect(options).toEqual({
        type: 2, // argon2id
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 4,
      });
    });
  });

  describe("createUserWithVerification", () => {
    it("hashes password with SHA-256 then Argon2id (double-hash)", async () => {
      // Regression: previously used hashPassword() (Argon2id only), which meant
      // admin-created users couldn't log in because the client sends SHA-256(password)
      // but the stored hash was Argon2id(plaintext) instead of Argon2id(SHA-256(plaintext)).
      mockDb.query.userCredentials.findFirst.mockResolvedValue(null);
      mockDb.query.users.findFirst.mockResolvedValue(null);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      mockDb.transaction.mockImplementation(async (fn: any) =>
        fn({
          insert: vi.fn().mockReturnThis(),
          values: vi.fn().mockReturnThis(),
          returning: vi
            .fn()
            .mockResolvedValue([{ id: "new-user-1", username: "newuser" }]),
        }),
      );

      await createUserWithVerification(
        "admin-1",
        "new@test.com",
        "newuser",
        "PlainPassword123!",
      );

      // Verify argon2 was called with SHA-256(password), not with plaintext
      const argon2Input = mockArgon2.default.hash.mock.calls[0]![0];
      const expectedSha256 = createHash("sha256")
        .update("PlainPassword123!")
        .digest("hex");
      expect(argon2Input).toBe(expectedSha256);
    });
  });

  describe("deleteUser", () => {
    it("prevents self-deletion", async () => {
      const result = await deleteUser("admin-1", "admin-1");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_REQUEST");
        expect(result.error.message).toContain("Cannot delete yourself");
      }
    });

    it("returns USER_NOT_FOUND for non-existent user", async () => {
      mockDb.query.users.findFirst.mockResolvedValue(null);

      const result = await deleteUser("admin-1", "user-999");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USER_NOT_FOUND");
      }
    });

    it("prevents deleting the last admin", async () => {
      mockDb.query.users.findFirst.mockResolvedValue({
        id: "user-1",
        username: "admin",
      });
      mockDb.query.globalAdmins.findFirst.mockResolvedValue({
        userId: "user-1",
      });
      // Mock the admin count query chain
      mockDb.select.mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });

      const result = await deleteUser("admin-2", "user-1");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("LAST_ADMIN_CANNOT_BE_REVOKED");
      }
    });
  });

  describe("updateUser", () => {
    it("returns USER_NOT_FOUND for non-existent user", async () => {
      mockDb.query.users.findFirst.mockResolvedValue(null);

      const result = await updateUser("admin-1", "user-999", {
        displayName: "New Name",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USER_NOT_FOUND");
      }
    });

    it("rejects duplicate username", async () => {
      // First call: target user exists
      mockDb.query.users.findFirst
        .mockResolvedValueOnce({ id: "user-1", username: "old" })
        // Second call: username check finds another user
        .mockResolvedValueOnce({ id: "user-2", username: "taken" });

      const result = await updateUser("admin-1", "user-1", {
        username: "taken",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USERNAME_EXISTS");
      }
    });

    it("rejects duplicate email", async () => {
      mockDb.query.users.findFirst.mockResolvedValue({
        id: "user-1",
        username: "test",
      });
      mockDb.query.userCredentials.findFirst.mockResolvedValue({
        actorId: "user-2",
        email: "taken@test.com",
      });

      const result = await updateUser("admin-1", "user-1", {
        email: "taken@test.com",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("EMAIL_EXISTS");
      }
    });
  });
});
