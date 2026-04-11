# Test Scaffold Protocol

Tests are the first implementation artifact — written after the plan is approved, before any feature code. They define the contract that implementation must satisfy.

## When to Generate

- **S-size features**: Lightweight scaffold — integration test file only (API contract from the outside)
- **M/L-size features**: Full scaffold — integration tests + store tests + security boundary tests

## Test Categories

Every feature's test scaffold draws from four categories. Not every feature needs all four — use judgment based on the spec.

| Category        | What It Covers                            | When to Include                                            |
| --------------- | ----------------------------------------- | ---------------------------------------------------------- |
| **Functional**  | Happy path, edge cases, error conditions  | Always                                                     |
| **Integration** | Cross-service, DB round-trips, WS events  | Always for M/L; S-size if DB or cross-service              |
| **Security**    | Auth, authz, input validation, CSRF       | Any feature with new endpoints or permission logic         |
| **Performance** | Query efficiency, caching, no N+1 queries | Features with list endpoints, batch operations, or caching |

## File Locations

Follow existing project conventions:

| Test Type              | Location                                          | Framework/Pattern                           |
| ---------------------- | ------------------------------------------------- | ------------------------------------------- |
| Integration (API)      | `apps/gateway/src/__integration__/fXXX-*.test.ts` | Live gateway + `TestAuthClient` + factories |
| Store (frontend state) | `apps/web/src/stores/{feature}.test.ts`           | Vitest + RPC mock                           |
| Unit (service logic)   | Colocated `*.test.ts` next to source              | Vitest + mocks                              |

## What to Write

### Integration Tests (always)

These test the API contract from the outside — the most valuable TDD tests.

```typescript
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  truncateAllTables,
} from "@commune/test-utils";

const SERVER_URL = "http://localhost:3333";

describe("FXXX: Feature Name", () => {
  let client: ReturnType<typeof createTestAuthClient>;
  let user: Awaited<ReturnType<typeof createTestUser>>;
  let server: Awaited<ReturnType<typeof createTestServer>>;

  beforeAll(() => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();
    // Create baseline test data
    user = await createTestUser("test@test.com", "testuser");
    await client.login("test@test.com", user.password);
    server = await createTestServer(/* ... */);
  });

  // --- Functional ---
  describe("happy path", () => {
    it("should [acceptance criterion 1]", async () => {
      // Arrange — setup from beforeEach is usually sufficient
      // Act — call the endpoint
      // Assert — check response shape, status, side effects
    });
  });

  describe("error conditions", () => {
    it("should return 404 for non-existent resource", async () => {
      // ...
    });

    it("should return 400 for invalid input", async () => {
      // ...
    });
  });

  // --- Security ---
  describe("authorization", () => {
    it("should reject unauthenticated requests", async () => {
      client.clearAllCookies();
      const res = await client.get("/api/v1/...");
      expect(res.status).toBe(401);
    });

    it("should reject non-member access", async () => {
      const outsider = await createTestUser("outsider@test.com", "outsider");
      const outsiderClient = createTestAuthClient(SERVER_URL);
      await outsiderClient.login("outsider@test.com", outsider.password);
      const res = await outsiderClient.get("/api/v1/servers/{serverId}/...");
      expect(res.status).toBe(403);
    });
  });

  // --- Performance (when applicable) ---
  describe("query efficiency", () => {
    it("should list resources in a single DB round-trip", async () => {
      // Create N resources, verify response includes all N
      // (structural assertion — not wall-clock timing)
    });
  });
});
```

### Store Tests (M/L with frontend)

```typescript
import { describe, it, expect, beforeEach, vi } from "vitest";
import { useFeatureStore } from "./{feature}";

// Define mock shape BEFORE vi.mock — this IS the API contract
const mockCreate = vi.fn();
const mockList = vi.fn();
const mockDelete = vi.fn();

vi.mock("../lib/rpc", () => ({
  api: {
    api: {
      v1: {
        servers: {
          ":serverId": {
            feature: {
              $get: () => mockList(),
              $post: (args: unknown) => mockCreate(args),
              ":featureId": {
                $delete: (args: unknown) => mockDelete(args),
              },
            },
          },
        },
      },
    },
  },
}));

describe("{feature} store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useFeatureStore.setState(useFeatureStore.getInitialState());
  });

  it("should fetch and store resources", async () => {
    mockList.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve([{ id: "1", name: "test" }]),
    });

    await useFeatureStore.getState().fetchAll("server-1");
    expect(useFeatureStore.getState().items).toHaveLength(1);
  });

  // ... more tests derived from spec
});
```

### Security Tests — Patterns to Cover

For any feature with new endpoints, include these security patterns:

1. **Authentication**: Unauthenticated requests return 401
2. **Authorization**: Non-member / wrong-role requests return 403
3. **Input validation**: Malformed payloads return 400 with clear error codes
4. **CSRF**: State-changing requests without CSRF token are rejected
5. **Resource boundaries**: User A cannot access User B's private resources

### Performance Contract Tests — Patterns to Cover

Use structural assertions, not wall-clock timing:

1. **No N+1 queries**: For list endpoints, verify the response includes N items after creating N items (implies batch query)
2. **Cache hits**: For cached operations, spy on the underlying call and assert it's called once for repeated access (like existing `permissions-caching.test.ts`)
3. **Response shape**: Large list responses include only necessary fields (no over-fetching)

## What NOT to Write

- Tests for internal implementation details (private helpers, internal state)
- Tests that assert specific SQL queries or ORM calls (brittle)
- Wall-clock performance benchmarks (`expect(duration).toBeLessThan(100ms)`)
- Tests for framework behavior (Hono routing, Zustand subscriptions)
- Excessive mocking that mirrors implementation rather than testing behavior

## Tests Must Fail Initially

After generating the scaffold, run `pnpm test` to confirm:

- Tests that reference not-yet-created modules should fail with import errors or 404s
- This is expected and correct — it proves the tests are real, not tautological

Do NOT stub out implementation to make tests pass. The point is red → green via real implementation.

## Rules for Agents

Include these rules in every agent spawn prompt:

1. **Run your test file frequently**: `pnpm test [your-test-file]` after each meaningful change
2. **Make the pre-written tests pass**: They define the acceptance criteria — your implementation is done when they're green
3. **You may ADD tests**: If you discover edge cases, race conditions, or regressions during implementation, add test cases
4. **You must NOT DELETE or SKIP tests**: Never remove, comment out, or `.skip` any pre-written test. If a test seems wrong, flag it in your output — only Lead can modify the test scaffold
5. **Keep tests isolated**: Each test should set up its own state and not depend on other tests' side effects
