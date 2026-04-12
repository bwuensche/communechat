// File service tests (F009)

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as fileService from "./service";
import { db } from "@commune/db";
import { Permissions } from "@commune/types";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    query: {
      channels: {
        findFirst: vi.fn(),
      },
      members: {
        findFirst: vi.fn(),
      },
      files: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      roles: {
        findFirst: vi.fn(),
      },
    },
  },
  files: {
    id: "id",
    uploaderId: "uploaderId",
    channelId: "channelId",
    messageId: "messageId",
    filename: "filename",
    size: "size",
    contentType: "contentType",
    s3Key: "s3Key",
    width: "width",
    height: "height",
    thumbnailKey: "thumbnailKey",
    createdAt: "createdAt",
  },
  channels: {
    id: "id",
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

import {
  deleteFile as deleteFromS3,
  uploadFile as uploadToS3,
} from "../../platform/s3";

// Mock the S3 module
vi.mock("../../platform/s3", () => ({
  uploadFile: vi.fn().mockResolvedValue(undefined),
  deleteFile: vi.fn().mockResolvedValue(undefined),
  getFileUrl: vi.fn(async (key: string) => `https://cdn.example.com/${key}`),
  MAX_FILE_SIZE: 25 * 1024 * 1024,
  ALLOWED_FILE_TYPES: [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "application/pdf",
    "text/plain",
    "text/markdown",
    "application/json",
    "application/x-ndjson",
    "application/zip",
    "application/x-zip-compressed",
    "text/yaml",
    "application/xml",
    "text/xml",
  ],
  UploadError: class UploadError extends Error {
    code: string;
    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  },
}));

// Mock the image module
vi.mock("../../platform/image", () => ({
  isImage: vi.fn((type: string) => type.startsWith("image/")),
  getImageDimensions: vi.fn().mockResolvedValue({ width: 800, height: 600 }),
  generateThumbnail: vi.fn().mockResolvedValue({
    buffer: Buffer.from("thumbnail"),
    width: 400,
    height: 300,
  }),
}));

// Mock the permissions module
vi.mock("../../platform/permissions", () => ({
  checkAttachFilesPermission: vi.fn(),
  checkMembership: vi.fn(),
  checkManageMessagesPermission: vi.fn(),
  checkChannelPermission: vi.fn(),
}));

// Mock settings services (F053)
vi.mock("../servers/settings-service", () => ({
  getServerSettings: vi.fn().mockResolvedValue({
    ok: true,
    value: {
      maxScreenShareQuality: "1440p60",
      fileUploadMaxSizeMb: 25,
      screenShareEnabled: true,
      fileUploadEnabled: true,
    },
  }),
}));

vi.mock("../admin/settings-service", () => ({
  getPlatformSettings: vi.fn().mockResolvedValue({
    maxScreenShareQuality: "1440p60",
    fileUploadMaxSizeMb: 25,
  }),
}));

import {
  checkAttachFilesPermission,
  checkMembership,
  checkManageMessagesPermission,
  checkChannelPermission,
} from "../../platform/permissions";

describe("File Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("uploadFileToChannel", () => {
    it("should deny upload without ATTACH_FILES permission", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock permission check failure
      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You need ATTACH_FILES permission",
        },
      });

      const file = new File(["test content"], "test.png", {
        type: "image/png",
      });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should reject file exceeding size limit", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock permission check success
      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Create large file (> 25MB)
      const largeContent = new Uint8Array(26 * 1024 * 1024);
      const file = new File([largeContent], "large.png", { type: "image/png" });

      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("FILE_TOO_LARGE");
      }
    });

    it("should reject unsupported file type", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock permission check success
      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      const file = new File(["test"], "test.exe", {
        type: "application/x-msdownload",
      });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_TYPE");
      }
    });

    it.each([
      { name: "readme.md", type: "text/markdown", label: "markdown" },
      { name: "data.json", type: "application/json", label: "JSON" },
      { name: "logs.jsonl", type: "application/x-ndjson", label: "JSONL" },
      { name: "config.yaml", type: "text/yaml", label: "YAML" },
      { name: "data.xml", type: "application/xml", label: "XML" },
      { name: "feed.xml", type: "text/xml", label: "XML (text/xml)" },
    ])("should accept $label files", async ({ name, type }) => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "file1",
              uploaderId: "user1",
              channelId: "channel1",
              messageId: null,
              filename: name,
              size: 100,
              contentType: type,
              s3Key: `files/channel1/abc123.${name.split(".").pop()}`,
              width: null,
              height: null,
              thumbnailKey: null,
              createdAt: new Date(),
            },
          ]),
        }),
      });

      const file = new File(["test content"], name, { type });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.filename).toBe(name);
        expect(result.value.contentType).toBe(type);
      }
    });

    it.each([
      {
        name: "notes.txt",
        reportedType: "application/x-bun-formdata",
        expectedType: "text/plain",
        label: "TXT by extension when parser MIME is unexpected",
      },
      {
        name: "data.json",
        reportedType: "application/x-bun-formdata",
        expectedType: "application/json",
        label: "JSON by extension when parser MIME is unexpected",
      },
      {
        name: "notes.txt",
        reportedType: "text/plain; charset=utf-8",
        expectedType: "text/plain",
        label: "normalized text MIME with parameters",
      },
    ])("should accept $label", async ({ name, reportedType, expectedType }) => {
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      const values = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          {
            id: "file1",
            uploaderId: "user1",
            channelId: "channel1",
            messageId: null,
            filename: name,
            size: 12,
            contentType: expectedType,
            s3Key: `files/channel1/abc123.${name.split(".").pop()}`,
            width: null,
            height: null,
            thumbnailKey: null,
            createdAt: new Date(),
          },
        ]),
      });

      (db.insert as any).mockReturnValue({ values });

      const file = new File(["test content"], name, { type: reportedType });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(true);
      expect(values).toHaveBeenCalledWith(
        expect.objectContaining({ contentType: expectedType }),
      );
      expect(uploadToS3 as any).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.stringContaining(`.${name.split(".").pop()}`),
        expectedType,
      );

      if (result.ok) {
        expect(result.value.contentType).toBe(expectedType);
      }
    });

    it("should return CHANNEL_NOT_FOUND for invalid channel", async () => {
      // Mock no channel
      (db.query.channels.findFirst as any).mockResolvedValue(null);

      const file = new File(["test content"], "test.png", {
        type: "image/png",
      });
      const result = await fileService.uploadFileToChannel(
        "invalidChannel",
        "user1",
        file,
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CHANNEL_NOT_FOUND");
      }
    });

    it("should upload file successfully with ATTACH_FILES permission", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock permission check success
      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock insert returning file record
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "file1",
              uploaderId: "user1",
              channelId: "channel1",
              messageId: null,
              filename: "test.png",
              size: 12,
              contentType: "image/png",
              s3Key: "files/channel1/abc123.png",
              width: 800,
              height: 600,
              thumbnailKey: "thumbnails/channel1/abc123.jpg",
              createdAt: new Date(),
            },
          ]),
        }),
      });

      const file = new File(["test content"], "test.png", {
        type: "image/png",
      });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("file1");
        expect(result.value.filename).toBe("test.png");
        expect(result.value.width).toBe(800);
        expect(result.value.height).toBe(600);
        expect(result.value.thumbnailUrl).toBeDefined();
      }
    });
  });

  describe("getFile", () => {
    it("should return FILE_NOT_FOUND for invalid file ID", async () => {
      // Mock no file found
      (db.query.files.findFirst as any).mockResolvedValue(null);

      const result = await fileService.getFile("invalidFile", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("FILE_NOT_FOUND");
      }
    });

    it("should deny access for non-members", async () => {
      // Mock file with channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: 800,
        height: 600,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership check failure
      (checkMembership as any).mockResolvedValue({
        ok: false,
        error: {
          code: "NOT_MEMBER",
          message: "You are not a member of this server",
        },
      });

      const result = await fileService.getFile("file1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });

    it("should return file with signed URL for members with VIEW_CHANNELS", async () => {
      // Mock file with channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: 800,
        height: 600,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership check success
      (checkMembership as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock channel permission check success
      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      const result = await fileService.getFile("file1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("file1");
        expect(result.value.url).toBe("/api/v1/files/file1/content");
      }
    });

    it("should deny access when user lacks VIEW_CHANNELS for the file channel", async () => {
      // Mock file with channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: 800,
        height: 600,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership check success
      (checkMembership as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock channel permission check failure
      (checkChannelPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to view files in this channel",
        },
      });

      const result = await fileService.getFile("file1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return file without channel permission check when file has no channelId", async () => {
      // Mock file without channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: null,
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/orphaned/abc.png",
        width: 800,
        height: 600,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      const result = await fileService.getFile("file1", "user1");

      expect(result.ok).toBe(true);
      // No channel permission check should have been called
      expect(checkMembership).not.toHaveBeenCalled();
      expect(checkChannelPermission).not.toHaveBeenCalled();
    });
  });

  describe("getFileWithKey", () => {
    it("should return PERMISSION_DENIED when user lacks VIEW_CHANNELS", async () => {
      // Mock file with channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: null,
        height: null,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership check success
      (checkMembership as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock channel permission check failure
      (checkChannelPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You do not have permission to view files in this channel",
        },
      });

      const result = await fileService.getFileWithKey("file1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });

    it("should return file data when user has VIEW_CHANNELS", async () => {
      // Mock file with channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: null,
        height: null,
        thumbnailKey: "thumbnails/channel1/abc.jpg",
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock membership check success
      (checkMembership as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock channel permission check success
      (checkChannelPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      const result = await fileService.getFileWithKey("file1", "user1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.s3Key).toBe("files/channel1/abc.png");
        expect(result.value.thumbnailKey).toBe("thumbnails/channel1/abc.jpg");
        expect(result.value.contentType).toBe("image/png");
        expect(result.value.filename).toBe("test.png");
      }
    });

    it("should skip channel permission check when file has no channelId", async () => {
      // Mock file without channel
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: null,
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/orphaned/abc.png",
        width: null,
        height: null,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      const result = await fileService.getFileWithKey("file1", "user1");

      expect(result.ok).toBe(true);
      expect(checkMembership).not.toHaveBeenCalled();
      expect(checkChannelPermission).not.toHaveBeenCalled();
    });
  });

  describe("deleteFileRecord", () => {
    it("should return FILE_NOT_FOUND for invalid file ID", async () => {
      // Mock no file found
      (db.query.files.findFirst as any).mockResolvedValue(null);

      const result = await fileService.deleteFileRecord("invalidFile", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("FILE_NOT_FOUND");
      }
    });

    it("should allow owner to delete their own file", async () => {
      // Mock file owned by user
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user1",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: null,
        height: null,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock delete
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await fileService.deleteFileRecord("file1", "user1");

      expect(result.ok).toBe(true);
    });

    it("should allow user with MANAGE_MESSAGES to delete other users files", async () => {
      // Mock file owned by another user
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: null,
        height: null,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock MANAGE_MESSAGES permission success
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock delete
      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      const result = await fileService.deleteFileRecord("file1", "user1");

      expect(result.ok).toBe(true);
    });

    it("should deny deletion without permission or ownership", async () => {
      // Mock file owned by another user
      (db.query.files.findFirst as any).mockResolvedValue({
        id: "file1",
        uploaderId: "user2",
        channelId: "channel1",
        messageId: null,
        filename: "test.png",
        size: 12,
        contentType: "image/png",
        s3Key: "files/channel1/abc.png",
        width: null,
        height: null,
        thumbnailKey: null,
        createdAt: new Date(),
      });

      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock MANAGE_MESSAGES permission failure
      (checkManageMessagesPermission as any).mockResolvedValue({
        ok: false,
        error: {
          code: "PERMISSION_DENIED",
          message: "You need MANAGE_MESSAGES permission",
        },
      });

      const result = await fileService.deleteFileRecord("file1", "user1");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
      }
    });
  });

  describe("linkFilesToMessage", () => {
    it("should return empty array for empty fileIds", async () => {
      const result = await fileService.linkFilesToMessage([], "message1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
    });

    it("should link files to message successfully", async () => {
      // Mock update
      (db.update as any).mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      });

      // Mock findMany returning updated files
      (db.query.files.findMany as any).mockResolvedValue([
        {
          id: "file1",
          uploaderId: "user1",
          channelId: "channel1",
          messageId: "message1",
          filename: "test1.png",
          size: 12,
          contentType: "image/png",
          s3Key: "files/channel1/abc.png",
          width: 800,
          height: 600,
          thumbnailKey: null,
          createdAt: new Date(),
        },
        {
          id: "file2",
          uploaderId: "user1",
          channelId: "channel1",
          messageId: "message1",
          filename: "test2.pdf",
          size: 5000,
          contentType: "application/pdf",
          s3Key: "files/channel1/def.pdf",
          width: null,
          height: null,
          thumbnailKey: null,
          createdAt: new Date(),
        },
      ]);

      const result = await fileService.linkFilesToMessage(
        ["file1", "file2"],
        "message1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toHaveLength(2);
        expect(result.value[0]?.filename).toBe("test1.png");
        expect(result.value[1]?.filename).toBe("test2.pdf");
      }
    });
  });

  describe("getMessageAttachments", () => {
    it("should return attachments for a message", async () => {
      // Mock findMany returning files
      (db.query.files.findMany as any).mockResolvedValue([
        {
          id: "file1",
          uploaderId: "user1",
          channelId: "channel1",
          messageId: "message1",
          filename: "test.png",
          size: 12,
          contentType: "image/png",
          s3Key: "files/channel1/abc.png",
          width: 800,
          height: 600,
          thumbnailKey: "thumbnails/channel1/abc.jpg",
          createdAt: new Date(),
        },
      ]);

      const result = await fileService.getMessageAttachments("message1");

      expect(result).toHaveLength(1);
      expect(result[0]?.id).toBe("file1");
      expect(result[0]?.thumbnailUrl).toBeDefined();
    });

    it("should return empty array when no attachments", async () => {
      // Mock findMany returning empty
      (db.query.files.findMany as any).mockResolvedValue([]);

      const result = await fileService.getMessageAttachments("message1");

      expect(result).toEqual([]);
    });
  });

  describe("getAttachmentsForMessages", () => {
    it("should return empty map for empty messageIds", async () => {
      const result = await fileService.getAttachmentsForMessages([]);

      expect(result.size).toBe(0);
    });

    it("should batch load attachments for multiple messages", async () => {
      // Mock findMany returning files for multiple messages
      (db.query.files.findMany as any).mockResolvedValue([
        {
          id: "file1",
          uploaderId: "user1",
          channelId: "channel1",
          messageId: "message1",
          filename: "img1.png",
          size: 12,
          contentType: "image/png",
          s3Key: "files/channel1/abc.png",
          width: 800,
          height: 600,
          thumbnailKey: null,
          createdAt: new Date(),
        },
        {
          id: "file2",
          uploaderId: "user1",
          channelId: "channel1",
          messageId: "message1",
          filename: "img2.png",
          size: 15,
          contentType: "image/png",
          s3Key: "files/channel1/def.png",
          width: 640,
          height: 480,
          thumbnailKey: null,
          createdAt: new Date(),
        },
        {
          id: "file3",
          uploaderId: "user2",
          channelId: "channel1",
          messageId: "message2",
          filename: "doc.pdf",
          size: 5000,
          contentType: "application/pdf",
          s3Key: "files/channel1/ghi.pdf",
          width: null,
          height: null,
          thumbnailKey: null,
          createdAt: new Date(),
        },
      ]);

      const result = await fileService.getAttachmentsForMessages([
        "message1",
        "message2",
        "message3",
      ]);

      expect(result.size).toBe(2);
      expect(result.get("message1")).toHaveLength(2);
      expect(result.get("message2")).toHaveLength(1);
      expect(result.get("message3")).toBeUndefined();
    });
  });

  describe("deleteMessageAttachments", () => {
    it("should do nothing when message has no attachments", async () => {
      (db.query.files.findMany as any).mockResolvedValue([]);

      await fileService.deleteMessageAttachments("message1");

      expect(deleteFromS3).not.toHaveBeenCalled();
      expect(db.delete).not.toHaveBeenCalled();
    });

    it("should delete S3 objects and DB records for all attachments", async () => {
      (db.query.files.findMany as any).mockResolvedValue([
        {
          id: "file1",
          s3Key: "files/channel1/abc.png",
          thumbnailKey: "thumbnails/channel1/abc.jpg",
        },
        {
          id: "file2",
          s3Key: "files/channel1/def.pdf",
          thumbnailKey: null,
        },
      ]);

      (db.delete as any).mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      });

      await fileService.deleteMessageAttachments("message1");

      // Should delete main files + thumbnail for file1
      expect(deleteFromS3).toHaveBeenCalledTimes(3);
      expect(deleteFromS3).toHaveBeenCalledWith("files/channel1/abc.png");
      expect(deleteFromS3).toHaveBeenCalledWith("thumbnails/channel1/abc.jpg");
      expect(deleteFromS3).toHaveBeenCalledWith("files/channel1/def.pdf");

      // Should hard-delete DB records
      expect(db.delete).toHaveBeenCalled();
    });

    it("should not throw on S3 or DB errors", async () => {
      (db.query.files.findMany as any).mockRejectedValue(
        new Error("DB connection lost"),
      );

      // Should not throw
      await expect(
        fileService.deleteMessageAttachments("message1"),
      ).resolves.toBeUndefined();
    });
  });

  describe("metrics", () => {
    const mockFileCounter = { inc: vi.fn() };
    const mockFileSizeHisto = { observe: vi.fn() };

    beforeEach(() => {
      fileService.setFileMetrics(mockFileCounter, mockFileSizeHisto);
    });

    afterEach(() => {
      fileService.setFileMetrics(null as any, null as any);
    });

    it("increments file upload counter with correct type on upload", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock permission check success
      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock insert returning file record
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "file1",
              uploaderId: "user1",
              channelId: "channel1",
              messageId: null,
              filename: "test.png",
              size: 12,
              contentType: "image/png",
              s3Key: "files/channel1/abc123.png",
              width: 800,
              height: 600,
              thumbnailKey: "thumbnails/channel1/abc123.jpg",
              createdAt: new Date(),
            },
          ]),
        }),
      });

      const file = new File(["test content"], "test.png", {
        type: "image/png",
      });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(true);
      expect(mockFileCounter.inc).toHaveBeenCalledWith({ type: "image" });
    });

    it("observes file size histogram on upload", async () => {
      // Mock channel
      (db.query.channels.findFirst as any).mockResolvedValue({
        id: "channel1",
        serverId: "server1",
      });

      // Mock permission check success
      (checkAttachFilesPermission as any).mockResolvedValue({
        ok: true,
        value: true,
      });

      // Mock insert returning file record
      (db.insert as any).mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: "file1",
              uploaderId: "user1",
              channelId: "channel1",
              messageId: null,
              filename: "test.png",
              size: 12,
              contentType: "image/png",
              s3Key: "files/channel1/abc123.png",
              width: 800,
              height: 600,
              thumbnailKey: "thumbnails/channel1/abc123.jpg",
              createdAt: new Date(),
            },
          ]),
        }),
      });

      const file = new File(["test content"], "test.png", {
        type: "image/png",
      });
      const result = await fileService.uploadFileToChannel(
        "channel1",
        "user1",
        file,
      );

      expect(result.ok).toBe(true);
      expect(mockFileSizeHisto.observe).toHaveBeenCalledWith(
        { type: "image" },
        file.size,
      );
    });
  });
});
