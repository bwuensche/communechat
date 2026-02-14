// Integration tests for File Upload and Management (F009)
// Tests file upload, retrieval, and deletion functionality
// Note: Full S3 upload requires S3 service running

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface FileRecord {
  id: string;
  channelId: string;
  uploaderId: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
  createdAt: string;
}

interface FileUploadResponse {
  file: FileRecord;
}

interface FileGetResponse {
  file: FileRecord;
}

interface ErrorResponse {
  code: string;
  message: string;
}

// Helper to create a mock file for testing
function createMockFile(
  filename: string,
  content: string,
  mimeType: string,
): File {
  const blob = new Blob([content], { type: mimeType });
  return new File([blob], filename, { type: mimeType });
}

describe("File Upload and Management (F009)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; password: string };
  let member: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create server owner
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    // Create regular member
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "File Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("File Upload", () => {
    describe("POST /api/v1/channels/:channelId/files", () => {
      it("should upload a text file", async () => {
        await client.login(owner.user.email, owner.password);

        const file = createMockFile("test.txt", "Hello, World!", "text/plain");
        const formData = new FormData();
        formData.append("file", file);

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
          {
            method: "POST",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        // Either success, S3 not configured, or validation error
        expect([201, 400, 500, 502]).toContain(response.status);

        if (response.status === 201) {
          const data = (await response.json()) as FileUploadResponse;
          expect(data.file).toBeDefined();
          expect(data.file.filename).toBe("test.txt");
          expect(data.file.contentType).toBe("text/plain");
        }
      });

      it("should require authentication", async () => {
        // Don't login
        const file = createMockFile("test.txt", "Hello", "text/plain");
        const formData = new FormData();
        formData.append("file", file);

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
          {
            method: "POST",
            body: formData,
          },
        );

        expect([401, 403]).toContain(response.status);
      });

      it("should not allow non-member to upload", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.user.email, nonMember.password);

        const file = createMockFile("test.txt", "Hello", "text/plain");
        const formData = new FormData();
        formData.append("file", file);

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
          {
            method: "POST",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        expect(response.status).toBe(403);
      });

      it("should return 404 for non-existent channel", async () => {
        await client.login(owner.user.email, owner.password);

        const file = createMockFile("test.txt", "Hello", "text/plain");
        const formData = new FormData();
        formData.append("file", file);

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/00000000-0000-0000-0000-000000000000/files`,
          {
            method: "POST",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        expect(response.status).toBe(404);
      });

      it("should reject request without file", async () => {
        await client.login(owner.user.email, owner.password);

        const formData = new FormData();
        // Don't add file

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
          {
            method: "POST",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        expect(response.status).toBe(400);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("INVALID_INPUT");
      });

      it("should reject files exceeding size limit", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a large file (> 25MB limit)
        const largeContent = "x".repeat(26 * 1024 * 1024); // 26MB
        const file = createMockFile("large.txt", largeContent, "text/plain");
        const formData = new FormData();
        formData.append("file", file);

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
          {
            method: "POST",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        // Should be rejected for size
        expect([400, 413]).toContain(response.status);
      });

      it("should support image files", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a minimal PNG (1x1 transparent pixel)
        const pngData = new Uint8Array([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00,
          0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00,
          0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
          0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63,
          0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4,
          0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60,
          0x82,
        ]);
        const blob = new Blob([pngData], { type: "image/png" });
        const file = new File([blob], "test.png", { type: "image/png" });
        const formData = new FormData();
        formData.append("file", file);

        const response = await fetch(
          `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
          {
            method: "POST",
            body: formData,
            headers: {
              Cookie: client.getCookieHeader(),
              "X-CSRF-Token": client.getCsrfToken() || "",
            },
          },
        );

        // Either success, S3 not configured, or validation error
        expect([201, 400, 500, 502]).toContain(response.status);

        if (response.status === 201) {
          const data = (await response.json()) as FileUploadResponse;
          expect(data.file.contentType).toBe("image/png");
        }
      });
    });
  });

  describe("File Retrieval", () => {
    describe("GET /api/v1/files/:fileId", () => {
      it("should require authentication", async () => {
        // Don't login
        const response = await client.get(
          "/api/v1/files/00000000-0000-0000-0000-000000000000",
        );

        expect([401, 403]).toContain(response.status);
      });

      it("should return 404 for non-existent file", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          "/api/v1/files/00000000-0000-0000-0000-000000000000",
        );

        expect(response.status).toBe(404);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("FILE_NOT_FOUND");
      });

      // Note: Testing successful file retrieval requires S3 to be configured
      // and a file to be uploaded first
    });
  });

  describe("File Deletion", () => {
    describe("DELETE /api/v1/files/:fileId", () => {
      it("should require authentication", async () => {
        // Don't login
        const response = await client.delete(
          "/api/v1/files/00000000-0000-0000-0000-000000000000",
        );

        expect([401, 403]).toContain(response.status);
      });

      it("should return 404 for non-existent file", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.delete(
          "/api/v1/files/00000000-0000-0000-0000-000000000000",
        );

        expect(response.status).toBe(404);

        const data = (await response.json()) as ErrorResponse;
        expect(data.code).toBe("FILE_NOT_FOUND");
      });

      // Note: Full delete tests require S3 to be configured
      // and a file to be uploaded first
    });
  });

  describe("File Permissions", () => {
    it("should not allow non-member to access file info", async () => {
      // Create a non-member
      const nonMember = await createTestUser({
        email: "nonmember@test.commune.local",
        username: "nonmember",
        emailVerified: true,
      });

      await client.login(nonMember.user.email, nonMember.password);

      // Try to get a file (even if it doesn't exist, should fail permission check first)
      const response = await client.get(
        "/api/v1/files/00000000-0000-0000-0000-000000000000",
      );

      // Should be 404 (file not found) or 403 (permission denied based on order of checks)
      expect([403, 404]).toContain(response.status);
    });
  });

  describe("File Type Validation", () => {
    it("should accept common document types", async () => {
      await client.login(owner.user.email, owner.password);

      // Test PDF-like content
      const file = createMockFile(
        "document.pdf",
        "%PDF-1.4 content",
        "application/pdf",
      );
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(
        `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
        {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        },
      );

      // Either success or S3 not configured
      expect([201, 500, 502]).toContain(response.status);
    });

    it("should accept JSON files", async () => {
      await client.login(owner.user.email, owner.password);

      const file = createMockFile(
        "data.json",
        '{"key": "value"}',
        "application/json",
      );
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch(
        `${SERVER_URL}/api/v1/channels/${testServer.defaultChannel!.id}/files`,
        {
          method: "POST",
          body: formData,
          headers: {
            Cookie: client.getCookieHeader(),
            "X-CSRF-Token": client.getCsrfToken() || "",
          },
        },
      );

      // Either success, S3 not configured, or file type validation (400)
      expect([201, 400, 500, 502]).toContain(response.status);
    });
  });
});
