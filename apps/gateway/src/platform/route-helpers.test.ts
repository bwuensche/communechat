// Route helper tests — getErrorStatus mapping

import { describe, it, expect } from "vitest";
import { getErrorStatus } from "./route-helpers";

describe("getErrorStatus", () => {
  // 403 — Forbidden
  it.each([
    ["NOT_MEMBER", 403],
    ["PERMISSION_DENIED", 403],
    ["NOT_OWNER", 403],
  ] as const)("should map %s → %d", (code, expected) => {
    expect(getErrorStatus(code)).toBe(expected);
  });

  // 404 — Not Found
  it.each([
    ["MESSAGE_NOT_FOUND", 404],
    ["SERVER_NOT_FOUND", 404],
    ["USER_NOT_FOUND", 404],
    ["CHANNEL_NOT_FOUND", 404],
    ["NOT_FOUND", 404],
  ] as const)("should map %s → %d", (code, expected) => {
    expect(getErrorStatus(code)).toBe(expected);
  });

  // 401 — Unauthorized
  it.each([
    ["INVALID_CREDENTIALS", 401],
    ["TOKEN_EXPIRED", 401],
    ["TOKEN_INVALID", 401],
  ] as const)("should map %s → %d", (code, expected) => {
    expect(getErrorStatus(code)).toBe(expected);
  });

  // 409 — Conflict
  it.each([
    ["THREAD_EXISTS", 409],
    ["ALREADY_MEMBER", 409],
    ["EMAIL_EXISTS", 409],
  ] as const)("should map %s → %d", (code, expected) => {
    expect(getErrorStatus(code)).toBe(expected);
  });

  // Single-entry categories
  it("should map FILE_TOO_LARGE → 413", () => {
    expect(getErrorStatus("FILE_TOO_LARGE")).toBe(413);
  });

  it("should map RATE_LIMITED → 429", () => {
    expect(getErrorStatus("RATE_LIMITED")).toBe(429);
  });

  it.each([
    ["INTERNAL_ERROR", 500],
    ["UPLOAD_FAILED", 500],
  ] as const)("should map %s → %d", (code, expected) => {
    expect(getErrorStatus(code)).toBe(expected);
  });

  it("should map MEDIA_SERVICE_ERROR → 502", () => {
    expect(getErrorStatus("MEDIA_SERVICE_ERROR")).toBe(502);
  });

  // Default fallback
  it("should return 400 for unknown error codes", () => {
    expect(getErrorStatus("SOMETHING_UNKNOWN")).toBe(400);
    expect(getErrorStatus("")).toBe(400);
  });
});
