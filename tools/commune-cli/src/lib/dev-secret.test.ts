// Unit tests for the CLI-side dev-secret file reader.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";
import path from "path";

import { readDevSecretFile } from "./dev-secret";
import {
  createTempProfileLocation,
  type MonorepoProfileLocation,
} from "./profile";

describe("readDevSecretFile", () => {
  let loc: MonorepoProfileLocation;

  beforeEach(async () => {
    loc = await createTempProfileLocation("commune-cli-dev-secret-");
    await fs.mkdir(loc.dir, { recursive: true, mode: 0o700 });
  });

  afterEach(async () => {
    await fs.rm(loc.repoRoot, { recursive: true, force: true });
  });

  it("returns undefined when the file does not exist", () => {
    expect(readDevSecretFile(loc.dir)).toBeUndefined();
  });

  it("returns the trimmed contents when the file exists", async () => {
    await fs.writeFile(
      path.join(loc.dir, "dev-secret"),
      "some-sufficiently-long-secret-value\n",
      { mode: 0o600 },
    );
    expect(readDevSecretFile(loc.dir)).toBe(
      "some-sufficiently-long-secret-value",
    );
  });

  it("returns undefined for suspiciously short contents", async () => {
    await fs.writeFile(path.join(loc.dir, "dev-secret"), "short\n", {
      mode: 0o600,
    });
    expect(readDevSecretFile(loc.dir)).toBeUndefined();
  });

  it("returns undefined for an empty file", async () => {
    await fs.writeFile(path.join(loc.dir, "dev-secret"), "", { mode: 0o600 });
    expect(readDevSecretFile(loc.dir)).toBeUndefined();
  });
});
