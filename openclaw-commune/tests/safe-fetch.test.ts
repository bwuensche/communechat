import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  safeFetch,
  TooManyRedirectsError,
  BlockedRedirectError,
} from "../src/runtime.js";

/**
 * Build a fake Response with a status + Location header. Bun, Node, and the
 * web platform all return native Response objects; vitest's `fetch` mock just
 * needs to look like one.
 */
function makeResponse(status: number, location?: string): Response {
  const headers = new Headers();
  if (location) headers.set("location", location);
  return new Response(status === 204 ? null : "body", { status, headers });
}

describe("safeFetch", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns the response directly when no redirect", async () => {
    fetchMock.mockResolvedValue(makeResponse(200));

    const response = await safeFetch("https://media.example.com/cat.png");

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://media.example.com/cat.png",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("follows a public-to-public 302 redirect after re-validating", async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(302, "https://cdn.example.com/x.png"))
      .mockResolvedValueOnce(makeResponse(200));

    const response = await safeFetch("https://media.example.com/x.png");

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://cdn.example.com/x.png",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("rejects a redirect to 127.0.0.1 with BlockedRedirectError", async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(302, "http://127.0.0.1/secret"))
      .mockResolvedValueOnce(makeResponse(200));

    await expect(
      safeFetch("https://media.example.com/x.png"),
    ).rejects.toBeInstanceOf(BlockedRedirectError);

    // The second fetch must NOT have happened — we blocked before following.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a redirect to RFC-1918 (10.0.0.x) with BlockedRedirectError", async () => {
    fetchMock.mockResolvedValueOnce(
      makeResponse(301, "http://10.0.0.5/internal"),
    );

    await expect(
      safeFetch("https://media.example.com/x.png"),
    ).rejects.toBeInstanceOf(BlockedRedirectError);
  });

  it("rejects a redirect to a non-http(s) scheme (file://) with BlockedRedirectError", async () => {
    fetchMock.mockResolvedValueOnce(makeResponse(302, "file:///etc/passwd"));

    await expect(
      safeFetch("https://media.example.com/x.png"),
    ).rejects.toBeInstanceOf(BlockedRedirectError);
  });

  it("follows up to 3 redirects then throws TooManyRedirectsError", async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(302, "https://a.example.com/1"))
      .mockResolvedValueOnce(makeResponse(302, "https://b.example.com/2"))
      .mockResolvedValueOnce(makeResponse(302, "https://c.example.com/3"))
      .mockResolvedValueOnce(makeResponse(302, "https://d.example.com/4"));

    await expect(
      safeFetch("https://media.example.com/x.png"),
    ).rejects.toBeInstanceOf(TooManyRedirectsError);

    // Hop count: initial + 3 redirects = 4 fetches before we give up.
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("succeeds at exactly 3 redirects", async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(302, "https://a.example.com/1"))
      .mockResolvedValueOnce(makeResponse(302, "https://b.example.com/2"))
      .mockResolvedValueOnce(makeResponse(302, "https://c.example.com/3"))
      .mockResolvedValueOnce(makeResponse(200));

    const response = await safeFetch("https://media.example.com/x.png");
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("rejects a redirect to IPv6 loopback [::1] with BlockedRedirectError", async () => {
    fetchMock.mockResolvedValueOnce(makeResponse(302, "http://[::1]/secret"));

    await expect(
      safeFetch("https://media.example.com/x.png"),
    ).rejects.toBeInstanceOf(BlockedRedirectError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an initial URL that fails validateUrl (defense in depth)", async () => {
    // safeFetch itself runs validateUrl on the first URL — even if the caller
    // forgot. We never get to the fetch mock.
    await expect(safeFetch("http://localhost/secret")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats relative Location headers as resolved against the current URL", async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(302, "/next"))
      .mockResolvedValueOnce(makeResponse(200));

    const response = await safeFetch("https://media.example.com/start");

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://media.example.com/next",
      expect.objectContaining({ redirect: "manual" }),
    );
  });
});
