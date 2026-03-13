// Result type constructor tests

import { describe, it, expect } from "vitest";
import { ok, err } from "./result";
import type { Result } from "./result";

describe("Result constructors", () => {
  describe("ok", () => {
    it("should return { ok: true, value }", () => {
      const result = ok(42);
      expect(result).toEqual({ ok: true, value: 42 });
    });

    it("should work with object values", () => {
      const result = ok({ id: "abc", name: "test" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ id: "abc", name: "test" });
      }
    });

    it("should work with null and undefined", () => {
      expect(ok(null)).toEqual({ ok: true, value: null });
      expect(ok(undefined)).toEqual({ ok: true, value: undefined });
    });
  });

  describe("err", () => {
    it("should return { ok: false, error: { code, message } }", () => {
      const result = err("NOT_FOUND", "Thing not found");
      expect(result).toEqual({
        ok: false,
        error: { code: "NOT_FOUND", message: "Thing not found" },
      });
    });

    it("should preserve the error code and message", () => {
      const result = err("PERMISSION_DENIED", "Missing access");
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("PERMISSION_DENIED");
        expect(result.error.message).toBe("Missing access");
      }
    });
  });

  describe("type narrowing", () => {
    it("should narrow to value on ok check", () => {
      const result: Result<string> = ok("hello");
      if (result.ok) {
        // TypeScript narrows to { ok: true; value: string }
        const value: string = result.value;
        expect(value).toBe("hello");
      } else {
        throw new Error("Expected ok result");
      }
    });

    it("should narrow to error on not-ok check", () => {
      const result: Result<string> = err("BAD", "bad input");
      if (!result.ok) {
        // TypeScript narrows to { ok: false; error: ServiceError }
        const code: string = result.error.code;
        expect(code).toBe("BAD");
      } else {
        throw new Error("Expected error result");
      }
    });
  });
});
