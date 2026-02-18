import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  handleIfRateLimited,
  RateLimitError,
  _resetRateLimitToastTimer,
} from "./api";

// Mock the toast store
const mockAddToast = vi.fn();
vi.mock("../stores/toast", () => ({
  useToastStore: {
    getState: () => ({
      addToast: mockAddToast,
    }),
  },
}));

/** Helper to create a mock Response */
function mockResponse(
  status: number,
  body?: unknown,
  headers?: Record<string, string>,
): Response {
  const headersObj = new Headers(headers);
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: headersObj,
    json:
      body !== undefined
        ? () => Promise.resolve(body)
        : () => Promise.reject(new Error("no body")),
  } as unknown as Response;
}

describe("handleIfRateLimited", () => {
  beforeEach(() => {
    mockAddToast.mockClear();
    _resetRateLimitToastTimer();
  });

  it("returns undefined for non-429 responses", async () => {
    expect(await handleIfRateLimited(mockResponse(200))).toBeUndefined();
    expect(
      await handleIfRateLimited(mockResponse(400, { message: "bad" })),
    ).toBeUndefined();
    expect(await handleIfRateLimited(mockResponse(500))).toBeUndefined();
    expect(mockAddToast).not.toHaveBeenCalled();
  });

  it("throws RateLimitError for 429 responses", async () => {
    await expect(
      handleIfRateLimited(
        mockResponse(429, {
          code: "RATE_LIMITED",
          message: "Rate limit exceeded",
        }),
      ),
    ).rejects.toThrow(RateLimitError);

    _resetRateLimitToastTimer();

    await expect(
      handleIfRateLimited(
        mockResponse(429, {
          code: "RATE_LIMITED",
          message: "Rate limit exceeded",
        }),
      ),
    ).rejects.toThrow("Rate limit exceeded");
  });

  it("RateLimitError is instanceof Error", async () => {
    const err = new RateLimitError("test", 60);
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.name).toBe("RateLimitError");
  });

  it("extracts resetIn from JSON body", async () => {
    expect.assertions(1);
    const res = mockResponse(429, {
      code: "RATE_LIMITED",
      message: "Too many requests",
      resetIn: 120,
    });

    await expect(handleIfRateLimited(res)).rejects.toMatchObject({
      resetIn: 120,
    });
  });

  it("falls back to Retry-After header when body is not JSON", async () => {
    expect.assertions(1);
    const res = mockResponse(429, undefined, { "Retry-After": "60" });

    await expect(handleIfRateLimited(res)).rejects.toMatchObject({
      resetIn: 60,
    });
  });

  it("handles non-JSON 429 gracefully without Retry-After", async () => {
    expect.assertions(2);
    const res = mockResponse(429, undefined);

    await expect(handleIfRateLimited(res)).rejects.toSatisfy((err: unknown) => {
      expect(err).toMatchObject({
        message: "Too many requests. Please try again later.",
        resetIn: undefined,
      });
      return true;
    });
  });

  it("shows a toast notification on 429 with period separator", async () => {
    const res = mockResponse(429, {
      code: "RATE_LIMITED",
      message: "Search rate limit exceeded",
      resetIn: 180,
    });

    try {
      await handleIfRateLimited(res);
    } catch {
      // expected
    }

    expect(mockAddToast).toHaveBeenCalledOnce();
    expect(mockAddToast).toHaveBeenCalledWith({
      type: "warning",
      title: "Rate Limited",
      message: "Search rate limit exceeded. Try again in 3 minutes.",
    });
  });

  it("does not double-add period when message already ends with one", async () => {
    const res = mockResponse(429, {
      message: "Too many requests.",
      resetIn: 120,
    });

    try {
      await handleIfRateLimited(res);
    } catch {
      // expected
    }

    expect(mockAddToast).toHaveBeenCalledWith({
      type: "warning",
      title: "Rate Limited",
      message: "Too many requests. Try again in 2 minutes.",
    });
  });

  it("deduplicates toasts within the cooldown window", async () => {
    // First call should show toast
    try {
      await handleIfRateLimited(
        mockResponse(429, { message: "Too many requests" }),
      );
    } catch {
      // expected
    }
    expect(mockAddToast).toHaveBeenCalledTimes(1);

    // Second call immediately after should NOT show another toast
    try {
      await handleIfRateLimited(
        mockResponse(429, { message: "Too many requests" }),
      );
    } catch {
      // expected
    }
    expect(mockAddToast).toHaveBeenCalledTimes(1);
  });

  it("shows toast again after cooldown expires", async () => {
    // First call
    try {
      await handleIfRateLimited(
        mockResponse(429, { message: "Too many requests" }),
      );
    } catch {
      // expected
    }
    expect(mockAddToast).toHaveBeenCalledTimes(1);

    // Reset timer to simulate cooldown expiry
    _resetRateLimitToastTimer();

    // Second call after cooldown
    try {
      await handleIfRateLimited(
        mockResponse(429, { message: "Too many requests" }),
      );
    } catch {
      // expected
    }
    expect(mockAddToast).toHaveBeenCalledTimes(2);
  });

  it("formats reset time for ~1 minute", async () => {
    const res = mockResponse(429, {
      message: "Rate limited",
      resetIn: 45,
    });

    try {
      await handleIfRateLimited(res);
    } catch {
      // expected
    }

    expect(mockAddToast).toHaveBeenCalledWith({
      type: "warning",
      title: "Rate Limited",
      message: "Rate limited. Try again in about a minute.",
    });
  });

  it("omits reset time suffix when resetIn is not provided", async () => {
    const res = mockResponse(429, {
      message: "Rate limited",
    });

    try {
      await handleIfRateLimited(res);
    } catch {
      // expected
    }

    expect(mockAddToast).toHaveBeenCalledWith({
      type: "warning",
      title: "Rate Limited",
      message: "Rate limited",
    });
  });
});
