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
| Password      | `hashPassword`, `verifyPassword`, `passwordNeedsRehash`, `ARGON2_OPTIONS`         |
| Rate limiting | `checkRateLimit`, `resetRateLimit`, `rateLimit` (middleware)                      |
| Sessions      | `storeSession`, `getSession`, `deleteSession`, `invalidateAllUserSessions`        |
| Auth gate     | `markPublic`, `authGate`                                                          |
| Security      | `securityHeaders`                                                                 |
| Crypto        | `sha256Hex`                                                                       |
| Body limits   | `bodyLimit`, `FILE_UPLOAD_BODY_LIMIT`, `ICON_UPLOAD_BODY_LIMIT`                   |

## Security Notes

- **Password hashing**: Argon2id with concurrency semaphore (max 4 parallel, caps memory at 256 MB). All callers import from this package — no duplicated params.
- **JWT**: Tokens include `iss: "commune"`, `aud: "commune-api"`, `sub: userId`. Algorithm pinned to HS256. Secret pre-imported as `CryptoKey` at startup.
- **Cookies**: Names conditional on `NODE_ENV` — `__Host-`/`__Secure-` prefixed in production, plain in dev. Constants exported from `cookies.ts`.
- **Sessions**: Refresh tokens SHA-256 hashed before Redis storage. Absolute 30-day timeout enforced across refresh chains.
- **Rate limiting**: Atomic Lua script (INCR + EXPIRE in single round-trip). Rate limit is NOT reset on successful login.

## Conventions

- All utilities are Hono middleware or pure functions — no app-specific logic
- Import via `@commune/gateway-shared` (single entry point)
- Dependencies: `@commune/types`, `@commune/utils`, `hono`, `jose`, `argon2`
- Tests in `__tests__/` using vitest

## Ownership

- **Lead owns** this package — changes affect both gateways' auth and security
