// Unit tests for `config defaults {set,show,clear}` — local profile I/O,
// no HTTP.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { promises as fs } from "fs";

import { clearDefaults, setDefaults, showDefaults } from "./config";
import {
  createTempProfileLocation,
  loadProfile,
  saveProfile,
  type MonorepoProfileLocation,
} from "../lib/profile";

describe("config defaults", () => {
  let loc: MonorepoProfileLocation;

  beforeEach(async () => {
    loc = await createTempProfileLocation();
    await saveProfile(
      "dev",
      { apiUrl: "http://localhost:3000", token: "cmc_test" },
      loc,
    );
  });

  afterEach(async () => {
    await fs.rm(loc.repoRoot, { recursive: true, force: true });
  });

  describe("setDefaults", () => {
    it("upserts channelId on the active profile", async () => {
      const result = await setDefaults("dev", { channelId: "ch_abc" }, loc);
      expect(result.defaults).toEqual({ serverId: null, channelId: "ch_abc" });
      const loaded = await loadProfile("dev", loc);
      expect(loaded?.entry.defaults).toEqual({ channelId: "ch_abc" });
    });

    it("upserts both serverId and channelId in one call", async () => {
      const result = await setDefaults(
        "dev",
        { serverId: "srv_1", channelId: "ch_1" },
        loc,
      );
      expect(result.defaults).toEqual({
        serverId: "srv_1",
        channelId: "ch_1",
      });
    });

    it("preserves the untouched field on subsequent calls", async () => {
      await setDefaults("dev", { serverId: "srv_1" }, loc);
      await setDefaults("dev", { channelId: "ch_1" }, loc);
      const loaded = await loadProfile("dev", loc);
      expect(loaded?.entry.defaults).toEqual({
        serverId: "srv_1",
        channelId: "ch_1",
      });
    });

    it("preserves unrelated profile fields (token, apiUrl) across writes", async () => {
      await setDefaults("dev", { channelId: "ch_1" }, loc);
      const loaded = await loadProfile("dev", loc);
      expect(loaded?.entry.token).toBe("cmc_test");
      expect(loaded?.entry.apiUrl).toBe("http://localhost:3000");
    });

    it("throws E_USAGE when both fields are missing", async () => {
      await expect(setDefaults("dev", {}, loc)).rejects.toMatchObject({
        code: "E_USAGE",
        exitCode: 2,
      });
    });

    it("throws E_USAGE when the profile does not exist", async () => {
      await expect(
        setDefaults("nonexistent", { channelId: "ch_1" }, loc),
      ).rejects.toMatchObject({ code: "E_USAGE" });
    });
  });

  describe("showDefaults", () => {
    it("emits null for each field when no defaults are set", async () => {
      const result = await showDefaults("dev", loc);
      expect(result).toEqual({
        profile: "dev",
        defaults: { serverId: null, channelId: null },
      });
    });

    it("emits set values", async () => {
      await setDefaults("dev", { serverId: "srv_1", channelId: "ch_1" }, loc);
      const result = await showDefaults("dev", loc);
      expect(result.defaults).toEqual({
        serverId: "srv_1",
        channelId: "ch_1",
      });
    });

    it("returns a structured empty view when the profile does not exist", async () => {
      const result = await showDefaults("nonexistent", loc);
      expect(result).toEqual({
        profile: "nonexistent",
        defaults: { serverId: null, channelId: null },
      });
    });
  });

  describe("clearDefaults", () => {
    beforeEach(async () => {
      await setDefaults("dev", { serverId: "srv_1", channelId: "ch_1" }, loc);
    });

    it("clears only channelId when --channel-id is passed", async () => {
      const result = await clearDefaults("dev", { channelId: true }, loc);
      expect(result.defaults).toEqual({ serverId: "srv_1", channelId: null });
      const loaded = await loadProfile("dev", loc);
      expect(loaded?.entry.defaults).toEqual({ serverId: "srv_1" });
    });

    it("clears only serverId when --server-id is passed", async () => {
      const result = await clearDefaults("dev", { serverId: true }, loc);
      expect(result.defaults).toEqual({ serverId: null, channelId: "ch_1" });
    });

    it("clears both when --all is passed", async () => {
      const result = await clearDefaults("dev", { all: true }, loc);
      expect(result.defaults).toEqual({ serverId: null, channelId: null });
      const loaded = await loadProfile("dev", loc);
      expect(loaded?.entry.defaults).toBeUndefined();
    });

    it("throws E_USAGE when called with no flags", async () => {
      await expect(clearDefaults("dev", {}, loc)).rejects.toMatchObject({
        code: "E_USAGE",
        exitCode: 2,
      });
    });

    it("is a no-op when the profile does not exist (idempotent)", async () => {
      const result = await clearDefaults("nonexistent", { all: true }, loc);
      expect(result.defaults).toEqual({ serverId: null, channelId: null });
    });
  });
});
