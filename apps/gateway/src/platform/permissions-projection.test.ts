import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@commune/db";
import {
  recomputePermissionProjectionsForChannel,
  recomputePermissionProjectionsForMember,
  recomputePermissionProjectionsForServer,
} from "./permissions-projection";

// Track transaction executor calls separately from direct db.execute calls
const txExecute = vi.fn().mockResolvedValue(undefined);

vi.mock("@commune/db", () => ({
  db: {
    execute: vi.fn().mockResolvedValue(undefined),
    transaction: vi.fn(
      async (fn: (tx: { execute: typeof txExecute }) => Promise<void>) => {
        await fn({ execute: txExecute });
      },
    ),
  },
}));

/**
 * Recursively extract all string fragments from a Drizzle sql`` tagged template object.
 * The SQL object has queryChunks containing StringChunk (with .value: string[]),
 * nested SQL objects, Param objects, etc.
 */
function extractSqlStrings(sqlObj: unknown): string {
  if (!sqlObj || typeof sqlObj !== "object") return "";

  // StringChunk: has .value as string[]
  if (
    "value" in sqlObj &&
    Array.isArray((sqlObj as { value: unknown }).value)
  ) {
    const vals = (sqlObj as { value: unknown[] }).value;
    if (vals.every((v) => typeof v === "string")) {
      return vals.join("");
    }
  }

  // SQL object: has queryChunks array
  if (
    "queryChunks" in sqlObj &&
    Array.isArray((sqlObj as { queryChunks: unknown }).queryChunks)
  ) {
    return (sqlObj as { queryChunks: unknown[] }).queryChunks
      .map((chunk) => extractSqlStrings(chunk))
      .join("");
  }

  // getSQL method (SQLWrapper interface)
  if (
    "getSQL" in sqlObj &&
    typeof (sqlObj as { getSQL: unknown }).getSQL === "function"
  ) {
    return extractSqlStrings((sqlObj as { getSQL: () => unknown }).getSQL());
  }

  return "";
}

/** Extract the full SQL text from the first argument passed to an execute mock call */
function sqlFromCall(call: unknown[]): string {
  return extractSqlStrings(call[0]);
}

describe("permissions projection recompute", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txExecute.mockClear();
  });

  describe("recomputePermissionProjectionsForMember", () => {
    it("recomputes all projection rows for a member", async () => {
      await recomputePermissionProjectionsForMember("server-1", "user-1");

      // Server projection: 1 direct db.execute call
      expect(db.execute).toHaveBeenCalledTimes(1);
      // Channel projection: wrapped in transaction, 2 tx.execute calls (DELETE + INSERT)
      expect((db as any).transaction).toHaveBeenCalledTimes(1);
      expect(txExecute).toHaveBeenCalledTimes(2);
    });

    it("includes user_id filter in server projection SQL", async () => {
      await recomputePermissionProjectionsForMember("server-1", "user-1");

      const serverSql = sqlFromCall(
        (db.execute as ReturnType<typeof vi.fn>).mock.calls[0]!,
      );
      expect(serverSql).toContain("user_id");
      expect(serverSql).toContain("member_server_permissions");
    });

    it("includes user_id filter in channel projection SQL", async () => {
      await recomputePermissionProjectionsForMember("server-1", "user-1");

      // DELETE statement should reference user_id
      const deleteSql = sqlFromCall(txExecute.mock.calls[0]!);
      expect(deleteSql).toContain("DELETE");
      expect(deleteSql).toContain("user_id");

      // INSERT statement should reference user_id
      const insertSql = sqlFromCall(txExecute.mock.calls[1]!);
      expect(insertSql).toContain("INSERT INTO member_channel_permissions");
      expect(insertSql).toContain("user_id");
    });
  });

  describe("recomputePermissionProjectionsForServer", () => {
    it("recomputes all projection rows for a server", async () => {
      await recomputePermissionProjectionsForServer("server-1");

      expect(db.execute).toHaveBeenCalledTimes(1);
      expect((db as any).transaction).toHaveBeenCalledTimes(1);
      expect(txExecute).toHaveBeenCalledTimes(2);
    });

    it("does not include AND user_id filter in server projection SQL", async () => {
      await recomputePermissionProjectionsForServer("server-1");

      const serverSql = sqlFromCall(
        (db.execute as ReturnType<typeof vi.fn>).mock.calls[0]!,
      );
      expect(serverSql).toContain("member_server_permissions");
      // Without a userId option, the conditional fragments are empty sql`` --
      // the SQL should NOT contain "AND m.user_id" or "AND mr.user_id" filter clauses
      expect(serverSql).not.toMatch(/AND m\.user_id/);
      expect(serverSql).not.toMatch(/AND mr\.user_id/);
    });
  });

  describe("recomputePermissionProjectionsForChannel", () => {
    it("recomputes channel projection rows for a specific channel", async () => {
      await recomputePermissionProjectionsForChannel("server-1", "channel-1");

      // Channel-only: no direct db.execute (server projection is not called)
      expect(db.execute).not.toHaveBeenCalled();
      // Channel projection wrapped in transaction
      expect((db as any).transaction).toHaveBeenCalledTimes(1);
      expect(txExecute).toHaveBeenCalledTimes(2);
    });

    it("includes channel_id filter in SQL", async () => {
      await recomputePermissionProjectionsForChannel("server-1", "channel-1");

      // DELETE statement should filter by channel_id
      const deleteSql = sqlFromCall(txExecute.mock.calls[0]!);
      expect(deleteSql).toContain("DELETE");
      expect(deleteSql).toContain("channel_id");

      // INSERT statement should reference channel_id in overrides filter
      const insertSql = sqlFromCall(txExecute.mock.calls[1]!);
      expect(insertSql).toContain("member_channel_permissions");
    });

    it("wraps DELETE and INSERT inside a transaction", async () => {
      await recomputePermissionProjectionsForChannel("server-1", "channel-1");

      // Verify transaction was used (not direct db.execute)
      expect((db as any).transaction).toHaveBeenCalledTimes(1);
      expect(db.execute).not.toHaveBeenCalled();
      // Both DELETE and INSERT happen via the transaction executor
      expect(txExecute).toHaveBeenCalledTimes(2);

      // First call is DELETE, second is INSERT
      const firstSql = sqlFromCall(txExecute.mock.calls[0]!);
      const secondSql = sqlFromCall(txExecute.mock.calls[1]!);
      expect(firstSql).toContain("DELETE");
      expect(secondSql).toContain("INSERT");
    });

    it("uses provided transaction directly without wrapping", async () => {
      const customTx = { execute: vi.fn().mockResolvedValue(undefined) };

      await recomputePermissionProjectionsForChannel(
        "server-1",
        "channel-1",
        customTx as any,
      );

      // Should NOT call db.transaction since a custom tx was provided
      expect((db as any).transaction).not.toHaveBeenCalled();
      // Should use the provided tx directly
      expect(customTx.execute).toHaveBeenCalledTimes(2);
    });
  });
});
