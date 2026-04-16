import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  setOutputPreferences,
  writeSuccess,
  writeError,
  writeStream,
  writeProgress,
} from "./output";
import { CliError } from "./errors";

// Tests assert on the JSON envelope path by forcing `json: true` so we don't
// have to stub out isTTY. Pretty rendering is exercised in a separate test
// with isTTY temporarily enabled.

describe("output envelopes (JSON mode)", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setOutputPreferences({ json: true, quiet: false });
    stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
    stderrSpy = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  it("writeSuccess emits a success envelope on stdout", () => {
    writeSuccess({ hello: "world" }, { requestId: "req_123" });
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    expect(call).toBeDefined();
    const parsed = JSON.parse(String(call).trim());
    expect(parsed).toEqual({
      ok: true,
      data: { hello: "world" },
      requestId: "req_123",
      warnings: [],
    });
  });

  it("writeError emits an error envelope with hint", () => {
    const err = new CliError({
      code: "E_AUTH",
      message: "no token",
      hint: "log in first",
    });
    writeError(err);
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    expect(parsed.ok).toBe(false);
    expect(parsed.error.code).toBe("E_AUTH");
    expect(parsed.error.message).toBe("no token");
    expect(parsed.error.hint).toBe("log in first");
  });

  it("writeError falls back to default hint when none supplied", () => {
    const err = new CliError({ code: "E_NETWORK", message: "unreachable" });
    writeError(err);
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    expect(parsed.error.hint).toContain("Gateway is unreachable");
  });

  it("writeError carries per-site nextActions verbatim on the error envelope", () => {
    const err = new CliError({
      code: "E_USAGE",
      message: "refusing to delete without --yes",
      hint: "re-run with --yes",
      nextActions: [
        { command: "commune-cli file delete", args: { yes: true } },
      ],
    });
    writeError(err);
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    expect(parsed.error.nextActions).toEqual([
      { command: "commune-cli file delete", args: { yes: true } },
    ]);
    // Hint stays independent — not synthesized from nextActions.
    expect(parsed.error.hint).toBe("re-run with --yes");
  });

  it("writeError falls back to DEFAULT_NEXT_ACTIONS_BY_CODE when unset", () => {
    const err = new CliError({ code: "E_AUTH", message: "no token" });
    writeError(err);
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    expect(parsed.error.nextActions).toEqual([
      { command: "commune-cli auth login", docsRef: "RECIPE_2" },
    ]);
  });

  it("writeError omits nextActions when neither per-site nor default exists", () => {
    // E_VALIDATION has no default nextActions and no per-site override here.
    const err = new CliError({
      code: "E_VALIDATION",
      message: "bad flag",
    });
    writeError(err);
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    expect(parsed.error.nextActions).toBeUndefined();
  });

  it("writeError treats an explicit empty nextActions[] as absent on the wire", () => {
    const err = new CliError({
      code: "E_AUTH",
      message: "no token",
      nextActions: [],
    });
    writeError(err);
    const call = stdoutSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    // An empty array would be lying — "here are zero retries for you." We
    // omit the field entirely so agents can cleanly check `if (nextActions)`.
    expect(parsed.error.nextActions).toBeUndefined();
  });

  it("writeStream emits one envelope per item plus a done envelope", () => {
    writeStream([{ a: 1 }, { a: 2 }], { requestId: "req_stream" });
    const lines = stdoutSpy.mock.calls.map((c: unknown[]) =>
      String(c[0]).trim(),
    );
    expect(lines.length).toBe(3);
    const first = JSON.parse(lines[0]!);
    const second = JSON.parse(lines[1]!);
    const done = JSON.parse(lines[2]!);
    expect(first).toMatchObject({ ok: true, seq: 0, data: { a: 1 } });
    expect(second).toMatchObject({ ok: true, seq: 1, data: { a: 2 } });
    expect(done).toMatchObject({
      ok: true,
      done: true,
      seq: 2,
      count: 2,
      requestId: "req_stream",
    });
  });

  it("writeProgress goes to stderr as NDJSON", () => {
    writeProgress({ step: "1/health", status: "ok" });
    const call = stderrSpy.mock.calls.at(-1)?.[0];
    const parsed = JSON.parse(String(call).trim());
    expect(parsed).toEqual({ step: "1/health", status: "ok" });
  });

  it("writeProgress is suppressed when --quiet", () => {
    setOutputPreferences({ json: true, quiet: true });
    writeProgress({ step: "1/health", status: "ok" });
    expect(stderrSpy).not.toHaveBeenCalled();
  });
});

describe("TTY pretty-rendered errors", () => {
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let originalIsTTY: boolean | undefined;

  beforeEach(() => {
    setOutputPreferences({ json: false, quiet: false });
    originalIsTTY = process.stdout.isTTY;
    Object.defineProperty(process.stdout, "isTTY", {
      configurable: true,
      value: true,
    });
    stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    Object.defineProperty(process.stdout, "isTTY", {
      configurable: true,
      value: originalIsTTY,
    });
  });

  function lines(): string[] {
    return stdoutSpy.mock.calls
      .map((c: unknown[]) => String(c[0]))
      .join("")
      .split("\n")
      .filter((l: string) => l.length > 0);
  }

  it("renders a `try:` line synthesized from nextActions[0] when hint is absent", () => {
    // E_GENERIC has no DEFAULT_HINT_BY_CODE entry, so env.error.hint stays
    // undefined and the synthesized try-line path is the only branch taken.
    const err = new CliError({
      code: "E_GENERIC",
      message: "missing flag",
      nextActions: [
        { command: "commune-cli file delete", args: { yes: true } },
      ],
    });
    writeError(err);
    const output = lines();
    expect(output.some((l) => l.includes("try: commune-cli file delete"))).toBe(
      true,
    );
    expect(output.some((l) => l.includes("hint:"))).toBe(false);
  });

  it("prefers the prose hint over the synthesized try line when both exist", () => {
    const err = new CliError({
      code: "E_AUTH",
      message: "no token",
      hint: "log in explicitly",
      nextActions: [{ command: "commune-cli auth login" }],
    });
    writeError(err);
    const output = lines();
    expect(output.some((l) => l.includes("hint: log in explicitly"))).toBe(
      true,
    );
    expect(output.some((l) => l.includes("try:"))).toBe(false);
  });
});
