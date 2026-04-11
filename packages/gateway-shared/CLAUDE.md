# Gateway Shared (packages/gateway-shared)

Shared platform utilities used by both `apps/gateway` and `apps/admin-gateway`.

## Structure

```
src/
├── index.ts            # Barrel export — all public utilities
├── auth-gate.ts        # markPublic() and authGate() middleware
├── body-limit.ts       # Request body size limits (file/icon upload)
├── cookies.ts          # Auth cookie helpers (JWT, CSRF, refresh tokens)
├── csrf.ts             # CSRF middleware factory
├── jwt.ts              # JWT sign/verify (jose)
├── redis.ts            # Session store, rate limiting
├── result.ts           # Result<T, TCode> type + ok()/err() constructors
├── route-helpers.ts    # serviceError(), serviceResponse(), escapeLikePattern()
├── security-headers.ts # Standard security response headers
└── __tests__/          # Unit tests
```

## Key Exports

| Category      | Exports                                                                           |
| ------------- | --------------------------------------------------------------------------------- |
| Result types  | `Result`, `ServiceError`, `ok()`, `err()`                                         |
| JWT           | `generateAccessToken`, `generateRefreshToken`, `verifyToken`, `generateTokenPair` |
| Cookies       | `setAuthCookies`, `clearAuthCookies`, `generateCsrfToken`, cookie name constants  |
| CSRF          | `createCsrfMiddleware`                                                            |
| Route helpers | `serviceError`, `serviceResponse`, `getErrorStatus`, `escapeLikePattern`          |
| Rate limiting | `checkRateLimit`, `resetRateLimit`, `rateLimit` (middleware)                      |
| Sessions      | `storeSession`, `getSession`, `deleteSession`, `invalidateAllUserSessions`        |
| Auth gate     | `markPublic`, `authGate`                                                          |
| Security      | `securityHeaders`                                                                 |
| Body limits   | `bodyLimit`, `FILE_UPLOAD_BODY_LIMIT`, `ICON_UPLOAD_BODY_LIMIT`                   |

## Conventions

- All utilities are Hono middleware or pure functions — no app-specific logic
- Import via `@commune/gateway-shared` (single entry point)
- Dependencies: `@commune/types`, `@commune/utils`, `hono`, `jose`
- Tests in `__tests__/` using vitest

## Ownership

- **Lead owns** this package — changes affect both gateways' auth and security
