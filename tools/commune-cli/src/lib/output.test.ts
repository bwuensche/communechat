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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let stdoutSpy: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let stderrSpy: any;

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
