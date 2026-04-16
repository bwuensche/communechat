import { describe, it, expect } from "vitest";
import {
  CliError,
  cliErrorCodeFromStatus,
  DEFAULT_NEXT_ACTIONS_BY_CODE,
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

  it("preserves nextActions when provided", () => {
    const err = new CliError({
      code: "E_USAGE",
      message: "bad",
      nextActions: [{ command: "commune-cli auth login", docsRef: "RECIPE_2" }],
    });
    expect(err.nextActions).toEqual([
      { command: "commune-cli auth login", docsRef: "RECIPE_2" },
    ]);
  });

  it("leaves nextActions undefined by default", () => {
    const err = new CliError({ code: "E_USAGE", message: "bad" });
    expect(err.nextActions).toBeUndefined();
  });
});

describe("DEFAULT_NEXT_ACTIONS_BY_CODE", () => {
  it("seeds a retry target for E_AUTH", () => {
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_AUTH).toEqual([
      { command: "commune-cli auth login", docsRef: "RECIPE_2" },
    ]);
  });

  it("seeds `commune-cli doctor` for E_NETWORK", () => {
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_NETWORK).toEqual([
      { command: "commune-cli doctor" },
    ]);
  });

  it("seeds the drift-bypass suggestion for E_GATEWAY_VERSION_MISMATCH", () => {
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_GATEWAY_VERSION_MISMATCH).toEqual([
      { command: "commune-cli", args: { "allow-version-drift": true } },
    ]);
  });

  it("omits entries for codes without a generic retry", () => {
    // Rather than ship a fake retry string, these codes rely on per-site
    // nextActions or the prose `hint` alone.
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_VALIDATION).toBeUndefined();
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_USAGE).toBeUndefined();
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_NOT_FOUND).toBeUndefined();
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_CONFLICT).toBeUndefined();
    expect(DEFAULT_NEXT_ACTIONS_BY_CODE.E_RATE_LIMITED).toBeUndefined();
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
