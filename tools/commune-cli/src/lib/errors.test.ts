import { describe, it, expect } from "vitest";
import {
  CliError,
  cliErrorCodeFromStatus,
  EXIT_CODE_BY_ERROR_CODE,
} from "./errors";

describe("CliError", () => {
  it("defaults exitCode from the code table", () => {
    const err = new CliError({ code: "E_AUTH", message: "nope" });
    expect(err.exitCode).toBe(EXIT_CODE_BY_ERROR_CODE.E_AUTH);
    expect(err.exitCode).toBe(4);
  });

  it("allows exitCode override", () => {
    const err = new CliError({
      code: "E_GENERIC",
      message: "custom",
      exitCode: 42,
    });
    expect(err.exitCode).toBe(42);
  });

  it("preserves hint and docs when provided", () => {
    const err = new CliError({
      code: "E_VALIDATION",
      message: "bad",
      hint: "fix it",
      docs: "commune-cli help",
    });
    expect(err.hint).toBe("fix it");
    expect(err.docs).toBe("commune-cli help");
  });
});

describe("cliErrorCodeFromStatus", () => {
  it.each([
    [400, "E_VALIDATION"],
    [401, "E_AUTH"],
    [403, "E_AUTH"],
    [404, "E_NOT_FOUND"],
    [409, "E_CONFLICT"],
    [422, "E_VALIDATION"],
    [429, "E_RATE_LIMITED"],
    [500, "E_SERVER"],
    [503, "E_SERVER"],
    [418, "E_GENERIC"],
  ] as const)("maps HTTP %i → %s", (status, expected) => {
    expect(cliErrorCodeFromStatus(status)).toBe(expected);
  });
});
