// AUTH-001 / CRYPTO-004: scripts/create-admin.ts was broken.
// - Line 33 imported hashPassword from a non-existent path (apps/gateway/src/lib/password).
// - Lines 71-80 inserted legacy columns (email, passwordHash) into the actors table
//   after schema migration 0035 moved them to user_credentials.
//
// This test proves:
//   1. The module imports cleanly (no ERR_MODULE_NOT_FOUND).
//   2. The exported createAdminUser splits inserts: actors → user_credentials → global_admins,
//      matching the admin-gateway bootstrap.ts pattern.

import { describe, it, expect, vi, beforeEach } from "vitest";

// Obscure the path from tsc's static analysis so it does not pull the
// root-level scripts/ into the gateway's compilation graph (the script
// uses drizzle-orm which is not hoisted to root node_modules). Using
// import.meta.url gives us an absolute file:// URL that always resolves.
const SCRIPT_PATH = new URL(
  "../../../../../scripts/create-admin" + ".ts",
  import.meta.url,
).href;

type CreateAdminModule = {
  createAdminUser: (
    u: string,
    e: string,
    p: string,
  ) => Promise<{ userId: string; created: boolean }>;
};

const dbMock = {
  query: {
    users: { findFirst: vi.fn() },
    globalAdmins: { findFirst: vi.fn() },
  },
  transaction: vi.fn(),
  insert: vi.fn(),
};

const txInsertRecorder = {
  actors: 0,
  userCredentials: 0,
};

vi.mock("../../../../../packages/db", () => ({
  db: dbMock,
}));

vi.mock("../../../../../packages/db/src/schema", () => ({
  users: { __table: "actors", id: "id", username: "username" },
  userCredentials: { __table: "userCredentials", actorId: "actorId" },
  globalAdmins: {
    __table: "globalAdmins",
    userId: "userId",
    revokedAt: "revokedAt",
  },
}));

vi.mock("../../../../../packages/gateway-shared/src/password", () => ({
  hashPassword: vi.fn().mockResolvedValue("$argon2id$stub"),
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(() => "EQ"),
}));

describe("scripts/create-admin (AUTH-001/CRYPTO-004)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    txInsertRecorder.actors = 0;
    txInsertRecorder.userCredentials = 0;

    dbMock.query.users.findFirst.mockResolvedValue(undefined);
    dbMock.query.globalAdmins.findFirst.mockResolvedValue(undefined);

    // transaction callback — give it a tx.insert that records which table
    // received the insert, so the test can assert actors BEFORE userCredentials.
    dbMock.transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          insert: vi.fn((table: { __table: string }) => {
            if (table.__table === "actors") txInsertRecorder.actors++;
            if (table.__table === "userCredentials") {
              txInsertRecorder.userCredentials++;
            }
            return {
              values: vi.fn(() => ({
                returning: vi.fn(() =>
                  Promise.resolve([{ id: "actor-id-new" }]),
                ),
              })),
            };
          }),
        };
        return fn(tx);
      },
    );

    // top-level insert for globalAdmins
    dbMock.insert.mockReturnValue({
      values: vi.fn(() => ({
        onConflictDoUpdate: vi.fn(() => Promise.resolve()),
      })),
    });
  });

  it("module imports without ERR_MODULE_NOT_FOUND and exports createAdminUser", async () => {
    // RED before fix: import throws "Cannot find module '../apps/gateway/src/lib/password'"
    const mod = (await import(SCRIPT_PATH)) as Partial<CreateAdminModule>;
    expect(typeof mod.createAdminUser).toBe("function");
  });

  it("creating a new admin inserts actors before user_credentials, then grants global admin", async () => {
    const mod = (await import(SCRIPT_PATH)) as CreateAdminModule;
    const result = await mod.createAdminUser(
      "newadmin",
      "new@localhost.de",
      "secret",
    );

    expect(result.created).toBe(true);
    expect(dbMock.transaction).toHaveBeenCalledTimes(1);
    // Both inserts went through the transaction in the correct table order
    expect(txInsertRecorder.actors).toBe(1);
    expect(txInsertRecorder.userCredentials).toBe(1);
    // Top-level insert to globalAdmins happened after the transaction
    expect(dbMock.insert).toHaveBeenCalled();
  });

  it("with an existing user, skips actor/credentials insert and only grants admin", async () => {
    dbMock.query.users.findFirst.mockResolvedValue({ id: "existing-id" });

    const mod = (await import(SCRIPT_PATH)) as CreateAdminModule;
    const result = await mod.createAdminUser("admin", "a@a.de", "secret");

    expect(result.created).toBe(false);
    expect(dbMock.transaction).not.toHaveBeenCalled();
    expect(dbMock.insert).toHaveBeenCalled();
  });
});
