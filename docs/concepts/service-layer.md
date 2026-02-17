# Concept: Service Layer Pattern

## Overview

Business logic services that wrap database operations with transactions, permission checks, and structured error codes. Services sit between route handlers and the database, providing a clean separation of concerns.

## When to Use

- Any operation that involves multiple database writes (use transactions)
- Operations that require permission validation
- Business logic that should be reusable across different entry points (REST, WebSocket, etc.)

## How It Works

### Service Structure

Each service follows this pattern:

```typescript
// 1. Define domain-specific error codes
export type ServerErrorCode =
  | "SERVER_NOT_FOUND"
  | "NOT_MEMBER"
  | "NOT_OWNER"
  | "PERMISSION_DENIED";

// 2. Define error type with code + message
export interface ServerError {
  code: ServerErrorCode;
  message: string;
}

// 3. Create Result type alias
export type ServerResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ServerError };

// 4. Define transform functions (DB record → public type)
function serverToPublic(record: ServerRecord): Server {
  return {
    id: record.id,
    name: record.name,
    // ... only expose safe fields
  };
}

// 5. Implement service functions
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

## Example Usage

See these files for real implementations:

- `apps/gateway/src/services/auth-service.ts` - User registration, login, token refresh
- `apps/gateway/src/services/server-service.ts` - Server CRUD, invites, membership

## Related

- [Result Types](result-types.md) - Error handling pattern used by services
- [Core Data Model](../architecture/data-model/core.md) - Database schema
