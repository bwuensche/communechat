// Token service tests (F045b)

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "crypto";

// Mock logger before other mocks
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
}));

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
  },
  apiTokens: {
    id: "id",
    userId: "user_id",
    name: "name",
    tokenPrefix: "token_prefix",
    tokenHash: "token_hash",
    scopes: "scopes",
    createdAt: "created_at",
    lastUsedAt: "last_used_at",
    expiresAt: "expires_at",
    revokedAt: "revoked_at",
  },
}));

// Mock drizzle-orm operators
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  isNull: vi.fn((col: unknown) => ({ type: "isNull", col })),
}));

// Mock crypto.randomBytes for deterministic output
const MOCK_RANDOM_BYTES = Buffer.from(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
  "ascii",
).subarray(0, 48);

vi.mock("crypto", async () => {
  const actual = await vi.importActual<typeof import("crypto")>("crypto");
  return {
    ...actual,
    randomBytes: vi.fn(() => MOCK_RANDOM_BYTES),
  };
});

import { db } from "@commune/db";
import * as tokenService from "./service";

// Computed expected values from the mock random bytes
const MOCK_BODY = MOCK_RANDOM_BYTES.toString("base64url");
const MOCK_FULL_TOKEN = `cmc_${MOCK_BODY}`;
const MOCK_PREFIX = MOCK_BODY.slice(0, 8);
const MOCK_HASH = createHash("sha256").update(MOCK_FULL_TOKEN).digest("hex");

const NOW = new Date("2025-06-01T00:00:00Z");

function mockDbInsert(returnedRow: Record<string, unknown>) {
  (db.insert as any).mockReturnValue({
    values: vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([returnedRow]),
    }),
  });
}

function mockDbSelectMany(rows: Record<string, unknown>[]) {
  (db.select as any).mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(rows),
    }),
  });
}

function mockDbUpdate() {
  const mockSet = vi.fn().mockReturnValue({
    where: vi.fn().mockResolvedValue(undefined),
  });
  (db.update as any).mockReturnValue({
    set: mockSet,
  });
  return mockSet;
}

describe("Token Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("generateToken", () => {
    const validScopes = ["messages:send"];
    const userId = "user-123";
    const tokenName = "my-token";

    function setupSuccessfulInsert(expiresAt?: Date | null) {
      const createdAt = new Date(NOW);
      mockDbInsert({
        id: "token-id-1",
        name: tokenName,
        tokenPrefix: MOCK_PREFIX,
        tokenHash: MOCK_HASH,
        scopes: validScopes,
        createdAt,
        expiresAt: expiresAt ?? null,
        lastUsedAt: null,
        revokedAt: null,
      });
    }

    it("should generate a token with cmc_ prefix", async () => {
      setupSuccessfulInsert();

      const result = await tokenService.generateToken(
        userId,
        tokenName,
        validScopes,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.token).toMatch(/^cmc_/);
      }
    });

    it("should return token that is ~70 chars long", async () => {
      setupSuccessfulInsert();

      const result = await tokenService.generateToken(
        userId,
        tokenName,
        validScopes,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.token.length).toBeGreaterThanOrEqual(60);
        expect(result.value.token.length).toBeLessThanOrEqual(75);
      }
    });

    it("should store SHA-256 hash (not raw token)", async () => {
      setupSuccessfulInsert();

      await tokenService.generateToken(userId, tokenName, validScopes);

      const insertCall = (db.insert as any).mock.results[0].value;
      const valuesCall = insertCall.values.mock.calls[0][0];

      expect(valuesCall.tokenHash).toBe(MOCK_HASH);
      expect(valuesCall.tokenHash).not.toBe(MOCK_FULL_TOKEN);
      expect(valuesCall.tokenHash).toHaveLength(64);
    });

    it("should store first 8 chars of body as prefix", async () => {
      setupSuccessfulInsert();

      await tokenService.generateToken(userId, tokenName, validScopes);

      const insertCall = (db.insert as any).mock.results[0].value;
      const valuesCall = insertCall.values.mock.calls[0][0];

      expect(valuesCall.tokenPrefix).toBe(MOCK_PREFIX);
      expect(valuesCall.tokenPrefix).toHaveLength(8);
    });

    it("should reject empty scopes array", async () => {
      const result = await tokenService.generateToken(userId, tokenName, []);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_SCOPE");
        expect(result.error.message).toContain("At least one scope");
      }
    });

    it("should reject invalid scope names", async () => {
      const result = await tokenService.generateToken(userId, tokenName, [
        "invalid:scope",
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_SCOPE");
        expect(result.error.message).toContain("invalid:scope");
      }
    });

    it("should reject expired expiresAt (in the past)", async () => {
      const pastDate = new Date(NOW.getTime() - 60_000);

      const result = await tokenService.generateToken(
        userId,
        tokenName,
        validScopes,
        pastDate,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_EXPIRY");
        expect(result.error.message).toContain("future");
      }
    });

    it("should reject expiresAt beyond 365 days", async () => {
      const tooFar = new Date(NOW.getTime() + 366 * 24 * 60 * 60 * 1000);

      const result = await tokenService.generateToken(
        userId,
        tokenName,
        validScopes,
        tooFar,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_EXPIRY");
        expect(result.error.message).toContain("365");
      }
    });

    it("should accept valid expiresAt within range", async () => {
      const validExpiry = new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
      setupSuccessfulInsert(validExpiry);

      const result = await tokenService.generateToken(
        userId,
        tokenName,
        validScopes,
        validExpiry,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.expiresAt).toBe(validExpiry.toISOString());
      }
    });

    it("should accept token without expiry", async () => {
      setupSuccessfulInsert(null);

      const result = await tokenService.generateToken(
        userId,
        tokenName,
        validScopes,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.expiresAt).toBeNull();
      }
    });
  });

  describe("verifyToken", () => {
    function makeCandidateRow(overrides: Record<string, unknown> = {}) {
      return {
        id: "token-id-1",
        userId: "user-123",
        name: "my-token",
        tokenPrefix: MOCK_PREFIX,
        tokenHash: MOCK_HASH,
        scopes: ["messages:send", "messages:read"],
        createdAt: new Date(NOW),
        lastUsedAt: null,
        expiresAt: new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000),
        revokedAt: null,
        ...overrides,
      };
    }

    it("should verify a valid token", async () => {
      mockDbSelectMany([makeCandidateRow()]);
      mockDbUpdate();

      const result = await tokenService.verifyToken(MOCK_FULL_TOKEN);

      expect(result.ok).toBe(true);
    });

    it("should return userId and scopes on success", async () => {
      const row = makeCandidateRow();
      mockDbSelectMany([row]);
      mockDbUpdate();

      const result = await tokenService.verifyToken(MOCK_FULL_TOKEN);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.userId).toBe("user-123");
        expect(result.value.scopes).toEqual(["messages:send", "messages:read"]);
        expect(result.value.tokenId).toBe("token-id-1");
      }
    });

    it("should reject token without cmc_ prefix", async () => {
      const result = await tokenService.verifyToken("invalid_token_here");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
        expect(result.error.message).toContain("Invalid token format");
      }
    });

    it("should reject token with wrong hash (not found in DB)", async () => {
      mockDbSelectMany([makeCandidateRow({ tokenHash: "a".repeat(64) })]);

      const result = await tokenService.verifyToken(MOCK_FULL_TOKEN);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });

    it("should reject expired token", async () => {
      const expiredDate = new Date(NOW.getTime() - 60_000);
      mockDbSelectMany([makeCandidateRow({ expiresAt: expiredDate })]);

      const result = await tokenService.verifyToken(MOCK_FULL_TOKEN);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_EXPIRED");
      }
    });

    it("should fire-and-forget update to last_used_at", async () => {
      mockDbSelectMany([makeCandidateRow()]);
      mockDbUpdate();

      await tokenService.verifyToken(MOCK_FULL_TOKEN);

      expect(db.update).toHaveBeenCalled();
    });

    it("should reject revoked token (filtered by WHERE clause)", async () => {
      mockDbSelectMany([]);

      const result = await tokenService.verifyToken(MOCK_FULL_TOKEN);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_INVALID");
      }
    });
  });

  describe("listTokens", () => {
    it("should return only non-revoked tokens for the user", async () => {
      const rows = [
        {
          id: "token-1",
          userId: "user-123",
          name: "Token A",
          tokenPrefix: "abcd1234",
          tokenHash: "hash-a",
          scopes: ["messages:send"],
          createdAt: new Date("2025-05-01T00:00:00Z"),
          lastUsedAt: null,
          expiresAt: null,
          revokedAt: null,
        },
        {
          id: "token-2",
          userId: "user-123",
          name: "Token B",
          tokenPrefix: "efgh5678",
          tokenHash: "hash-b",
          scopes: ["channels:read", "ws:connect"],
          createdAt: new Date("2025-05-15T00:00:00Z"),
          lastUsedAt: new Date("2025-05-20T10:00:00Z"),
          expiresAt: new Date("2025-12-01T00:00:00Z"),
          revokedAt: null,
        },
      ];

      mockDbSelectMany(rows);

      const result = await tokenService.listTokens("user-123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value[0]!.name).toBe("Token A");
        expect(result.value[1]!.name).toBe("Token B");
      }
    });

    it("should return tokens without full token/hash (just prefix)", async () => {
      const rows = [
        {
          id: "token-1",
          userId: "user-123",
          name: "Token A",
          tokenPrefix: "abcd1234",
          tokenHash: "some-sha256-hash",
          scopes: ["messages:send"],
          createdAt: new Date("2025-05-01T00:00:00Z"),
          lastUsedAt: null,
          expiresAt: null,
          revokedAt: null,
        },
      ];

      mockDbSelectMany(rows);

      const result = await tokenService.listTokens("user-123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        const token = result.value[0]!;
        expect(token.prefix).toBe("abcd1234");
        expect((token as any).tokenHash).toBeUndefined();
        expect((token as any).token).toBeUndefined();
      }
    });

    it("should format dates as ISO strings", async () => {
      const createdAt = new Date("2025-05-01T00:00:00Z");
      const lastUsedAt = new Date("2025-05-20T10:00:00Z");
      const expiresAt = new Date("2025-12-01T00:00:00Z");

      const rows = [
        {
          id: "token-1",
          userId: "user-123",
          name: "Token A",
          tokenPrefix: "abcd1234",
          tokenHash: "hash-a",
          scopes: ["messages:send"],
          createdAt,
          lastUsedAt,
          expiresAt,
          revokedAt: null,
        },
      ];

      mockDbSelectMany(rows);

      const result = await tokenService.listTokens("user-123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        const token = result.value[0]!;
        expect(token.createdAt).toBe(createdAt.toISOString());
        expect(token.lastUsedAt).toBe(lastUsedAt.toISOString());
        expect(token.expiresAt).toBe(expiresAt.toISOString());
      }
    });
  });

  describe("revokeToken", () => {
    function setupSelectForRevoke(row: Record<string, unknown> | null) {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(row ? [row] : []),
        }),
      });
    }

    const validRow = {
      id: "token-1",
      userId: "user-123",
      name: "Token A",
      tokenPrefix: "abcd1234",
      tokenHash: "hash-a",
      scopes: ["messages:send"],
      createdAt: new Date(),
      lastUsedAt: null,
      expiresAt: null,
      revokedAt: null,
    };

    it("should set revokedAt on the token", async () => {
      setupSelectForRevoke(validRow);
      mockDbUpdate();

      const result = await tokenService.revokeToken("token-1", "user-123");

      expect(result.ok).toBe(true);
      expect(db.update).toHaveBeenCalled();
    });

    it("should return error if token not found", async () => {
      setupSelectForRevoke(null);

      const result = await tokenService.revokeToken(
        "nonexistent-token",
        "user-123",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_NOT_FOUND");
      }
    });

    it("should return error if token belongs to different user", async () => {
      setupSelectForRevoke(null);

      const result = await tokenService.revokeToken(
        "token-1",
        "different-user",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_NOT_FOUND");
      }
    });

    it("should return error if token already revoked", async () => {
      setupSelectForRevoke({
        ...validRow,
        revokedAt: new Date("2025-05-30T00:00:00Z"),
      });

      const result = await tokenService.revokeToken("token-1", "user-123");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("TOKEN_ALREADY_REVOKED");
      }
    });
  });

  describe("structured log emission", () => {
    it("should emit 'API token created' info log on generateToken success", async () => {
      const createdAt = new Date(NOW);
      mockDbInsert({
        id: "token-log-1",
        name: "log-test-token",
        tokenPrefix: MOCK_PREFIX,
        tokenHash: MOCK_HASH,
        scopes: ["messages:send"],
        createdAt,
        expiresAt: null,
        lastUsedAt: null,
        revokedAt: null,
      });

      const result = await tokenService.generateToken(
        "user-log-test",
        "log-test-token",
        ["messages:send"],
      );

      expect(result.ok).toBe(true);
      expect(mockLogger.info).toHaveBeenCalledWith(
        "API token created",
        expect.objectContaining({
          userId: "user-log-test",
          tokenId: "token-log-1",
          name: "log-test-token",
        }),
      );
    });

    it("should NOT emit 'API token created' log on validation failure", async () => {
      await tokenService.generateToken("user-123", "my-token", []);

      expect(mockLogger.info).not.toHaveBeenCalledWith(
        "API token created",
        expect.anything(),
      );
    });

    it("should emit 'API token revoked' info log on revokeToken success", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([
            {
              id: "token-rev-1",
              userId: "user-rev-test",
              name: "Token A",
              tokenPrefix: "abcd1234",
              tokenHash: "hash-a",
              scopes: ["messages:send"],
              createdAt: new Date(),
              lastUsedAt: null,
              expiresAt: null,
              revokedAt: null,
            },
          ]),
        }),
      });
      mockDbUpdate();

      const result = await tokenService.revokeToken(
        "token-rev-1",
        "user-rev-test",
      );

      expect(result.ok).toBe(true);
      expect(mockLogger.info).toHaveBeenCalledWith(
        "API token revoked",
        expect.objectContaining({
          userId: "user-rev-test",
          tokenId: "token-rev-1",
        }),
      );
    });

    it("should NOT emit 'API token revoked' log when token is not found", async () => {
      (db.select as any).mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      });

      await tokenService.revokeToken("nonexistent", "user-123");

      expect(mockLogger.info).not.toHaveBeenCalledWith(
        "API token revoked",
        expect.anything(),
      );
    });
  });
});
