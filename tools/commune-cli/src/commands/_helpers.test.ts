// Unit tests for resolveServerId / resolveChannelId / resolveChannelIdOptional.
//
// Precedence table (strict): flag > env > ctx.defaults > throw (or undefined).

import { describe, it, expect } from "vitest";

import {
  resolveChannelId,
  resolveChannelIdOptional,
  resolveServerId,
} from "./_helpers";
import type { CommandContext } from "../lib/context";

function ctxWith(defaults: {
  serverId?: string;
  channelId?: string;
}): CommandContext {
  return { defaults } as unknown as CommandContext;
}

describe("resolveServerId", () => {
  it("returns the flag value when provided", () => {
    expect(
      resolveServerId("srv_flag", ctxWith({ serverId: "srv_default" }), {
        COMMUNE_SERVER_ID: "srv_env",
      } as NodeJS.ProcessEnv),
    ).toBe("srv_flag");
  });

  it("falls back to env when flag is missing", () => {
    expect(
      resolveServerId(undefined, ctxWith({ serverId: "srv_default" }), {
        COMMUNE_SERVER_ID: "srv_env",
      } as NodeJS.ProcessEnv),
    ).toBe("srv_env");
  });

  it("falls back to profile default when flag and env are missing", () => {
    expect(
      resolveServerId(
        undefined,
        ctxWith({ serverId: "srv_default" }),
        {} as NodeJS.ProcessEnv,
      ),
    ).toBe("srv_default");
  });

  it("throws E_USAGE with a hint when nothing is set", () => {
    expect(() =>
      resolveServerId(undefined, ctxWith({}), {} as NodeJS.ProcessEnv),
    ).toThrow(/--server-id is required/);
  });

  it("throws with an actionable hint mentioning config defaults set", () => {
    try {
      resolveServerId(undefined, ctxWith({}), {} as NodeJS.ProcessEnv);
      expect.fail("expected throw");
    } catch (err) {
      expect((err as { hint?: string }).hint).toContain(
        "commune-cli config defaults set --server-id",
      );
    }
  });

  it("treats an empty-string flag value as missing", () => {
    expect(
      resolveServerId("", ctxWith({ serverId: "srv_default" }), {
        COMMUNE_SERVER_ID: "",
      } as NodeJS.ProcessEnv),
    ).toBe("srv_default");
  });
});

describe("resolveChannelId", () => {
  it("returns the flag value when provided", () => {
    expect(
      resolveChannelId("ch_flag", ctxWith({ channelId: "ch_default" }), {
        COMMUNE_CHANNEL_ID: "ch_env",
      } as NodeJS.ProcessEnv),
    ).toBe("ch_flag");
  });

  it("falls back to env when flag is missing", () => {
    expect(
      resolveChannelId(undefined, ctxWith({ channelId: "ch_default" }), {
        COMMUNE_CHANNEL_ID: "ch_env",
      } as NodeJS.ProcessEnv),
    ).toBe("ch_env");
  });

  it("falls back to profile default when flag and env are missing", () => {
    expect(
      resolveChannelId(
        undefined,
        ctxWith({ channelId: "ch_default" }),
        {} as NodeJS.ProcessEnv,
      ),
    ).toBe("ch_default");
  });

  it("throws E_USAGE when nothing is set", () => {
    expect(() =>
      resolveChannelId(undefined, ctxWith({}), {} as NodeJS.ProcessEnv),
    ).toThrow(/--channel-id is required/);
  });
});

describe("resolveChannelIdOptional", () => {
  it("returns the flag value when provided", () => {
    expect(
      resolveChannelIdOptional(
        "ch_flag",
        ctxWith({ channelId: "ch_default" }),
        {} as NodeJS.ProcessEnv,
      ),
    ).toBe("ch_flag");
  });

  it("falls back to env and then default", () => {
    expect(
      resolveChannelIdOptional(
        undefined,
        ctxWith({ channelId: "ch_default" }),
        { COMMUNE_CHANNEL_ID: "ch_env" } as NodeJS.ProcessEnv,
      ),
    ).toBe("ch_env");
    expect(
      resolveChannelIdOptional(
        undefined,
        ctxWith({ channelId: "ch_default" }),
        {} as NodeJS.ProcessEnv,
      ),
    ).toBe("ch_default");
  });

  it("returns undefined (no throw) when nothing is set", () => {
    expect(
      resolveChannelIdOptional(undefined, ctxWith({}), {} as NodeJS.ProcessEnv),
    ).toBeUndefined();
  });
});
