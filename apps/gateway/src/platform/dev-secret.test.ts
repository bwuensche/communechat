/* eslint-disable security/detect-non-literal-fs-filename */
// Tests for the dev-bootstrap secret resolver.
//
// Covers the env > file > generate precedence chain plus the hard
// production short-circuit. Uses a temp directory as a fake repo root so
// tests never touch the real `.commune-cli/` at repo root.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import path from "node:path";
import os from "node:os";

import type { Logger } from "@commune/utils/logger";

import { getDevSecretPath, resolveDevBootstrapSecret } from "./dev-secret";

type LogCall = { level: string; message: string };

function makeLogger(): { calls: LogCall[]; log: Logger } {
  const calls: LogCall[] = [];
  const stub = {
    info: (msg: string) => calls.push({ level: "info", message: msg }),
    warn: (msg: string) => calls.push({ level: "warn", message: msg }),
    error: (msg: string) => calls.push({ level: "error", message: msg }),
    debug: (msg: string) => calls.push({ level: "debug", message: msg }),
    fatal: (msg: string) => calls.push({ level: "fatal", message: msg }),
    trace: (msg: string) => calls.push({ level: "trace", message: msg }),
    getChild: () => stub,
  };
  return { calls, log: stub as unknown as Logger };
}

describe("resolveDevBootstrapSecret", () => {
  let tmpRepo: string;

  beforeEach(() => {
    tmpRepo = mkdtempSync(path.join(os.tmpdir(), "gateway-dev-secret-"));
    // Fake pnpm-workspace.yaml so any accidental findRepoRoot lookups land here
    writeFileSync(path.join(tmpRepo, "pnpm-workspace.yaml"), "packages: []\n");
  });

  afterEach(() => {
    rmSync(tmpRepo, { recursive: true, force: true });
  });

  it("returns undefined in production and touches nothing on disk", () => {
    const { log, calls } = makeLogger();
    const result = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: { NODE_ENV: "production" },
    });
    expect(result).toBeUndefined();
    expect(existsSync(getDevSecretPath(tmpRepo))).toBe(false);
    expect(calls).toEqual([]);
  });

  it("prefers the env var when set", () => {
    const { log } = makeLogger();
    const result = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: { DEV_BOOTSTRAP_TOKEN: "from-env-xyz" },
    });
    expect(result?.value).toBe("from-env-xyz");
    expect(result?.source).toBe("env");
    // Env path should not write the file.
    expect(existsSync(getDevSecretPath(tmpRepo))).toBe(false);
  });

  it("reads an existing file when the env var is unset", () => {
    const existing = "a".repeat(32);
    const secretPath = getDevSecretPath(tmpRepo);
    mkdirSync(path.dirname(secretPath), { recursive: true });
    writeFileSync(secretPath, existing + "\n");

    const { log } = makeLogger();
    const result = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: {},
    });
    expect(result?.value).toBe(existing);
    expect(result?.source).toBe("file");
  });

  it("generates and writes the file atomically with mode 0600", () => {
    const { log } = makeLogger();
    const result = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: {},
      generate: () => "generated-test-secret-12345",
    });

    expect(result?.value).toBe("generated-test-secret-12345");
    expect(result?.source).toBe("generated");

    const secretPath = getDevSecretPath(tmpRepo);
    expect(existsSync(secretPath)).toBe(true);
    expect(readFileSync(secretPath, "utf8")).toBe(
      "generated-test-secret-12345",
    );

    // Verify mode 0600 (owner rw only).
    const mode = statSync(secretPath).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it("regenerates when the existing file is too short to be trusted", () => {
    const secretPath = getDevSecretPath(tmpRepo);
    mkdirSync(path.dirname(secretPath), { recursive: true });
    writeFileSync(secretPath, "short");

    const { log } = makeLogger();
    const result = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: {},
      generate: () => "a-proper-replacement-secret-xxx",
    });

    expect(result?.value).toBe("a-proper-replacement-secret-xxx");
    expect(result?.source).toBe("generated");
    expect(readFileSync(secretPath, "utf8")).toBe(
      "a-proper-replacement-secret-xxx",
    );
  });

  it("reuses the same value across successive calls", () => {
    const { log } = makeLogger();
    const first = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: {},
      generate: () => "first-call-generated-secret",
    });
    const second = resolveDevBootstrapSecret(log, {
      repoRoot: tmpRepo,
      env: {},
      generate: () => "should-not-be-used",
    });
    expect(first?.value).toBe("first-call-generated-secret");
    expect(second?.value).toBe("first-call-generated-secret");
    expect(second?.source).toBe("file");
  });
});
