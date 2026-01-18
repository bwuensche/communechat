# Integration Testing Guide

This guide explains how to write and run integration tests in Commune.

## Overview

Integration tests verify end-to-end workflows that span multiple services. Unlike unit tests, they:

- Use a real test database (`commune_test`)
- Test actual HTTP endpoints
- Verify authentication flows (login, logout, CSRF protection)
- Test cross-service communication (Gateway <-> Chat Service)

## When to Write Integration Tests

Write integration tests when you need to verify:

1. **Authentication flows** - Login, logout, session handling, CSRF protection
2. **Cross-service communication** - Gateway routing to Chat service
3. **Database state across requests** - Data created in one request is available in another
4. **Cookie/header handling** - Browser-like behavior with persistent cookies
5. **Error handling across boundaries** - API error responses, validation

**Don't use integration tests for:**

- Pure business logic (use unit tests)
- Database schema validation (use migration tests)
- Single-service functionality (use service unit tests)

## Setup

### 1. Create the Test Database

```bash
# First time setup - creates commune_test and syncs schema
pnpm db:test:setup
```

### 2. Start Services for Testing

Integration tests require the chat service and gateway to be running with the test database:

```bash
# Terminal 1: Start chat service
DATABASE_URL="postgresql://commune:commune@127.0.0.1:5433/commune_test" \
JWT_SECRET="test-jwt-secret" \
PORT=3334 \
pnpm --filter @commune/chat start

# Terminal 2: Start gateway
DATABASE_URL="postgresql://commune:commune@127.0.0.1:5433/commune_test" \
JWT_SECRET="test-jwt-secret" \
PORT=3333 \
CHAT_SERVICE_URL="http://localhost:3334" \
pnpm --filter @commune/gateway start
```

Or use the helper script:

```bash
./scripts/start-integration-services.sh
```

### 3. Run Tests

```bash
# Run integration tests
pnpm test:integration

# Run with watch mode
pnpm --filter @commune/gateway test:integration:watch
```

## Test Structure

Integration tests live in `__integration__` directories:

```
apps/gateway/
├── src/
│   ├── __integration__/
│   │   ├── global-setup.ts      # Database setup, service checks
│   │   └── thread-summaries.test.ts
│   └── ...
└── vitest.integration.config.ts
```

## Writing Integration Tests

### Using TestAuthClient

The `TestAuthClient` simulates browser authentication with cookie persistence:

```typescript
import { createTestAuthClient } from "@commune/test-utils";

const client = createTestAuthClient("http://localhost:3333");

// Login - automatically handles password hashing and cookie storage
await client.login("user@example.com", "password");

// Make authenticated requests - cookies and CSRF token included automatically
const response = await client.post("/api/v1/endpoint", { data: "value" });

// Logout - clears cookies
await client.logout();

// Check auth state
client.isLoggedIn(); // false
client.getCsrfToken(); // null
```

### Creating Test Data

Use factories to create test data in the test database:

```typescript
import {
  createTestUser,
  createTestServer,
  createTestMessage,
  createTestThread,
  truncateAllTables,
} from "@commune/test-utils";

beforeEach(async () => {
  // Clean slate for each test
  await truncateAllTables();

  // Create test data
  const { user, password } = await createTestUser({
    email: "test@example.com",
    emailVerified: true,
  });

  const { server, defaultChannel } = await createTestServer({
    ownerId: user.id,
  });

  const message = await createTestMessage({
    channelId: defaultChannel.id,
    authorId: user.id,
  });
});
```

### Test Example

```typescript
import { describe, it, expect, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  truncateAllTables,
} from "@commune/test-utils";

describe("Auth Flow", () => {
  let client: TestAuthClient;
  let testUser: { user: UserRecord; password: string };

  beforeEach(async () => {
    await truncateAllTables();
    client = createTestAuthClient("http://localhost:3333");
    testUser = await createTestUser({ emailVerified: true });
  });

  it("should handle login/logout/relogin", async () => {
    // Login
    const loginRes = await client.login(testUser.user.email, testUser.password);
    expect(loginRes.status).toBe(200);
    expect(client.isLoggedIn()).toBe(true);

    // Make authenticated request
    const protectedRes = await client.get("/api/v1/me");
    expect(protectedRes.status).toBe(200);

    // Logout
    await client.logout();
    expect(client.isLoggedIn()).toBe(false);

    // Relogin should work
    const reloginRes = await client.login(
      testUser.user.email,
      testUser.password,
    );
    expect(reloginRes.status).toBe(200);
  });

  it("should require CSRF for POST requests", async () => {
    await client.login(testUser.user.email, testUser.password);

    // Clear CSRF token
    client.clearCsrfToken();

    // POST should fail without CSRF
    const response = await client.post("/api/v1/endpoint", {});
    expect(response.status).toBe(403);
  });
});
```

## Best Practices

1. **Clean database before each test** - Use `truncateAllTables()` in `beforeEach`
2. **Create minimal test data** - Only create what's needed for the specific test
3. **Test auth boundaries** - Verify requests work with auth and fail without
4. **Check CSRF protection** - Ensure POST/PUT/DELETE require CSRF tokens
5. **Verify error responses** - Test that errors return proper codes and messages

## Configuration

### vitest.integration.config.ts

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/__integration__/**/*.test.ts"],
    globalSetup: ["./src/__integration__/global-setup.ts"],
    testTimeout: 30000,
    env: {
      DATABASE_TEST_URL: "postgresql://...",
      JWT_SECRET: "test-secret",
    },
  },
});
```

## Troubleshooting

### Services not running

```
Error: Chat service not running on port 3334
```

Start the services as described in the Setup section.

### Database not found

```
Error: database "commune_test" does not exist
```

Run `pnpm db:test:setup` to create the test database.

### CSRF errors in tests

If tests fail with CSRF errors after logout:

- CSRF middleware runs before auth middleware
- After logout, CSRF cookie is cleared
- Subsequent requests get `CSRF_COOKIE_MISSING` (403), not `UNAUTHORIZED` (401)

This is expected behavior.
