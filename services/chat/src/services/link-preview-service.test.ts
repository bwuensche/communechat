// Link preview service tests (F015)

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  extractUrls,
  getLinkPreviews,
  fetchPreviewsForMessage,
} from "./link-preview-service";

// Mock Redis
vi.mock("@commune/utils/redis", () => ({
  getRedis: vi.fn(() => ({
    get: vi.fn(),
    set: vi.fn(),
  })),
}));

// Mock global fetch
const mockFetch = vi.fn() as unknown as typeof fetch & ReturnType<typeof vi.fn>;
global.fetch = mockFetch;

describe("Link Preview Service (F015)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("extractUrls", () => {
    it("should extract a single URL from content", () => {
      const content = "Check out https://example.com for more info";
      const urls = extractUrls(content);
      expect(urls).toEqual(["https://example.com"]);
    });

    it("should extract multiple URLs from content", () => {
      const content =
        "Visit https://example.com and http://test.org for details";
      const urls = extractUrls(content);
      expect(urls).toEqual(["https://example.com", "http://test.org"]);
    });

    it("should return empty array when no URLs found", () => {
      const content = "This is a message without any links";
      const urls = extractUrls(content);
      expect(urls).toEqual([]);
    });

    it("should deduplicate URLs", () => {
      const content = "Check https://example.com and https://example.com again";
      const urls = extractUrls(content);
      expect(urls).toEqual(["https://example.com"]);
    });

    it("should limit to 5 URLs maximum", () => {
      const content = `
        https://a.com https://b.com https://c.com
        https://d.com https://e.com https://f.com https://g.com
      `;
      const urls = extractUrls(content);
      expect(urls.length).toBe(5);
    });

    it("should block localhost URLs", () => {
      const content = "http://localhost:3000 is blocked";
      const urls = extractUrls(content);
      expect(urls).toEqual([]);
    });

    it("should block private IP URLs", () => {
      const content = "http://192.168.1.1 and http://10.0.0.1 are blocked";
      const urls = extractUrls(content);
      expect(urls).toEqual([]);
    });

    it("should block loopback URLs", () => {
      const content = "http://127.0.0.1:8080 is blocked";
      const urls = extractUrls(content);
      expect(urls).toEqual([]);
    });

    it("should handle URLs with paths and query strings", () => {
      const content = "See https://example.com/path/to/page?query=value#hash";
      const urls = extractUrls(content);
      expect(urls).toEqual([
        "https://example.com/path/to/page?query=value#hash",
      ]);
    });

    it("should handle markdown link syntax", () => {
      const content = "Check [this link](https://example.com) for more";
      const urls = extractUrls(content);
      // The URL inside parentheses should still be extracted
      expect(urls.length).toBeGreaterThan(0);
      expect(urls[0]).toContain("https://example.com");
    });
  });

  describe("getLinkPreviews", () => {
    const mockHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Example Page</title>
          <meta property="og:title" content="Example OG Title">
          <meta property="og:description" content="This is the OG description">
          <meta property="og:image" content="https://example.com/image.jpg">
          <meta property="og:site_name" content="Example Site">
          <link rel="icon" href="/favicon.ico">
        </head>
        <body></body>
      </html>
    `;

    it("should fetch and parse OpenGraph metadata", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const mockRedis = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: () => Promise.resolve(mockHtml),
      });

      const previews = await getLinkPreviews(["https://example.com"]);

      expect(previews.length).toBe(1);
      expect(previews[0]!.url).toBe("https://example.com");
      expect(previews[0]!.title).toBe("Example OG Title");
      expect(previews[0]!.description).toBe("This is the OG description");
      expect(previews[0]!.image).toBe("https://example.com/image.jpg");
      expect(previews[0]!.siteName).toBe("Example Site");
    });

    it("should return cached preview if available", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const cachedPreview = {
        url: "https://cached.com",
        title: "Cached Title",
        description: "Cached description",
        image: null,
        siteName: "Cached Site",
        favicon: null,
        type: "rich" as const,
        fetchedAt: Date.now(),
      };
      const mockRedis = {
        get: vi.fn().mockResolvedValue(JSON.stringify(cachedPreview)),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      const previews = await getLinkPreviews(["https://cached.com"]);

      expect(previews.length).toBe(1);
      expect(previews[0]!.title).toBe("Cached Title");
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("should return empty array for empty URL list", async () => {
      const previews = await getLinkPreviews([]);
      expect(previews).toEqual([]);
    });

    it("should handle failed fetch gracefully", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const mockRedis = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      const previews = await getLinkPreviews(["https://notfound.com"]);

      expect(previews).toEqual([]);
    });

    it("should skip non-HTML responses", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const mockRedis = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        text: () => Promise.resolve("{}"),
      });

      const previews = await getLinkPreviews(["https://api.example.com/data"]);

      expect(previews).toEqual([]);
    });

    it("should fall back to title tag if no og:title", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const mockRedis = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      const htmlWithoutOg = `
        <!DOCTYPE html>
        <html><head><title>Fallback Title</title></head><body></body></html>
      `;

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: () => Promise.resolve(htmlWithoutOg),
      });

      const previews = await getLinkPreviews(["https://simple.com"]);

      expect(previews.length).toBe(1);
      expect(previews[0]!.title).toBe("Fallback Title");
    });
  });

  describe("fetchPreviewsForMessage", () => {
    it("should return null if no URLs in content", async () => {
      const result = await fetchPreviewsForMessage(
        "Hello world, no links here!",
      );
      expect(result).toBeNull();
    });

    it("should return previews for content with URLs", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const mockRedis = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      const mockHtml = `
        <html><head>
          <meta property="og:title" content="Test Page">
        </head></html>
      `;

      mockFetch.mockResolvedValueOnce({
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: () => Promise.resolve(mockHtml),
      });

      const result = await fetchPreviewsForMessage("Check https://example.com");

      expect(result).not.toBeNull();
      expect(result?.length).toBe(1);
      expect(result?.[0]!.title).toBe("Test Page");
    });

    it("should return null if all URL fetches fail", async () => {
      const { getRedis } = await import("@commune/utils/redis");
      const mockRedis = {
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn(),
      };
      (getRedis as ReturnType<typeof vi.fn>).mockReturnValue(mockRedis);

      mockFetch.mockRejectedValueOnce(new Error("Network error"));

      const result = await fetchPreviewsForMessage("Check https://fail.com");

      expect(result).toBeNull();
    });
  });
});
