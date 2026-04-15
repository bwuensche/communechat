// Dev bootstrap service + route tests.
//
// Covers:
//   - Env unset ⇒ router not mounted (simulated: router factory returns null)
//   - Route auth: missing header ⇒ 401, wrong bearer ⇒ 401, correct ⇒ 201
//   - Happy path: emailVerified: true persisted
//   - Conflict: existing email ⇒ 409 with `existing` populated
//   - Zod validation: missing email / bad email / bad username ⇒ 400

import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

// Mock logger before other mocks.
const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
}));
vi.mock("@commune/utils/logger", () => ({
  getLogger: () => mockLogger,
  createLogger: () => mockLogger,
  setupLogging: vi.fn().mockResolvedValue(undefined),
}));

// Mock the database layer with a chainable insert/select/update API.
const credentialInsertCalls: Array<Record<string, unknown>> = [];
const userInsertCalls: Array<Record<string, unknown>> = [];

vi.mock("@commune/db", () => {
  const selectMock = vi.fn();

  const userInsertReturning = vi.fn();
  const credentialInsertReturning = vi.fn().mockResolvedValue([]);

  const userInsertValues = vi.fn((values: Record<string, unknown>) => {
    userInsertCalls.push(values);
    return { returning: userInsertReturning };
  });
  const credentialInsertValues = vi.fn((values: Record<string, unknown>) => {
    credentialInsertCalls.push(values);
    return { returning: credentialInsertReturning };
  });

  const insertMock = vi.fn((table: unknown) => {
    if (table === "users-table") {
      return { values: userInsertValues };
    }
    if (table === "credentials-table") {
      return { values: credentialInsertValues };
    }
    // Fallback — should not happen in these tests.
    return {
      values: vi.fn(() => ({ returning: vi.fn().mockResolvedValue([]) })),
    };
  });

  const txObject = {
    insert: insertMock,
  };

  return {
    db: {
      query: {
        users: {
          findFirst: vi.fn(),
        },
      },
      select: selectMock,
      insert: insertMock,
      transaction: vi.fn(
        async (fn: (tx: typeof txObject) => Promise<unknown>) => {
          return fn(txObject);
        },
      ),
      __userInsertReturning: userInsertReturning,
      __credentialInsertReturning: credentialInsertReturning,
    },
    users: "users-table",
    userCredentials: "credentials-table",
  };
});

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((col: unknown, val: unknown) => ({ type: "eq", col, val })),
}));

vi.mock("../../platform/password", () => ({
  hashPassword: vi.fn().mockResolvedValue("argon2-hash"),
}));

// markPublic is imported by routes.ts; give it a no-op passthrough.
vi.mock("../../platform/auth-gate", () => ({
  markPublic: () => async (_c: unknown, next: () => Promise<void>) => {
    await next();
  },
}));

// Mock the tokens service so the createApiToken path can be exercised without
// touching apiTokens DB logic. Tests that need a specific token shape set up
// the mock return value explicitly.
const mockGenerateApiToken = vi.hoisted(() => vi.fn());
const mockListApiTokens = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ ok: true, value: [] }),
);
const mockRevokeApiToken = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ ok: true, value: { ok: true } }),
);
vi.mock("../tokens/service", () => ({
  generateToken: mockGenerateApiToken,
  listTokens: mockListApiTokens,
  revokeToken: mockRevokeApiToken,
}));

import { db } from "@commune/db";
import { createDevUser } from "./service";
import { devRoutes } from "./routes";

// The cast is ugly but this is the only way vitest + the dynamic factory above
// can thread the mocked return values through to individual tests.
const userInsertReturning = (
  db as unknown as {
    __userInsertReturning: ReturnType<typeof vi.fn>;
  }
).__userInsertReturning;

const VALID_PASSWORD_HASH = "a".repeat(64);

function mockSelectReturns(rows: unknown[]) {
  (db.select as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(rows),
    }),
  });
}

describe("dev-service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userInsertCalls.length = 0;
    credentialInsertCalls.length = 0;
  });

  describe("createDevUser", () => {
    it("creates a pre-verified user on the happy path", async () => {
      // No existing email.
      mockSelectReturns([]);
      // No existing username.
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);

      const createdAt = new Date("2026-01-01T00:00:00Z");
      userInsertReturning.mockResolvedValue([
        {
          id: "usr_new",
          username: "alice",
          displayName: "Alice",
          createdAt,
        },
      ]);

      const result = await createDevUser({
        email: "Alice@Example.com",
        username: "Alice",
        password: VALID_PASSWORD_HASH,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({
          id: "usr_new",
          email: "alice@example.com",
          username: "alice",
          displayName: "Alice",
          createdAt,
        });
      }

      // Credentials row must carry emailVerified: true.
      expect(credentialInsertCalls).toHaveLength(1);
      expect(credentialInsertCalls[0]).toMatchObject({
        actorId: "usr_new",
        email: "alice@example.com",
        passwordHash: "argon2-hash",
        emailVerified: true,
        verificationToken: null,
      });
    });

    it("returns EMAIL_EXISTS with existing user attached on conflict", async () => {
      mockSelectReturns([
        { actorId: "usr_existing", email: "bob@example.com" },
      ]);
      const existingCreatedAt = new Date("2025-12-01T00:00:00Z");
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "usr_existing",
        username: "bob",
        displayName: "Bob",
        createdAt: existingCreatedAt,
      });

      const result = await createDevUser({
        email: "bob@example.com",
        username: "bob",
        password: VALID_PASSWORD_HASH,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("EMAIL_EXISTS");
        expect(result.existing).toEqual({
          id: "usr_existing",
          email: "bob@example.com",
          username: "bob",
          displayName: "Bob",
          createdAt: existingCreatedAt,
        });
      }
      // Should not have attempted any insert.
      expect(userInsertCalls).toHaveLength(0);
      expect(credentialInsertCalls).toHaveLength(0);
    });

    it("returns USERNAME_EXISTS when email is free but username is taken", async () => {
      mockSelectReturns([]);
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "usr_other",
        username: "carol",
        displayName: "Carol",
        createdAt: new Date(),
      });

      const result = await createDevUser({
        email: "carol@example.com",
        username: "carol",
        password: VALID_PASSWORD_HASH,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("USERNAME_EXISTS");
      }
    });
  });
});

describe("dev-routes", () => {
  const ORIGINAL_TOKEN = process.env.DEV_BOOTSTRAP_TOKEN;

  beforeEach(() => {
    vi.clearAllMocks();
    userInsertCalls.length = 0;
    credentialInsertCalls.length = 0;
  });

  afterAll(() => {
    if (ORIGINAL_TOKEN === undefined) {
      delete process.env.DEV_BOOTSTRAP_TOKEN;
    } else {
      process.env.DEV_BOOTSTRAP_TOKEN = ORIGINAL_TOKEN;
    }
  });

  async function post(
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return devRoutes.request("/users", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  it("returns 401 when no Authorization header is present", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    const res = await post({
      email: "a@b.com",
      username: "alice",
      password: VALID_PASSWORD_HASH,
    });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("AUTH_REQUIRED");
  });

  it("returns 401 when Authorization uses a wrong token", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    const res = await post(
      {
        email: "a@b.com",
        username: "alice",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer wrong-token-value" },
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("AUTH_REQUIRED");
  });

  it("returns 404 when DEV_BOOTSTRAP_TOKEN is unset at request time", async () => {
    // The mount is unconditional (so it wins prefix precedence over the
    // /api/v1 catch-alls) but the handler's env-gate middleware 404s before
    // zValidator runs, making the route appear not to exist in staging/prod
    // where the env var is never set.
    delete process.env.DEV_BOOTSTRAP_TOKEN;
    const res = await post(
      {
        email: "a@b.com",
        username: "alice",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer anything" },
    );
    expect(res.status).toBe(404);
  });

  it("creates a user on 201 with valid bearer and valid body", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    mockSelectReturns([]);
    (
      db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue(null);
    const createdAt = new Date("2026-01-02T00:00:00Z");
    userInsertReturning.mockResolvedValue([
      {
        id: "usr_route",
        username: "alice",
        displayName: "Alice",
        createdAt,
      },
    ]);

    const res = await post(
      {
        email: "alice@example.com",
        username: "Alice",
        password: VALID_PASSWORD_HASH,
        displayName: "Alice R.",
      },
      { Authorization: "Bearer test-dev-token" },
    );

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      user: { id: string; username: string };
    };
    expect(body.user).toMatchObject({
      id: "usr_route",
      username: "alice",
    });
    // And the credentials row was inserted with emailVerified: true.
    expect(credentialInsertCalls[0]).toMatchObject({
      emailVerified: true,
      verificationToken: null,
    });
  });

  it("returns 409 with existing user on email conflict", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    mockSelectReturns([{ actorId: "usr_existing", email: "bob@example.com" }]);
    const existingCreatedAt = new Date("2025-12-01T00:00:00Z");
    (
      db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue({
      id: "usr_existing",
      username: "bob",
      displayName: "Bob",
      createdAt: existingCreatedAt,
    });

    const res = await post(
      {
        email: "bob@example.com",
        username: "bob",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer test-dev-token" },
    );

    expect(res.status).toBe(409);
    const body = (await res.json()) as {
      code: string;
      existing: { id: string; email: string };
    };
    expect(body.code).toBe("EMAIL_EXISTS");
    expect(body.existing).toMatchObject({
      id: "usr_existing",
      email: "bob@example.com",
    });
  });

  it("returns 400 when email is missing", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    const res = await post(
      {
        username: "alice",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer test-dev-token" },
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when email format is invalid", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    const res = await post(
      {
        email: "not-an-email",
        username: "alice",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer test-dev-token" },
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when username is too short", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    const res = await post(
      {
        email: "a@b.com",
        username: "ab",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer test-dev-token" },
    );
    expect(res.status).toBe(400);
  });

  it("returns 400 when username contains invalid characters", async () => {
    process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
    const res = await post(
      {
        email: "a@b.com",
        username: "al ice!",
        password: VALID_PASSWORD_HASH,
      },
      { Authorization: "Bearer test-dev-token" },
    );
    expect(res.status).toBe(400);
  });

  // ---------------------------------------------------------------------------
  // createApiToken path (bootstrap workflow — find-or-create user + mint token)
  // ---------------------------------------------------------------------------

  describe("with createApiToken", () => {
    beforeEach(() => {
      mockGenerateApiToken.mockReset();
      mockListApiTokens.mockReset();
      mockListApiTokens.mockResolvedValue({ ok: true, value: [] });
      mockRevokeApiToken.mockReset();
      mockRevokeApiToken.mockResolvedValue({
        ok: true,
        value: { ok: true },
      });
    });

    it("returns 201 with both user and apiToken on fresh create", async () => {
      process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
      mockSelectReturns([]);
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);
      const createdAt = new Date("2026-01-03T00:00:00Z");
      userInsertReturning.mockResolvedValue([
        {
          id: "usr_atomic",
          username: "atomic",
          displayName: "Atomic",
          createdAt,
        },
      ]);
      mockGenerateApiToken.mockResolvedValue({
        ok: true,
        value: {
          id: "tok_abc",
          token: "cmc_raw_token_value",
          name: "bootstrap",
          prefix: "cmc_raw_",
          scopes: ["messages:send", "server:manage"],
          createdAt: createdAt.toISOString(),
          expiresAt: null,
        },
      });

      const res = await post(
        {
          email: "atomic@example.com",
          username: "atomic",
          password: VALID_PASSWORD_HASH,
          createApiToken: {
            name: "bootstrap",
            scopes: ["messages:send", "server:manage"],
          },
        },
        { Authorization: "Bearer test-dev-token" },
      );

      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        user: { id: string };
        created: boolean;
        apiToken: { id: string; token: string; name: string; scopes: string[] };
      };
      expect(body.created).toBe(true);
      expect(body.user.id).toBe("usr_atomic");
      expect(body.apiToken).toEqual({
        id: "tok_abc",
        token: "cmc_raw_token_value",
        name: "bootstrap",
        scopes: ["messages:send", "server:manage"],
      });
      expect(mockGenerateApiToken).toHaveBeenCalledWith(
        "usr_atomic",
        "bootstrap",
        ["messages:send", "server:manage"],
        undefined,
      );
    });

    it("returns 200 on EMAIL_EXISTS — find-or-create mints a fresh token for the existing user", async () => {
      process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
      mockSelectReturns([
        { actorId: "usr_existing", email: "dup@example.com" },
      ]);
      const existingCreatedAt = new Date("2025-12-01T00:00:00Z");
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "usr_existing",
        username: "dup",
        displayName: "Dup",
        createdAt: existingCreatedAt,
      });
      mockGenerateApiToken.mockResolvedValue({
        ok: true,
        value: {
          id: "tok_fresh",
          token: "cmc_fresh_token",
          name: "bootstrap",
          prefix: "cmc_fres",
          scopes: ["messages:send"],
          createdAt: new Date().toISOString(),
          expiresAt: null,
        },
      });

      const res = await post(
        {
          email: "dup@example.com",
          username: "dup",
          password: VALID_PASSWORD_HASH,
          createApiToken: {
            name: "bootstrap",
            scopes: ["messages:send"],
          },
        },
        { Authorization: "Bearer test-dev-token" },
      );

      // 200 NOT 409 — this is the idempotent path the CLI bootstrap relies on.
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        user: { id: string };
        created: boolean;
        apiToken: { id: string; token: string };
      };
      expect(body.created).toBe(false);
      expect(body.user.id).toBe("usr_existing");
      expect(body.apiToken.id).toBe("tok_fresh");
      expect(body.apiToken.token).toBe("cmc_fresh_token");
      expect(mockGenerateApiToken).toHaveBeenCalledWith(
        "usr_existing",
        "bootstrap",
        ["messages:send"],
        undefined,
      );
      // No new user was inserted.
      expect(userInsertCalls).toHaveLength(0);
    });

    it("propagates INVALID_SCOPE from generateToken as 400", async () => {
      process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
      mockSelectReturns([]);
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue(null);
      userInsertReturning.mockResolvedValue([
        {
          id: "usr_bad",
          username: "badscope",
          displayName: "Badscope",
          createdAt: new Date(),
        },
      ]);
      mockGenerateApiToken.mockResolvedValue({
        ok: false,
        error: { code: "INVALID_SCOPE", message: "Invalid scope: foo:bar" },
      });

      const res = await post(
        {
          email: "bad@example.com",
          username: "badscope",
          password: VALID_PASSWORD_HASH,
          createApiToken: { name: "x", scopes: ["foo:bar"] },
        },
        { Authorization: "Bearer test-dev-token" },
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { code: string };
      expect(body.code).toBe("INVALID_SCOPE");
    });

    it("revokes existing tokens with the same name before minting on idempotent re-run", async () => {
      process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
      // Simulate existing-user path.
      mockSelectReturns([
        { actorId: "usr_repeat", email: "repeat@example.com" },
      ]);
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "usr_repeat",
        username: "repeat",
        displayName: "Repeat",
        createdAt: new Date("2025-11-01T00:00:00Z"),
      });
      // Two stale tokens already exist for the same name.
      mockListApiTokens.mockResolvedValue({
        ok: true,
        value: [
          { id: "tok_old1", name: "bootstrap" },
          { id: "tok_old2", name: "bootstrap" },
          { id: "tok_keep", name: "some-other-token" },
        ],
      });
      mockGenerateApiToken.mockResolvedValue({
        ok: true,
        value: {
          id: "tok_new",
          token: "cmc_new_token",
          name: "bootstrap",
          prefix: "cmc_new_",
          scopes: ["messages:send"],
          createdAt: new Date().toISOString(),
          expiresAt: null,
        },
      });

      const res = await post(
        {
          email: "repeat@example.com",
          username: "repeat",
          password: VALID_PASSWORD_HASH,
          createApiToken: { name: "bootstrap", scopes: ["messages:send"] },
        },
        { Authorization: "Bearer test-dev-token" },
      );

      expect(res.status).toBe(200);
      // Only the two stale same-named tokens were revoked. `tok_keep` survives.
      expect(mockRevokeApiToken).toHaveBeenCalledTimes(2);
      expect(mockRevokeApiToken).toHaveBeenCalledWith("tok_old1", "usr_repeat");
      expect(mockRevokeApiToken).toHaveBeenCalledWith("tok_old2", "usr_repeat");
      // And a fresh token was minted.
      expect(mockGenerateApiToken).toHaveBeenCalledTimes(1);
      const body = (await res.json()) as { apiToken: { id: string } };
      expect(body.apiToken.id).toBe("tok_new");
    });

    it("returns 409 on USERNAME_EXISTS even with createApiToken set", async () => {
      process.env.DEV_BOOTSTRAP_TOKEN = "test-dev-token";
      mockSelectReturns([]);
      (
        db.query.users.findFirst as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValue({
        id: "usr_other",
        username: "taken",
        displayName: "Taken",
        createdAt: new Date(),
      });

      const res = await post(
        {
          email: "new@example.com",
          username: "taken",
          password: VALID_PASSWORD_HASH,
          createApiToken: { name: "x", scopes: ["messages:send"] },
        },
        { Authorization: "Bearer test-dev-token" },
      );

      // Username collision on a different email stays as a hard 409 — the
      // find-or-create fallback only applies to email matches.
      expect(res.status).toBe(409);
      expect(mockGenerateApiToken).not.toHaveBeenCalled();
    });
  });
});
