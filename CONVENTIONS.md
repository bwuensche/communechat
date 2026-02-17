# Code Conventions

Standards for consistent, maintainable code across the Commune codebase.

## Language Standards

### TypeScript

- **Target**: ES2022, Node 20+
- **Strict mode**: Always enabled
- **Linter**: ESLint with `@typescript-eslint`
- **Formatter**: Prettier (configured in `.prettierrc`)

```typescript
// DO: Use explicit types for function parameters and returns
function createServer(name: string, ownerId: string): Promise<Server> {}

// DON'T: Use `any` - use `unknown` and narrow
function handleEvent(data: unknown): void {
  if (isMessageEvent(data)) {
    /* ... */
  }
}

// DO: Prefer interfaces for objects, types for unions
interface User {
  id: string;
  username: string;
}
type ChannelType = "text" | "voice";

// DO: Use Result types for operations that can fail
type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };
```

### Rust (services/media)

- **Edition**: 2021
- **Linter**: Clippy with pedantic warnings
- **Formatter**: rustfmt

```rust
// DO: Use Result for fallible operations
pub async fn join_voice_room(room_id: &str, user_id: &str) -> Result<RoomToken, JoinError>

// DO: Prefer owned types in async boundaries
async fn process(data: String) -> Result<(), Error>  // Not &str

// DON'T: Unwrap in library code - propagate errors
```

## Project Structure

### Naming Conventions

| Type             | Convention      | Example              |
| ---------------- | --------------- | -------------------- |
| Files            | kebab-case      | `user-service.ts`    |
| Directories      | kebab-case      | `src/routes/`        |
| Components       | PascalCase      | `ChannelList.tsx`    |
| Functions        | camelCase       | `createChannel()`    |
| Constants        | SCREAMING_SNAKE | `MAX_MESSAGE_LENGTH` |
| Types/Interfaces | PascalCase      | `interface Server`   |
| Database tables  | snake_case      | `voice_states`       |

### Import Order

```typescript
// 1. Node built-ins
import { createServer } from "node:http";

// 2. External packages
import { Hono } from "hono";
import { z } from "zod";

// 3. Internal packages (@commune/*)
import { User, Server } from "@commune/types";
import { db } from "@commune/db";

// 4. Relative imports
import { createHandler } from "./handlers";
import type { RouteConfig } from "./types";
```

## Testing Strategy

### Unit Tests

- Co-located with source: `src/foo.ts` → `src/foo.test.ts`
- Use Vitest for TypeScript
- Test pure functions and isolated logic

### Integration Tests

- Located in `tests/integration/`
- Test API endpoints and service interactions
- Use test database (via Docker)

### Test Naming

```typescript
describe("ChannelService", () => {
  describe("createChannel", () => {
    it("creates a text channel with valid input", async () => {});
    it("throws when server does not exist", async () => {});
    it("enforces channel name uniqueness within category", async () => {});
  });
});
```

## Error Handling

### API Errors

```typescript
// Use typed error responses
interface ApiError {
  code: string; // Machine-readable: 'CHANNEL_NOT_FOUND'
  message: string; // Human-readable
  details?: unknown; // Additional context
}

// HTTP status mapping
const ERROR_STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  VALIDATION_ERROR: 400,
  INTERNAL_ERROR: 500,
};
```

### Service Errors

```typescript
// Define error types per service
class ChannelError extends Error {
  constructor(
    public code: "NOT_FOUND" | "ACCESS_DENIED" | "INVALID_TYPE",
    message: string,
  ) {
    super(message);
  }
}
```

## Database Patterns

### Queries

```typescript
// Use Drizzle ORM (packages/db)
import { db } from "@commune/db";
import { servers, channels } from "@commune/db/schema";

// DO: Use prepared queries for repeated operations
const getServerById = db.query.servers
  .findFirst({
    where: eq(servers.id, sql.placeholder("id")),
  })
  .prepare("getServerById");

// DON'T: Raw SQL unless absolutely necessary
```

### Migrations

- Located in `packages/db/migrations/`
- Named: `NNNN_description.ts` (e.g., `0001_create_users.ts`)
- Always include both `up` and `down`

## Real-Time Patterns

### WebSocket Messages

```typescript
// Type-safe event system
interface ServerToClientEvents {
  "message:new": (message: Message) => void;
  "presence:update": (presence: Presence) => void;
  "voice:state": (state: VoiceState) => void;
}

interface ClientToServerEvents {
  "message:send": (content: MessageContent) => void;
  "channel:join": (channelId: string) => void;
}
```

### Redis Pub/Sub

```typescript
// Channel naming convention
const channels = {
  serverMessages: (serverId: string) => `server:${serverId}:messages`,
  channelPresence: (channelId: string) => `channel:${channelId}:presence`,
  userStatus: (userId: string) => `user:${userId}:status`,
};
```

## Frontend Styling

### Design System (Required)

All frontend styling MUST use the `@commune/design-system` package:

```typescript
// Import CSS at app root
import "@commune/design-system/css/tokens.css";
import "@commune/design-system/css/reset.css";
import "@commune/design-system/css/base.css";

// Use TypeScript tokens in components
import {
  colorPrimitives,
  spacing,
  fontFamilies,
} from "@commune/design-system/tokens";
```

### Styling Rules

| Pattern                             | Status | Alternative                                     |
| ----------------------------------- | ------ | ----------------------------------------------- |
| Hardcoded colors                    | BANNED | Use `var(--color-*)` tokens                     |
| Hardcoded spacing                   | BANNED | Use `var(--space-*)` tokens                     |
| Generic fonts (Inter, Arial)        | BANNED | Use `var(--font-display)` or `var(--font-body)` |
| Inline styles (for complex styling) | AVOID  | Use CSS modules with tokens                     |
| `!important`                        | BANNED | Fix specificity properly                        |

### Component File Structure

```
src/components/
├── ComponentName/
│   ├── ComponentName.tsx           # Component logic
│   ├── ComponentName.module.css    # Scoped styles (uses design tokens)
│   ├── ComponentName.test.tsx      # Tests
│   └── index.ts                    # Re-export
```

### Component Domain Organization (Web)

To avoid a flat `src/components` namespace, group components by domain first:

```
apps/web/src/components/
├── admin/
├── chat/
├── dm/
├── server/
├── voice/
└── shared/
```

Rules:

- Use domain barrels (`index.ts`) and component barrels for imports.
- Prefer `import { X } from "@/components/<domain>"` or `@/components/<domain>/<Component>`.
- Avoid deep file imports like `.../ComponentName/ComponentName.tsx` from outside the component folder.

### CSS Module Example

```css
/* Button.module.css */
.button {
  padding: var(--space-2) var(--space-4);
  font-family: var(--font-body);
  font-size: var(--text-sm);
  font-weight: var(--font-medium);
  color: var(--color-text-inverse);
  background-color: var(--color-interactive-default);
  border-radius: var(--radius-default);
  transition: background-color var(--duration-fast) var(--ease-smooth);
}

.button:hover {
  background-color: var(--color-interactive-hover);
}
```

### Theme Support

The design system supports dark (default) and light themes:

```typescript
import { setTheme, toggleTheme } from "@commune/design-system/themes";

// Set specific theme
setTheme("light");

// Toggle between themes
toggleTheme();
```

Or via HTML attribute:

```html
<html data-theme="light"></html>
```

## Documentation Triggers

Update these docs when making changes:

| Change Type           | Update                                             |
| --------------------- | -------------------------------------------------- |
| New API endpoint      | `docs/architecture/components/` (per-service file) |
| New data entity       | `docs/architecture/data-model/` (per-domain file)  |
| Architecture decision | Create ADR in `docs/adr/`                          |
| New service           | Create `MODULE.md` in service dir                  |
| Bug fix (tricky)      | `LEARNINGS.md`                                     |
| Feature complete      | `BACKLOG.md`, `CLAUDE.md` status                   |

## Git Workflow

### Branch Naming

- `feature/f001-user-authentication`
- `bugfix/fix-websocket-reconnect`
- `docs/update-api-docs`

### Commit Messages

```
feat: implement user authentication (F001)

- Add JWT token generation and validation
- Create login/register endpoints
- Set up refresh token rotation

Co-Authored-By: Claude <noreply@anthropic.com>
```

### Pre-commit Checklist

- [ ] `pnpm lint` passes
- [ ] `pnpm test` passes
- [ ] No `console.log` in production code
- [ ] No hardcoded secrets
- [ ] Types exported if public API
