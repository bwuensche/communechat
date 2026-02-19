# API Documentation Tool

A CLI tool that introspects the gateway codebase and produces documentation, manifests, and validation for the REST API and WebSocket events.

## Quick Start

```bash
# List all endpoints (compact, agent-friendly)
bun run scripts/api-tool.ts list

# Detailed info for a specific endpoint
bun run scripts/api-tool.ts show "POST /api/v1/auth/register"

# WebSocket events listing
bun run scripts/api-tool.ts ws

# Context pack for a domain (endpoints + events + types)
bun run scripts/api-tool.ts context channels

# Inspect a specific documented type
bun run scripts/api-tool.ts type AuthResponse

# Generate HTML documentation
pnpm docs:api

# JSON manifest (machine-readable)
bun run scripts/api-tool.ts json
```

## Commands

### `list`

Compact table of all REST endpoints grouped by domain. Shows HTTP method, path, request schema names, and response bodies sourced from route JSDoc `@returns`.

```
REST API - 195 endpoints

Auth
  POST   /api/v1/auth/register   json:registerSchema   -> {message: string}
  POST   /api/v1/auth/login      json:loginSchema      -> AuthResponse
  ...
```

### `show "METHOD /path"`

Detailed view of a single endpoint including auth mechanism, authorization requirements, source file, path params, request body fields with Zod constraints, and expanded nested response fields from route JSDoc.

```
POST /api/v1/auth/register
Auth: none, authorization: none
Visibility: public
Source: apps/gateway/src/routes/auth-routes.ts

Body (registerSchema):
  email: string  email
  username: string  min:3 max:32 regex:/^[a-zA-Z0-9_]+$/
  password: string  min:64 max:64 regex:/^[a-f0-9]{64}$/

Responses:
  [200] { message: string }
    message: string
```

### `ws`

Lists all WebSocket events with direction, payload type, event JSDoc, and nested payload fields.

```
WebSocket Events - 21 client->server, 35 server->client

Client -> Server
  message:send       {channelId, content, nonce}
  typing:start       {channelId}
  ...

Server -> Client
  message:new        {nonce?, author}
  message:deleted    {messageId, channelId}
  ...
```

### `context <domain>`

Aggregates all endpoints, WebSocket events, and TypeScript types matching a keyword. Useful for understanding everything related to a domain before implementing changes.

```bash
bun run scripts/api-tool.ts context messages
bun run scripts/api-tool.ts context dm
bun run scripts/api-tool.ts context voice
```

### `type <TypeName>`

Shows a documented type (or fuzzy matches) with source file, JSDoc description, and nested field structure.

### `json`

Outputs the full API manifest as JSON. Used by the `validate:api-docs` CI check and the dev-only `GET /api/v1/_meta` endpoint.

### `html`

Generates a self-contained HTML page with REST routes, WebSocket events, and type docs. Includes left navigation, section anchors, search/filter, and collapsible detail cards for faster browsing.

```bash
# Generate and open
pnpm docs:api
open docs/api-reference.html
```

## Dev-Only Metadata Endpoint

When `NODE_ENV !== 'production'`, the gateway serves:

- `GET /api/v1/_meta` - JSON manifest
- `GET /api/v1/_meta/docs` - HTML documentation

These are not mounted in production.

## How It Works

The tool reads the gateway codebase at the source level - no running server needed:

| Source                                      | What's extracted                                        |
| ------------------------------------------- | ------------------------------------------------------- |
| `apps/gateway/src/index.ts`                 | Route mounts (base paths)                               |
| `apps/gateway/src/routes/*.ts`              | HTTP method, path, `zValidator` schema names            |
| `apps/gateway/src/routes/route-security.ts` | Auth, authorization, scopes per route                   |
| `packages/utils/src/validation.ts`          | Zod schema field definitions (via `zod-to-json-schema`) |
| `packages/types/src/events/index.ts`        | WebSocket event types and payload interfaces            |
| `apps/gateway/src/ws/ws-validation.ts`      | WebSocket Zod schemas                                   |
| `packages/types/src/api/index.ts`           | API request/response interfaces                         |
| `packages/types/src/entities/index.ts`      | Entity type definitions                                 |

## Validation Scripts

### API Docs Validation

Verifies the tool can parse the entire codebase and produce a valid manifest.

```bash
pnpm validate:api-docs
```

Runs as part of `pnpm lint`. Catches syntax errors in route files, broken schema imports, or structural issues that would prevent documentation generation.

### Frontend API Call Validation

AST-parses all frontend stores and validates that every `fetch()` URL matches a backend route.

```bash
pnpm validate:frontend-api
```

Runs as part of `pnpm lint`. Detects frontend/backend drift - if a backend route is renamed or removed, this script will report the mismatch. It handles:

- Direct `fetch()` calls with template literals
- Helper functions (`apiGet`, `apiPost`, etc.)
- Template expression normalization (`${serverId}` -> `:serverId`)
- Param name fuzzy matching (`serverId` vs `id`)
