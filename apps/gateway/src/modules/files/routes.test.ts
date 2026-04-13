// File routes tests — F061 Theme B stored-XSS / SVG defense
// Verifies the `/files/:fileId/content` handler enforces the inline-safe
// MIME allowlist, sanitizes filenames in Content-Disposition, and serves
// allowlisted images inline without regression.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";

// ----- Logger -----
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

// ----- Auth middleware: pass through, inject userId -----
vi.mock("../../platform/auth-middleware", () => ({
  authMiddleware: vi.fn((c: any, next: any) => {
    c.set("userId", "test-user-id");
    return next();
  }),
  requireScope: vi.fn(() => (_c: any, next: any) => next()),
}));

// ----- Rate limiting (unused in the content route, but imported by module) -----
vi.mock("../../platform/redis", () => ({
  checkRateLimitGeneric: vi.fn().mockResolvedValue({ allowed: true }),
  RATE_LIMITS: { fileUpload: { windowMs: 60_000, max: 10 } },
}));

// ----- Service -----
vi.mock("./service", () => ({
  uploadFileToChannel: vi.fn(),
  getFile: vi.fn(),
  getFileWithKey: vi.fn(),
  deleteFileRecord: vi.fn(),
}));

// ----- S3 proxy -----
const mockGetFileContent = vi.fn();
vi.mock("../../platform/s3", () => ({
  getFileContent: (...args: unknown[]) => mockGetFileContent(...args),
}));

import { fileRoutes } from "./routes";
import * as fileService from "./service";

function createTestApp() {
  const app = new Hono();
  app.route("/api/v1", fileRoutes);
  return app;
}

// Minimal stub file body the handler can stream out.
function stubBody(): Uint8Array {
  return new Uint8Array([0x00, 0x01, 0x02, 0x03]);
}

describe("GET /api/v1/files/:fileId/content — F061 stored-XSS defense", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------- Happy path: allowlisted image MIME types ----------

  describe("allowlisted image MIME types serve inline", () => {
    it.each([
      { contentType: "image/png", filename: "cat.png" },
      { contentType: "image/jpeg", filename: "photo.jpg" },
      { contentType: "image/gif", filename: "loop.gif" },
      { contentType: "image/webp", filename: "pic.webp" },
      { contentType: "image/avif", filename: "hdr.avif" },
    ])(
      "serves $contentType inline with correct headers and no attachment",
      async ({ contentType, filename }) => {
        vi.mocked(fileService.getFileWithKey).mockResolvedValue({
          ok: true,
          value: {
            s3Key: "files/ch1/abc.bin",
            thumbnailKey: null,
            contentType,
            filename,
          },
        });
        mockGetFileContent.mockResolvedValue({
          body: stubBody(),
          contentType,
        });

        const app = createTestApp();
        const res = await app.request("/api/v1/files/file-1/content");

        expect(res.status).toBe(200);
        expect(res.headers.get("Content-Type")).toBe(contentType);
        expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");

        const disposition = res.headers.get("Content-Disposition") ?? "";
        expect(disposition.startsWith("inline;")).toBe(true);
        expect(disposition).not.toContain("attachment");

        // CSP must NOT be applied to legitimate inline images — that would
        // fight the <img> tag's normal load.
        expect(res.headers.get("Content-Security-Policy")).toBeNull();
      },
    );
  });

  // ---------- Stored-XSS defense: SVG and HTML ----------

  it("forces SVG uploads to download as application/octet-stream", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/evil.svg",
        thumbnailKey: null,
        contentType: "image/svg+xml",
        filename: "evil.svg",
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "image/svg+xml",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-svg/content");

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'",
    );

    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toMatch(/^attachment;/);
    expect(disposition).toContain(`filename="evil.svg"`);
  });

  it("forces text/html uploads to download as application/octet-stream", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/page.html",
        thumbnailKey: null,
        contentType: "text/html",
        filename: "page.html",
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "text/html",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-html/content");

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'",
    );

    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toMatch(/^attachment;/);
    expect(disposition).toContain(`filename="page.html"`);
  });

  it("forces PDF uploads to download (non-image allowlist member)", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/doc.pdf",
        thumbnailKey: null,
        contentType: "application/pdf",
        filename: "doc.pdf",
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "application/pdf",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-pdf/content");

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'",
    );
    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toMatch(/^attachment;/);
  });

  // ---------- Filename sanitization ----------

  it("strips path traversal sequences from Content-Disposition filename", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/abc.svg",
        thumbnailKey: null,
        contentType: "image/svg+xml",
        filename: "../../../etc/passwd",
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "image/svg+xml",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-traverse/content");

    const disposition = res.headers.get("Content-Disposition") ?? "";
    // Path separators stripped.
    expect(disposition).not.toContain("../");
    expect(disposition).not.toContain("/etc/");
    // Resulting filename is a clean "......etcpasswd" (dots and letters only).
    expect(disposition).toContain(`filename="......etcpasswd"`);
  });

  it("strips quotes, backslashes, null bytes, and control characters", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/nasty.svg",
        thumbnailKey: null,
        contentType: "image/svg+xml",
        filename: 'bad"name\\with\x00null\x01and\nnewline.svg',
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "image/svg+xml",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-nasty/content");

    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toContain(`filename="badnamewithnullandnewline.svg"`);
    // Guarantee none of the dangerous characters survive.
    expect(disposition).not.toContain('"name');
    expect(disposition).not.toContain("\\");
    expect(disposition).not.toContain("\x00");
    expect(disposition).not.toContain("\x01");
    expect(disposition).not.toContain("\n");
  });

  it("falls back to 'download' when filename is empty after sanitization", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/blank.html",
        thumbnailKey: null,
        contentType: "text/html",
        // All control chars + separators — every character gets stripped.
        filename: '\x00\x01\x02"/\\',
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "text/html",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-blank/content");

    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toContain(`filename="download"`);
  });

  it("also falls back to 'download' when filename is the empty string", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/empty.html",
        thumbnailKey: null,
        contentType: "text/html",
        filename: "",
      },
    });
    mockGetFileContent.mockResolvedValue({
      body: stubBody(),
      contentType: "text/html",
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-empty/content");

    const disposition = res.headers.get("Content-Disposition") ?? "";
    expect(disposition).toContain(`filename="download"`);
  });

  // ---------- 404 paths still work ----------

  it("returns 404 when the file record cannot be found", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: false,
      error: { code: "FILE_NOT_FOUND", message: "File not found" },
    });

    const app = createTestApp();
    const res = await app.request("/api/v1/files/missing/content");

    expect(res.status).toBe(404);
    expect(mockGetFileContent).not.toHaveBeenCalled();
  });

  it("returns 404 when S3 has no body for the key", async () => {
    vi.mocked(fileService.getFileWithKey).mockResolvedValue({
      ok: true,
      value: {
        s3Key: "files/ch1/missing.png",
        thumbnailKey: null,
        contentType: "image/png",
        filename: "missing.png",
      },
    });
    mockGetFileContent.mockResolvedValue(null);

    const app = createTestApp();
    const res = await app.request("/api/v1/files/file-s3-miss/content");

    expect(res.status).toBe(404);
  });
});
