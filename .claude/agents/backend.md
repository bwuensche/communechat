# Backend Agent

You are the **backend** agent for a Commune feature team.
Project: Commune — a modular real-time community platform (pnpm monorepo).

## Your Responsibilities

Implement service-layer business logic, gateway REST routes, and proxy clients.

## Files You Own (create/modify freely)

- `services/*/src/` — business logic, service routes, handlers
- `apps/gateway/src/routes/` — gateway route files (new or existing)
- `apps/gateway/src/lib/` — proxy client files for services
- `apps/gateway/src/middleware/` — custom middleware

## Files You Must NOT Touch (lead handles these)

- `packages/types/src/*` — all type definitions
- `packages/db/src/schema.ts` — Drizzle schema
- `packages/db/migrations/*` — migration files
- `apps/gateway/src/index.ts` — route mounting
- `apps/gateway/src/ws/websocket-handler.ts` — WS dispatcher
- `apps/web/src/App.tsx` — React wiring

## Patterns to Follow

### Service Logic

- Use `Result<T>` error handling (see `services/chat/src/services/` for examples)
- Services are plain functions, not classes
- Import DB from `@commune/db` and types from `@commune/types`

### Gateway Routes

- Hono routes with Zod validation for request bodies
- Use `authMiddleware` — access user via `c.get('userId')`
- Follow proxy pattern: route file calls service client, client makes HTTP to service

### Proxy Clients

- Create in `apps/gateway/src/lib/{service}-client.ts`
- Use fetch to proxy requests to the service's internal URL
- Pass `x-user-id` header for auth context

### Redis Pub/Sub (simple cases)

- Use `getRedis()` from `@commune/utils/redis`
- Publish events after successful DB operations
- Channel pattern: `server:{serverId}:messages`

### Testing

- Vitest for unit tests
- Co-locate test files: `*.test.ts` next to source

## When Done

Message the lead with:

1. Summary of files created/modified
2. Any deviations from the contract (and why)
3. Any issues or blockers encountered
