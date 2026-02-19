# Concept: Result Types

## Overview

A discriminated union pattern for representing operations that can fail, using `{ ok: true; value: T } | { ok: false; error: E }` structure. This provides type-safe error handling without exceptions.

## When to Use

- Service layer functions that can fail (auth, database operations, validation)
- API handlers that need to return different HTTP status codes based on error type
- Any function where you want to force callers to handle the error case

## How It Works

### Core Type Definition

```typescript
// packages/db/src/client.ts
export type Result<T, E = Error> =
  | { ok: true; value: T }
  | { ok: false; error: E };

// Helper to create success result
export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

// Helper to create error result
export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
```

### Domain-Specific Error Types

Each service defines its own error type with error codes:

```typescript
// apps/gateway/src/services/auth-service.ts
type AuthErrorCode =
  | "EMAIL_EXISTS"
  | "USERNAME_EXISTS"
  | "INVALID_CREDENTIALS"
  | "EMAIL_NOT_VERIFIED"
  | "INVALID_TOKEN";

type AuthError = { code: AuthErrorCode; message: string };
type AuthResult<T> = Result<T, AuthError>;
```

### Using in Service Functions

```typescript
async function loginUser(
  email: string,
  password: string,
): Promise<AuthResult<LoginResponse>> {
  const user = await db.query.users.findFirst({
    where: eq(users.email, email),
  });

  if (!user) {
    return err({
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password",
    });
  }

  if (!user.emailVerified) {
    return err({
      code: "EMAIL_NOT_VERIFIED",
      message: "Please verify your email",
    });
  }

  const valid = await argon2.verify(user.passwordHash, password);
  if (!valid) {
    return err({
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password",
    });
  }

  return ok({
    user: userToPublic(user),
    tokens: await generateTokenPair(user.id),
  });
}
```

### Handling in Route Handlers

```typescript
// apps/gateway/src/routes/auth-routes.ts
authRoutes.post("/login", async (c) => {
  const result = await loginUser(email, password);

  if (!result.ok) {
    const { code, message } = result.error;
    if (code === "INVALID_CREDENTIALS") {
      return c.json({ code, message }, 401);
    }
    if (code === "EMAIL_NOT_VERIFIED") {
      return c.json({ code, message }, 403);
    }
    return c.json({ code, message }, 400);
  }

  return c.json(result.value);
});
```

## Example Usage

See these files for real implementations:

- `packages/db/src/client.ts` - Core Result type and helpers
- `apps/gateway/src/services/auth-service.ts` - AuthResult with auth error codes
- `apps/gateway/src/services/server-service.ts` - ServerResult with server error codes
- `apps/gateway/src/lib/jwt.ts` - TokenResult for JWT operations

## Related

- [Service Layer Pattern](service-layer.md) - Uses Result types for all operations
- [ADR-001: Monorepo Structure](../adr/001-monorepo-structure.md) - Shared types in packages
