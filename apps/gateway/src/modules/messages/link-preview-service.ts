// Link preview service (F015)
// Extracts URLs from message content and fetches OpenGraph metadata

import { getRedis } from "@commune/utils/redis";
import type { LinkPreview } from "@commune/types";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "link-preview"]);

// Configuration
const PREVIEW_CACHE_TTL = 3600; // 1 hour cache
const FETCH_TIMEOUT = 3000; // 3 second timeout per URL
const MAX_URLS_PER_MESSAGE = 5; // Maximum URLs to preview per message
const MAX_CONTENT_LENGTH = 500000; // Max HTML content to process (500KB)

// URL extraction regex - matches http:// and https:// URLs
const URL_REGEX = /(https?:\/\/[^\s<>"')\]]+)/gi;

// Block list for internal/private IPs
const BLOCKED_PATTERNS = [
  /^https?:\/\/localhost/i,
  /^https?:\/\/127\./i,
  /^https?:\/\/10\./i,
  /^https?:\/\/192\.168\./i,
  /^https?:\/\/172\.(1[6-9]|2[0-9]|3[0-1])\./i,
  /^https?:\/\/0\./i,
  /^https?:\/\/\[::1\]/i,
  /^https?:\/\/169\.254\./i, // AWS IMDS / link-local
  /^https?:\/\/\[::ffff:/i, // IPv6-mapped IPv4 addresses
  /^https?:\/\/metadata\./i, // GCP/Azure metadata endpoints
];

/** Maximum number of redirects to follow manually */
const MAX_REDIRECTS = 2;

/**
 * Check if a URL is safe to fetch (not internal/private)
 */
function isSafeUrl(url: string): boolean {
  return !BLOCKED_PATTERNS.some((pattern) => pattern.test(url));
}

/**
 * Extract URLs from message content
 * Returns unique URLs, max 5 per message
 */
export function extractUrls(content: string): string[] {
  const matches = content.match(URL_REGEX);
  if (!matches) return [];

  // Remove duplicates and filter safe URLs
  const uniqueUrls = [...new Set(matches)]
    .filter(isSafeUrl)
    .slice(0, MAX_URLS_PER_MESSAGE);

  return uniqueUrls;
}

/**
 * Parse OpenGraph and meta tags from HTML
 */
function parseOpenGraph(html: string, url: string): LinkPreview {
  // Helper to extract meta content by property or name
  const getMeta = (nameOrProperty: string): string | null => {
    // Match meta tags with property or name attribute
    // eslint-disable-next-line security/detect-non-literal-regexp -- nameOrProperty is always a developer-controlled string literal at every call site (e.g. "og:title", "twitter:image"). No user input flows into this argument.
    const propertyRegex = new RegExp(
      `<meta[^>]*(?:property|name)=["']${nameOrProperty}["'][^>]*content=["']([^"']+)["']`,
      "i",
    );
    // eslint-disable-next-line security/detect-non-literal-regexp -- same rationale as above
    const contentFirstRegex = new RegExp(
      `<meta[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["']${nameOrProperty}["']`,
      "i",
    );

    let match = html.match(propertyRegex);
    if (match) return match[1] ?? null;

    match = html.match(contentFirstRegex);
    if (match) return match[1] ?? null;

    return null;
  };

  // Get title: og:title > twitter:title > <title>
  const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title =
    getMeta("og:title") ||
    getMeta("twitter:title") ||
    (titleTagMatch?.[1] ? titleTagMatch[1].trim() : null);

  // Get description: og:description > twitter:description > meta description
  const description =
    getMeta("og:description") ||
    getMeta("twitter:description") ||
    getMeta("description");

  // Get image: og:image > twitter:image
  let image = getMeta("og:image") || getMeta("twitter:image");
  if (image && !image.startsWith("http")) {
    try {
      const urlObj = new URL(url);
      image = new URL(image, urlObj.origin).toString();
    } catch {
      image = null;
    }
  }

  // Get site name
  const siteName = getMeta("og:site_name");

  // Get favicon
  const faviconMatch = html.match(
    /<link[^>]*rel=["'](?:icon|shortcut icon|apple-touch-icon)["'][^>]*href=["']([^"']+)["']/i,
  );
  const faviconHrefFirst = html.match(
    /<link[^>]*href=["']([^"']+)["'][^>]*rel=["'](?:icon|shortcut icon|apple-touch-icon)["']/i,
  );
  let favicon = faviconMatch?.[1] || faviconHrefFirst?.[1] || null;

  if (favicon && !favicon.startsWith("http")) {
    try {
      const urlObj = new URL(url);
      favicon = new URL(favicon, urlObj.origin).toString();
    } catch {
      favicon = null;
    }
  }

  // Default to favicon.ico if no favicon found
  if (!favicon) {
    try {
      const urlObj = new URL(url);
      favicon = `${urlObj.origin}/favicon.ico`;
    } catch {
      favicon = null;
    }
  }

  // Determine type based on og:type
  const ogType = getMeta("og:type");
  let type: LinkPreview["type"] = "link";
  if (ogType?.includes("video")) type = "video";
  else if (ogType?.includes("image")) type = "image";
  else if (ogType?.includes("article")) type = "article";
  else if (title || description) type = "rich";

  return {
    url,
    title: title?.slice(0, 200) || null,
    description: description?.slice(0, 500) || null,
    image,
    siteName: siteName?.slice(0, 100) || null,
    favicon,
    type,
    fetchedAt: Date.now(),
  };
}

/**
 * Extract YouTube video ID from various URL formats
 */
function extractYouTubeVideoId(url: string): string | null {
  try {
    const urlObj = new URL(url);
    const hostname = urlObj.hostname.replace("www.", "");

    if (hostname === "youtube.com" || hostname === "m.youtube.com") {
      // Standard: youtube.com/watch?v=ID
      const v = urlObj.searchParams.get("v");
      if (v) return v;

      // Shorts: youtube.com/shorts/ID
      const shortsMatch = urlObj.pathname.match(/\/shorts\/([a-zA-Z0-9_-]+)/);
      if (shortsMatch?.[1]) return shortsMatch[1];

      // Embed: youtube.com/embed/ID
      const embedMatch = urlObj.pathname.match(/\/embed\/([a-zA-Z0-9_-]+)/);
      if (embedMatch?.[1]) return embedMatch[1];
    }

    // Short URL: youtu.be/ID
    if (hostname === "youtu.be") {
      const id = urlObj.pathname.slice(1).split("/")[0];
      if (id) return id;
    }
  } catch {
    // Invalid URL
  }
  return null;
}

/**
 * Fetch YouTube preview via oEmbed API (more reliable than scraping OG tags)
 */
async function fetchYouTubePreview(
  url: string,
  videoId: string,
): Promise<LinkPreview | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const response = await fetch(oembedUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    clearTimeout(timeoutId);

    if (!response.ok) return null;

    const data = (await response.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };

    return {
      url,
      title: data.title?.slice(0, 200) || null,
      description: data.author_name ?? null,
      image:
        data.thumbnail_url ||
        `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      siteName: "YouTube",
      favicon: "https://www.youtube.com/favicon.ico",
      type: "video",
      fetchedAt: Date.now(),
    };
  } catch {
    // Fallback: use predictable thumbnail URL
    return {
      url,
      title: null,
      description: null,
      image: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      siteName: "YouTube",
      favicon: "https://www.youtube.com/favicon.ico",
      type: "video",
      fetchedAt: Date.now(),
    };
  }
}

/**
 * Fetch a URL with manual redirect handling to prevent SSRF via open redirects.
 * Each redirect Location is validated against isSafeUrl() before following.
 */
async function fetchWithRedirectValidation(
  url: string,
): Promise<Response | null> {
  let currentUrl = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);

    const response = await fetch(currentUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "CommuneBot/1.0 (+https://commune.chat)",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "manual",
    });

    clearTimeout(timeoutId);

    // Not a redirect — return the final response
    if (response.status < 300 || response.status >= 400) {
      return response;
    }

    // Handle redirect: validate the Location header
    const location = response.headers.get("location");
    if (!location) {
      log.warn("Link preview redirect missing Location header", {
        url: currentUrl,
        status: response.status,
      });
      return null;
    }

    // Resolve relative redirects against the current URL
    let resolvedUrl: string;
    try {
      resolvedUrl = new URL(location, currentUrl).toString();
    } catch {
      log.warn("Link preview redirect has invalid Location", {
        url: currentUrl,
        location,
      });
      return null;
    }

    // Re-validate the redirect target against SSRF blocklist
    if (!isSafeUrl(resolvedUrl)) {
      log.warn("Link preview redirect blocked: unsafe target", {
        url: currentUrl,
        redirectTo: resolvedUrl,
      });
      return null;
    }

    currentUrl = resolvedUrl;
  }

  // Exceeded max redirects
  log.warn("Link preview exceeded max redirects", {
    url,
    maxRedirects: MAX_REDIRECTS,
  });
  return null;
}

/**
 * Fetch OpenGraph metadata from a URL
 */
async function fetchOpenGraph(url: string): Promise<LinkPreview | null> {
  try {
    const response = await fetchWithRedirectValidation(url);

    if (!response) {
      return null;
    }

    if (!response.ok) {
      log.warn("Link preview fetch failed", { url, status: response.status });
      return null;
    }

    const contentType = response.headers.get("content-type") || "";
    if (
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml")
    ) {
      log.warn("Link preview skipped: not HTML", { url, contentType });
      return null;
    }

    // Limit content size
    const contentLength = response.headers.get("content-length");
    if (contentLength && parseInt(contentLength, 10) > MAX_CONTENT_LENGTH) {
      log.warn("Link preview skipped: content too large", { url });
      return null;
    }

    const html = await response.text();
    if (html.length > MAX_CONTENT_LENGTH) {
      // Parse only the first 500KB
      return parseOpenGraph(html.slice(0, MAX_CONTENT_LENGTH), url);
    }

    return parseOpenGraph(html, url);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      log.warn("Link preview timeout", { url });
    } else {
      log.warn("Link preview fetch error", { url, error });
    }
    return null;
  }
}

/**
 * Get link preview from cache
 */
async function getCachedPreview(url: string): Promise<LinkPreview | null> {
  try {
    const redis = getRedis();
    const cacheKey = `preview:${url}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as LinkPreview;
    }
  } catch (error) {
    log.warn("Failed to get cached preview", { error });
  }
  return null;
}

/**
 * Cache a link preview
 */
async function cachePreview(url: string, preview: LinkPreview): Promise<void> {
  try {
    const redis = getRedis();
    const cacheKey = `preview:${url}`;
    await redis.set(cacheKey, JSON.stringify(preview), "EX", PREVIEW_CACHE_TTL);
  } catch (error) {
    log.warn("Failed to cache preview", { error });
  }
}

/**
 * Get link preview for a single URL (with caching)
 */
async function getPreviewForUrl(url: string): Promise<LinkPreview | null> {
  // Check cache first
  const cached = await getCachedPreview(url);
  if (cached) {
    return cached;
  }

  // Try YouTube-specific fetching first
  const youtubeVideoId = extractYouTubeVideoId(url);
  if (youtubeVideoId) {
    const ytPreview = await fetchYouTubePreview(url, youtubeVideoId);
    if (ytPreview) {
      await cachePreview(url, ytPreview);
      return ytPreview;
    }
  }

  // Fetch from URL via OpenGraph scraping
  const preview = await fetchOpenGraph(url);
  if (preview) {
    await cachePreview(url, preview);
  }

  return preview;
}

/**
 * Get link previews for multiple URLs
 * Fetches in parallel with timeout protection
 */
export async function getLinkPreviews(urls: string[]): Promise<LinkPreview[]> {
  if (urls.length === 0) return [];

  // Fetch all URLs in parallel
  const results = await Promise.all(urls.map(getPreviewForUrl));

  // Filter out nulls
  return results.filter((preview): preview is LinkPreview => preview !== null);
}

/**
 * Fetch link previews for a message's content
 * Returns null if no URLs found or all fetches failed
 */
export async function fetchPreviewsForMessage(
  content: string,
): Promise<LinkPreview[] | null> {
  const urls = extractUrls(content);
  if (urls.length === 0) return null;

  const previews = await getLinkPreviews(urls);
  return previews.length > 0 ? previews : null;
}
