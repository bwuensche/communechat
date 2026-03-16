// Unit tests for S3 presigned URL caching (ARCH-003)

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock AWS SDK before importing s3 module
const mockGetSignedUrl = vi.fn();

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: (...args: unknown[]) => mockGetSignedUrl(...args),
}));

vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: vi.fn().mockImplementation(() => ({})),
  PutObjectCommand: vi.fn(),
  DeleteObjectCommand: vi.fn(),
  GetObjectCommand: vi.fn().mockImplementation((params) => params),
}));

vi.mock("./logger", () => ({
  s3Log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("nanoid", () => ({ nanoid: () => "test-id" }));

import {
  getFileUrl,
  clearPresignedUrlCache,
  getPresignedUrlCacheStats,
} from "./s3";

describe("presigned URL cache (ARCH-003)", () => {
  beforeEach(() => {
    clearPresignedUrlCache();
    vi.clearAllMocks();
    mockGetSignedUrl.mockResolvedValue("https://s3.example.com/signed-url");
  });

  it("generates presigned URL on cache miss", async () => {
    const url = await getFileUrl("files/test.pdf");

    expect(url).toBe("https://s3.example.com/signed-url");
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("returns cached URL on cache hit without calling S3", async () => {
    await getFileUrl("files/test.pdf");
    const url = await getFileUrl("files/test.pdf");

    expect(url).toBe("https://s3.example.com/signed-url");
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(1);
  });

  it("caches different keys independently", async () => {
    mockGetSignedUrl
      .mockResolvedValueOnce("https://s3.example.com/url-a")
      .mockResolvedValueOnce("https://s3.example.com/url-b");

    const urlA = await getFileUrl("files/a.pdf");
    const urlB = await getFileUrl("files/b.pdf");

    expect(urlA).toBe("https://s3.example.com/url-a");
    expect(urlB).toBe("https://s3.example.com/url-b");
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(2);
  });

  it("regenerates URL after cache expiry", async () => {
    mockGetSignedUrl
      .mockResolvedValueOnce("https://s3.example.com/old")
      .mockResolvedValueOnce("https://s3.example.com/new");

    await getFileUrl("files/test.pdf");

    // Advance time past the 50-minute TTL
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 51 * 60 * 1000);

    const url = await getFileUrl("files/test.pdf");
    expect(url).toBe("https://s3.example.com/new");
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(2);

    vi.restoreAllMocks();
  });

  it("clearPresignedUrlCache removes all entries", async () => {
    await getFileUrl("files/a.pdf");
    await getFileUrl("files/b.pdf");
    expect(getPresignedUrlCacheStats().size).toBe(2);

    clearPresignedUrlCache();
    expect(getPresignedUrlCacheStats().size).toBe(0);

    // Next call should hit S3 again
    await getFileUrl("files/a.pdf");
    expect(mockGetSignedUrl).toHaveBeenCalledTimes(3);
  });

  it("getPresignedUrlCacheStats reports correct size", async () => {
    expect(getPresignedUrlCacheStats().size).toBe(0);

    await getFileUrl("files/1.pdf");
    expect(getPresignedUrlCacheStats().size).toBe(1);

    await getFileUrl("files/2.pdf");
    expect(getPresignedUrlCacheStats().size).toBe(2);

    // Cache hit should not increase size
    await getFileUrl("files/1.pdf");
    expect(getPresignedUrlCacheStats().size).toBe(2);
  });
});
