// Soundboard service tests (F027)

import { describe, it, expect, beforeEach, vi } from "vitest";
import * as soundboardService from "./service";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      servers: {
        findFirst: vi.fn(),
      },
      serverSounds: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      userSoundFavorites: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      members: {
        findFirst: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
    },
  },
  servers: {
    id: "id",
  },
  serverSounds: {
    id: "id",
    serverId: "serverId",
    name: "name",
    playCount: "playCount",
  },
  userSoundFavorites: {
    soundId: "soundId",
    userId: "userId",
    serverId: "serverId",
  },
  members: {
    serverId: "serverId",
    userId: "userId",
  },
  memberRoles: {
    userId: "userId",
    serverId: "serverId",
    roleId: "roleId",
  },
  roles: {
    id: "id",
    permissions: "permissions",
    isDefault: "isDefault",
  },
}));

// Mock S3 module
vi.mock("../../platform/s3", () => ({
  uploadFile: vi.fn().mockResolvedValue(undefined),
  deleteFile: vi.fn().mockResolvedValue(undefined),
  getFileUrl: vi.fn(async (key: string) => `https://cdn.example.com/${key}`),
}));

// Mock audio utilities
vi.mock("../../platform/audio", () => ({
  validateSoundboardAudio: vi.fn().mockResolvedValue({
    ok: true,
    metadata: { duration: 2000, format: "mp3", channels: 2, sampleRate: 44100 },
  }),
  getAudioExtension: vi.fn().mockReturnValue("mp3"),
  getValidationErrorMessage: vi.fn((error) => error.message),
}));

// Mock permissions
vi.mock("../../platform/permissions", () => ({
  checkUseSoundboardPermission: vi.fn().mockResolvedValue({
    ok: true,
    value: {
      isMember: true,
      permissions: BigInt(0),
      roleIds: [],
      highestPosition: 0,
    },
  }),
  checkManageSoundboardPermission: vi.fn().mockResolvedValue({
    ok: true,
    value: {
      isMember: true,
      permissions: BigInt(0),
      roleIds: [],
      highestPosition: 0,
    },
  }),
  checkMembership: vi.fn().mockResolvedValue({ ok: true, value: true }),
}));

// Mock data
const mockServer = {
  id: "server-1",
  name: "Test Server",
  ownerId: "user-1",
  agentsEnabled: true,
  maxAgentsPerUser: 5,
  createdAt: new Date("2024-01-01"),
  updatedAt: new Date("2024-01-01"),
  iconUrl: null,
  iconKey: null,
  description: null,
  deletedAt: null,
  settings: {},
};

const mockSound = {
  id: "sound-1",
  serverId: "server-1",
  name: "Airhorn",
  filename: "airhorn.mp3",
  s3Key: "sounds/server-1/sound-1.mp3",
  duration: 2000,
  size: 50000,
  contentType: "audio/mpeg",
  uploaderId: "user-1",
  volume: 100,
  playCount: 10,
  createdAt: new Date("2024-01-01"),
};

const mockFavorite = {
  soundId: "sound-1",
  userId: "user-1",
  serverId: "server-1",
  createdAt: new Date("2024-01-01"),
};

describe("Soundboard Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getSounds", () => {
    it("should return sounds for a server", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findMany).mockResolvedValue([mockSound]);

      const result = await soundboardService.getSounds("server-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(1);
        expect(result.value[0]!.name).toBe("Airhorn");
        expect(result.value[0]!.url).toBe("/api/v1/sounds/sound-1/content");
      }
    });

    it("should return error when user lacks permission", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Missing USE_SOUNDBOARD permission",
        },
      });

      const result = await soundboardService.getSounds("server-1", "user-2");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("getSound", () => {
    it("should return a single sound by ID", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);

      const result = await soundboardService.getSound("sound-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.name).toBe("Airhorn");
        expect(result.value.id).toBe("sound-1");
      }
    });

    it("should return error when sound not found", async () => {
      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(undefined);

      const result = await soundboardService.getSound("nonexistent", "user-1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SOUND_NOT_FOUND");
      }
    });
  });

  describe("deleteSound", () => {
    it("should allow owner to delete their sound", async () => {
      const { checkMembership } = await import("../../platform/permissions");
      vi.mocked(checkMembership).mockResolvedValue({ ok: true, value: true });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);

      // Mock delete chain
      const mockDelete = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });
      vi.mocked(db.delete).mockImplementation(mockDelete);

      const result = await soundboardService.deleteSound("sound-1", "user-1");

      expect(result.ok).toBe(true);
    });

    it("should allow admin to delete any sound", async () => {
      const { checkManageSoundboardPermission, checkMembership } =
        await import("../../platform/permissions");
      vi.mocked(checkManageSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);

      // Mock delete chain
      const mockDelete = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });
      vi.mocked(db.delete).mockImplementation(mockDelete);

      // Different user (not owner)
      const result = await soundboardService.deleteSound("sound-1", "user-2");

      expect(result.ok).toBe(true);
    });

    it("should deny deletion without permission", async () => {
      const { checkManageSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkManageSoundboardPermission).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue({
        ...mockSound,
        uploaderId: "different-user", // Not the requesting user
      });

      // Different user (not owner, no permission)
      const result = await soundboardService.deleteSound("sound-1", "user-2");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return error when sound not found", async () => {
      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(undefined);

      const result = await soundboardService.deleteSound(
        "nonexistent",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SOUND_NOT_FOUND");
      }
    });
  });

  describe("recordPlayback", () => {
    it("should increment play count", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);

      // Mock update chain
      const mockUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });
      vi.mocked(db.update).mockImplementation(mockUpdate);

      const result = await soundboardService.recordPlayback(
        "sound-1",
        "user-1",
      );

      expect(result.ok).toBe(true);
      expect(db.update).toHaveBeenCalled();
    });

    it("should return error when sound not found", async () => {
      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(undefined);

      const result = await soundboardService.recordPlayback(
        "nonexistent",
        "user-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SOUND_NOT_FOUND");
      }
    });
  });

  describe("addFavorite", () => {
    it("should add sound to favorites", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);
      vi.mocked(db.query.userSoundFavorites.findFirst).mockResolvedValue(
        undefined,
      );

      // Mock insert chain
      const mockInsert = vi.fn().mockReturnValue({
        values: vi.fn().mockResolvedValue(undefined),
      });
      vi.mocked(db.insert).mockImplementation(mockInsert);

      const result = await soundboardService.addFavorite("sound-1", "user-1");

      expect(result.ok).toBe(true);
      expect(db.insert).toHaveBeenCalled();
    });

    it("should return ok if already favorited", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);
      vi.mocked(db.query.userSoundFavorites.findFirst).mockResolvedValue(
        mockFavorite,
      );

      const result = await soundboardService.addFavorite("sound-1", "user-1");

      expect(result.ok).toBe(true);
      // Should not call insert since already favorited
      expect(db.insert).not.toHaveBeenCalled();
    });
  });

  describe("removeFavorite", () => {
    it("should remove sound from favorites", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound);

      // Mock delete chain
      const mockDelete = vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });
      vi.mocked(db.delete).mockImplementation(mockDelete);

      const result = await soundboardService.removeFavorite(
        "sound-1",
        "user-1",
      );

      expect(result.ok).toBe(true);
      expect(db.delete).toHaveBeenCalled();
    });
  });

  describe("getFavorites", () => {
    it("should return user favorites for a server", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      vi.mocked(db.query.userSoundFavorites.findMany).mockResolvedValue([
        mockFavorite,
      ]);

      const result = await soundboardService.getFavorites("server-1", "user-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toContain("sound-1");
      }
    });

    it("should return error when permission denied", async () => {
      const { checkUseSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkUseSoundboardPermission).mockResolvedValue({
        ok: false,
        error: { code: "PERMISSION_DENIED", message: "Missing permission" },
      });

      const result = await soundboardService.getFavorites("server-1", "user-2");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("uploadSound", () => {
    it("should reject when server not found", async () => {
      vi.mocked(db.query.servers.findFirst).mockResolvedValue(undefined);

      const mockFile = new File(["audio data"], "test.mp3", {
        type: "audio/mpeg",
      });
      const result = await soundboardService.uploadSound(
        "server-1",
        "user-1",
        mockFile,
        "Test Sound",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("SERVER_NOT_FOUND");
      }
    });

    it("should reject when permission denied", async () => {
      const { checkManageSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkManageSoundboardPermission).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "Missing MANAGE_SOUNDBOARD permission",
        },
      });

      vi.mocked(db.query.servers.findFirst).mockResolvedValue(mockServer);

      const mockFile = new File(["audio data"], "test.mp3", {
        type: "audio/mpeg",
      });
      const result = await soundboardService.uploadSound(
        "server-1",
        "user-1",
        mockFile,
        "Test Sound",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should reject invalid audio file", async () => {
      const { checkManageSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkManageSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      const { validateSoundboardAudio } = await import("../../platform/audio");
      vi.mocked(validateSoundboardAudio).mockResolvedValue({
        ok: false,
        error: {
          code: "INVALID_TYPE",
          allowedTypes: ["audio/mpeg", "audio/wav"],
          actualType: "text/plain",
        },
      });

      vi.mocked(db.query.servers.findFirst).mockResolvedValue(mockServer);

      const mockFile = new File(["not audio"], "test.txt", {
        type: "text/plain",
      });
      const result = await soundboardService.uploadSound(
        "server-1",
        "user-1",
        mockFile,
        "Test Sound",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_TYPE");
      }
    });

    it("should reject duplicate sound name", async () => {
      const { checkManageSoundboardPermission } =
        await import("../../platform/permissions");
      vi.mocked(checkManageSoundboardPermission).mockResolvedValue({
        ok: true,
        value: {
          isMember: true,
          permissions: BigInt(0),
          roleIds: [],
          highestPosition: 0,
        },
      });

      const { validateSoundboardAudio } = await import("../../platform/audio");
      vi.mocked(validateSoundboardAudio).mockResolvedValue({
        ok: true,
        metadata: {
          duration: 2000,
          format: "mp3",
          channels: 2,
          sampleRate: 44100,
        },
      });

      vi.mocked(db.query.servers.findFirst).mockResolvedValue(mockServer);
      vi.mocked(db.query.serverSounds.findFirst).mockResolvedValue(mockSound); // Existing sound with same name

      const mockFile = new File(["audio data"], "test.mp3", {
        type: "audio/mpeg",
      });
      const result = await soundboardService.uploadSound(
        "server-1",
        "user-1",
        mockFile,
        "Airhorn",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NAME_EXISTS");
      }
    });
  });
});
