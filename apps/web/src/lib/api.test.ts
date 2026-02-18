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

  it("returns false for non-429 responses", async () => {
    const res200 = mockResponse(200);
    expect(await handleIfRateLimited(res200)).toBe(false);

    const res400 = mockResponse(400, { message: "bad request" });
    expect(await handleIfRateLimited(res400)).toBe(false);

    const res500 = mockResponse(500);
    expect(await handleIfRateLimited(res500)).toBe(false);

    expect(mockAddToast).not.toHaveBeenCalled();
  });

  it("throws RateLimitError for 429 responses", async () => {
    const res = mockResponse(429, {
      code: "RATE_LIMITED",
      message: "Rate limit exceeded",
    });

    await expect(handleIfRateLimited(res)).rejects.toThrow(RateLimitError);
    await expect(
      handleIfRateLimited(
        mockResponse(429, {
          code: "RATE_LIMITED",
          message: "Rate limit exceeded",
        }),
      ),
    ).rejects.toThrow("Rate limit exceeded");
  });

  it("extracts resetIn from JSON body", async () => {
    const res = mockResponse(429, {
      code: "RATE_LIMITED",
      message: "Too many requests",
      resetIn: 120,
    });

    try {
      await handleIfRateLimited(res);
    } catch (err) {
      expect(err).toBeInstanceOf(RateLimitError);
      expect((err as RateLimitError).resetIn).toBe(120);
    }
  });

  it("falls back to Retry-After header when body is not JSON", async () => {
    const res = mockResponse(429, undefined, { "Retry-After": "60" });

    try {
      await handleIfRateLimited(res);
    } catch (err) {
      expect(err).toBeInstanceOf(RateLimitError);
      expect((err as RateLimitError).resetIn).toBe(60);
    }
  });

  it("handles non-JSON 429 gracefully without Retry-After", async () => {
    const res = mockResponse(429, undefined);

    try {
      await handleIfRateLimited(res);
    } catch (err) {
      expect(err).toBeInstanceOf(RateLimitError);
      expect((err as RateLimitError).resetIn).toBeUndefined();
      expect((err as RateLimitError).message).toBe(
        "Too many requests. Please try again later.",
      );
    }
  });

  it("shows a toast notification on 429", async () => {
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
      message: "Search rate limit exceeded Try again in 3 minutes.",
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
      message: "Rate limited Try again in about a minute.",
    });
  });
});
