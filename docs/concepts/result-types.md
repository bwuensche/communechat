# Concept: Result Types

## Overview

A discriminated union pattern for representing operations that can fail, using `{ ok: true; value: T } | { ok: false; error: E }` structure. This provides type-safe error handling without exceptions.

## When to Use

- Service layer functions that can fail (auth, database operations, validation)
- API handlers that need to return different HTTP status codes based on error type
- Any function where you want to force callers to handle the error case

## How It Works

### Core Type Definition

The shared Result type and constructors live in `apps/gateway/src/platform/result.ts`:

```typescript
// apps/gateway/src/platform/result.ts

export interface ServiceError<TCode extends string = string> {
  code: TCode;
  message: string;
}

export type Result<T, TCode extends string = string> =
  | { ok: true; value: T }
  | { ok: false; error: ServiceError<TCode> };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<TCode extends string>(
  code: TCode,
  message: string,
): Result<never, TCode> {
  return { ok: false, error: { code, message } };
}
```

### Per-Module Error Code Pattern

Each module defines its own error code union type and a Result alias:

```typescript
// apps/gateway/src/services/pin-service.ts
import { type Result, ok, err } from "../platform/result";

type PinErrorCode =
  | "CHANNEL_NOT_FOUND"
  | "MESSAGE_NOT_FOUND"
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "ALREADY_PINNED";

type PinResult<T> = Result<T, PinErrorCode>;
```

This gives you module-specific type narrowing on error codes while sharing the `Result` structure and `ok`/`err` constructors.

### Using in Service Functions

```typescript
async function pinMessage(
  channelId: string,
  messageId: string,
  userId: string,
): Promise<PinResult<PinnedMessage>> {
  const channel = await getChannelWithServer(channelId);
  if (!channel.ok) return channel;

  const permCheck = await checkChannelPerm(
    userId,
    channelId,
    MANAGE_MESSAGES,
    "Cannot pin",
  );
  if (!permCheck.ok) return permCheck;

  const [record] = await db
    .insert(pins)
    .values({ channelId, messageId })
    .returning();
  if (!record) {
    return err("MESSAGE_NOT_FOUND", "Failed to pin message");
  }

  return ok(pinToPublic(record));
}
```

### Handling in Route Handlers

Use `serviceError()` from `apps/gateway/src/platform/route-helpers.ts` instead of inline status mapping:

```typescript
import { serviceError } from "../platform/route-helpers";

routes.post("/pins", async (c) => {
  const result = await pinMessage(channelId, messageId, userId);
  if (!result.ok) return serviceError(c, result.error);
  return c.json(result.value, 201);
});
```

`serviceError()` looks up the error code in a centralized `ERROR_STATUS_MAP` and returns the correct HTTP status (404 for `*_NOT_FOUND`, 403 for `PERMISSION_DENIED`, etc.).

## Source of Truth

- **Result type + constructors**: `apps/gateway/src/platform/result.ts`
- **Error-to-HTTP mapping**: `apps/gateway/src/platform/route-helpers.ts`
- **Shared data helpers**: `apps/gateway/src/platform/data-helpers.ts` (common lookups like `getMessageWithChannel`, `getChannelWithServer`, `checkChannelPerm`)

## Related

- [Service Layer Pattern](service-layer.md) - Uses Result types for all operations
- [ADR-001: Monorepo Structure](../adr/001-monorepo-structure.md) - Shared types in packages
