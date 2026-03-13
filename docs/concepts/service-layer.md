# Concept: Service Layer Pattern

## Overview

Business logic services that wrap database operations with transactions, permission checks, and structured error codes. Services sit between route handlers and the database, providing a clean separation of concerns.

## When to Use

- Any operation that involves multiple database writes (use transactions)
- Operations that require permission validation
- Business logic that should be reusable across different entry points (REST, WebSocket, etc.)

## How It Works

### Service Structure

Each service imports the shared `Result` type and constructors from the platform layer, then defines a module-specific error code union:

```typescript
// 1. Import shared Result type and constructors
import { type Result, ok, err } from "../platform/result";

// 2. Define domain-specific error codes
type ServerErrorCode =
  | "SERVER_NOT_FOUND"
  | "NOT_MEMBER"
  | "NOT_OWNER"
  | "PERMISSION_DENIED";

// 3. Create module-specific Result alias
type ServerResult<T> = Result<T, ServerErrorCode>;

// 4. Define transform functions (DB record → public type)
function serverToPublic(record: ServerRecord): Server {
  return {
    id: record.id,
    name: record.name,
    // ... only expose safe fields
  };
}

// 5. Implement service functions using ok()/err()
export async function createServer(
  userId: string,
  name: string,
): Promise<ServerResult<Server>> {
  // Business logic here
}
```

### Multi-Step Transactions

For operations that need atomicity, use Drizzle transactions:

```typescript
// apps/gateway/src/services/server-service.ts
export async function createServer(
  userId: string,
  name: string,
  description: string | null,
  iconUrl: string | null,
): Promise<
  ServerResult<{ server: Server; defaultChannel: Channel; defaultRole: Role }>
> {
  return await db.transaction(async (tx) => {
    // Step 1: Create server
    const [serverRecord] = await tx
      .insert(servers)
      .values({
        name,
        description,
        iconUrl,
        ownerId: userId,
      })
      .returning();

    // Step 2: Add creator as member
    await tx.insert(members).values({
      userId,
      serverId: serverRecord.id,
    });

    // Step 3: Create @everyone role
    const [roleRecord] = await tx
      .insert(roles)
      .values({
        serverId: serverRecord.id,
        name: "@everyone",
        permissions: DEFAULT_PERMISSIONS,
        isDefault: true,
      })
      .returning();

    // Step 4: Assign role to creator
    await tx.insert(memberRoles).values({
      userId,
      serverId: serverRecord.id,
      roleId: roleRecord.id,
    });

    // Step 5: Create default category
    const [categoryRecord] = await tx
      .insert(categories)
      .values({
        serverId: serverRecord.id,
        name: "General",
        position: 0,
      })
      .returning();

    // Step 6: Create default channel
    const [channelRecord] = await tx
      .insert(channels)
      .values({
        serverId: serverRecord.id,
        categoryId: categoryRecord.id,
        name: "general",
        type: "text",
        position: 0,
      })
      .returning();

    return {
      ok: true,
      value: {
        server: serverToPublic(serverRecord),
        defaultChannel: channelToPublic(channelRecord),
        defaultRole: roleToPublic(roleRecord),
      },
    };
  });
}
```

### Permission Checking Pattern

Services validate permissions before performing operations:

```typescript
export async function updateServer(
  userId: string,
  serverId: string,
  updates: { name?: string; description?: string },
): Promise<ServerResult<Server>> {
  // Fetch server with ownership check
  const server = await db.query.servers.findFirst({
    where: and(eq(servers.id, serverId), isNull(servers.deletedAt)),
  });

  if (!server) {
    return {
      ok: false,
      error: { code: "SERVER_NOT_FOUND", message: "Server not found" },
    };
  }

  // Check ownership
  if (server.ownerId !== userId) {
    return {
      ok: false,
      error: {
        code: "NOT_OWNER",
        message: "Only the owner can update the server",
      },
    };
  }

  // Perform update
  const [updated] = await db
    .update(servers)
    .set({ ...updates, updatedAt: new Date() })
    .where(eq(servers.id, serverId))
    .returning();

  return { ok: true, value: serverToPublic(updated) };
}
```

### Transform Functions

Never return raw database records. Use transform functions to:

- Control what fields are exposed
- Convert types (e.g., bigint → number)
- Rename fields if needed

```typescript
function userToPublic(record: UserRecord): PublicUser {
  return {
    id: record.id,
    username: record.username,
    displayName: record.displayName,
    avatarUrl: record.avatarUrl,
    // Note: passwordHash, email, verificationToken are NOT included
  };
}
```

### Route Error Handling

Routes use `serviceError()` from the platform layer instead of inline status mapping:

```typescript
import { serviceError } from "../platform/route-helpers";

routes.put("/:serverId", async (c) => {
  const result = await updateServer(userId, serverId, updates);
  if (!result.ok) return serviceError(c, result.error);
  return c.json(result.value);
});
```

`serviceError()` maps error codes to HTTP status codes via a centralized `ERROR_STATUS_MAP` in `apps/gateway/src/platform/route-helpers.ts`.

## Example Usage

See these files for real implementations:

- `apps/gateway/src/platform/result.ts` - Shared Result type, `ok()`, `err()` constructors
- `apps/gateway/src/platform/route-helpers.ts` - `serviceError()`, `ERROR_STATUS_MAP`
- `apps/gateway/src/platform/data-helpers.ts` - Shared lookups (`getMessageWithChannel`, `checkChannelPerm`)
- `apps/gateway/src/services/auth-service.ts` - AuthResult with auth error codes
- `apps/gateway/src/services/server-service.ts` - ServerResult with server error codes

## Related

- [Result Types](result-types.md) - Error handling pattern used by services
- [Core Data Model](../architecture/data-model/core.md) - Database schema
