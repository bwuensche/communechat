// Server service tests - getInviteDetails function
// Tests for invite preview functionality (no auth required)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn().mockResolvedValue([]),
      })),
    })),
    query: {
      invites: {
        findFirst: vi.fn(),
      },
      servers: {
        findFirst: vi.fn(),
      },
      members: {
        findFirst: vi.fn(),
      },
    },
  },
  invites: {
    code: "code",
    serverId: "serverId",
    expiresAt: "expiresAt",
    maxUses: "maxUses",
    uses: "uses",
  },
  servers: {
    id: "id",
    deletedAt: "deletedAt",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
}));

// Import after mocking
import { getInviteDetails } from "./server-service";

describe("Server Service - getInviteDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getInviteDetails", () => {
    it("should return INVITE_NOT_FOUND for invalid code", async () => {
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await getInviteDetails("invalid-code");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVITE_NOT_FOUND");
        expect(result.error.message).toBe("Invalid invite code");
      }
    });

    it("should return INVITE_EXPIRED for expired invites", async () => {
      const expiredDate = new Date(Date.now() - 1000 * 60 * 60); // 1 hour ago
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "abc123",
        serverId: "server-1",
        expiresAt: expiredDate,
        maxUses: null,
        uses: 0,
      });

      const result = await getInviteDetails("abc123");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVITE_EXPIRED");
        expect(result.error.message).toBe("This invite has expired");
      }
    });

    it("should return INVITE_EXHAUSTED when max uses reached", async () => {
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "abc123",
        serverId: "server-1",
        expiresAt: null,
        maxUses: 5,
        uses: 5,
      });

      const result = await getInviteDetails("abc123");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVITE_EXHAUSTED");
        expect(result.error.message).toBe("This invite has been used up");
      }
    });

    it("should return SERVER_NOT_FOUND for deleted server", async () => {
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "abc123",
        serverId: "server-1",
        expiresAt: null,
        maxUses: null,
        uses: 0,
      });

      (
        db.query.servers.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const result = await getInviteDetails("abc123");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SERVER_NOT_FOUND");
      }
    });

    it("should return server details for valid invite", async () => {
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "abc123",
        serverId: "server-1",
        expiresAt: null,
        maxUses: 10,
        uses: 3,
      });

      (
        db.query.servers.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "server-1",
        name: "Test Server",
        iconUrl: "https://example.com/icon.png",
        description: "A test server",
        ownerId: "owner-1",
        deletedAt: null,
      });

      // Mock member count query
      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 42 }]),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await getInviteDetails("abc123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.server.id).toBe("server-1");
        expect(result.value.server.name).toBe("Test Server");
        expect(result.value.server.iconUrl).toBe(
          "https://example.com/icon.png",
        );
        expect(result.value.server.description).toBe("A test server");
        expect(result.value.server.memberCount).toBe(42);
        expect(result.value.invite.code).toBe("abc123");
        expect(result.value.invite.expiresAt).toBeNull();
      }
    });

    it("should return server details with null icon and description", async () => {
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "xyz789",
        serverId: "server-2",
        expiresAt: null,
        maxUses: null,
        uses: 0,
      });

      (
        db.query.servers.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "server-2",
        name: "Minimal Server",
        iconUrl: null,
        description: null,
        ownerId: "owner-2",
        deletedAt: null,
      });

      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await getInviteDetails("xyz789");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.server.iconUrl).toBeNull();
        expect(result.value.server.description).toBeNull();
        expect(result.value.server.memberCount).toBe(1);
      }
    });

    it("should accept invite with future expiration date", async () => {
      const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24); // 1 day from now
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "future123",
        serverId: "server-1",
        expiresAt: futureDate,
        maxUses: null,
        uses: 0,
      });

      (
        db.query.servers.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "server-1",
        name: "Test Server",
        iconUrl: null,
        description: null,
        ownerId: "owner-1",
        deletedAt: null,
      });

      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 5 }]),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await getInviteDetails("future123");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.invite.expiresAt).toEqual(futureDate);
      }
    });

    it("should accept invite with uses less than maxUses", async () => {
      (
        db.query.invites.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "invite-1",
        code: "limited123",
        serverId: "server-1",
        expiresAt: null,
        maxUses: 10,
        uses: 9, // One use remaining
      });

      (
        db.query.servers.findFirst as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "server-1",
        name: "Test Server",
        iconUrl: null,
        description: null,
        ownerId: "owner-1",
        deletedAt: null,
      });

      const mockSelect = vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 10 }]),
        }),
      });
      (db.select as ReturnType<typeof vi.fn>).mockImplementation(mockSelect);

      const result = await getInviteDetails("limited123");

      expect(result.ok).toBe(true);
    });
  });
});
