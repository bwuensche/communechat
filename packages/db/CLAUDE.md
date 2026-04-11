# Database (packages/db)

Drizzle ORM with PostgreSQL. Schema + migrations.

## Migration System

- SQL files: `migrations/NNNN_name.sql` (e.g., `0040_foo.sql`)
- Journal: `migrations/meta/_journal.json` (must update both file + journal)
- Validate: `pnpm run validate-migrations`
- **Next migration number**: check journal for latest, increment by 1

A PostToolUse hook auto-validates when migration SQL files are written.

## Schema Conventions

All tables in `src/schema.ts` follow these patterns:

| Convention      | Implementation                                                 |
| --------------- | -------------------------------------------------------------- |
| Primary keys    | UUID (`uuid().primaryKey().defaultRandom()`)                   |
| Timestamps      | `createdAt` + `updatedAt` (with `$onUpdate`)                   |
| Soft delete     | `deletedAt` column (nullable timestamp)                        |
| Flexible data   | JSONB columns for extensible fields                            |
| Permissions     | BigInt flags (bitwise operations)                              |
| Actor reference | FK to `actors` table (not `users` — renamed in migration 0035) |

## Query Patterns

```typescript
import { db } from "@commune/db";
import { eq, inArray } from "drizzle-orm";

// DO: Batch queries with inArray (avoid N+1 — LEARNINGS L006)
const items = await db.select().from(table).where(inArray(table.id, ids));

// DO: Use Drizzle query builder (no raw SQL unless necessary)
const result = await db.query.servers.findFirst({
  where: eq(servers.id, serverId),
});

// CAUTION: JS Date loses microsecond precision on round-trip (LEARNINGS L025)
// Use INSERT...SELECT to keep timestamps in DB when precision matters
```

## Key Gotchas

- `actors` table (not `users`) — a backward-compat `users` view exists but raw SQL should use `actors`
- Always run `pnpm run validate-migrations` after creating/editing migrations
- Schema in `src/schema.ts` must match the migration SQL exactly
