import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@commune/db";
import {
  recomputePermissionProjectionsForChannel,
  recomputePermissionProjectionsForMember,
  recomputePermissionProjectionsForServer,
} from "./permissions-projection";

vi.mock("@commune/db", () => ({
  db: {
    execute: vi.fn().mockResolvedValue(undefined),
  },
}));

describe("permissions projection recompute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("recomputes all projection rows for a member", async () => {
    await recomputePermissionProjectionsForMember("server-1", "user-1");

    // server projection insert + channel projection delete + channel projection insert
    expect(db.execute).toHaveBeenCalledTimes(3);
  });

  it("recomputes all projection rows for a server", async () => {
    await recomputePermissionProjectionsForServer("server-1");

    expect(db.execute).toHaveBeenCalledTimes(3);
  });

  it("recomputes channel projection rows for a specific channel", async () => {
    await recomputePermissionProjectionsForChannel("server-1", "channel-1");

    // channel projection delete + insert
    expect(db.execute).toHaveBeenCalledTimes(2);
  });
});
