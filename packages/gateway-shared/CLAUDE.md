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

| Category      | Exports                                                                                                                                                          |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Result types  | `Result`, `ServiceError`, `ok()`, `err()`                                                                                                                        |
| JWT           | `generateAccessToken`, `generateRefreshToken`, `verifyToken`, `generateTokenPair`                                                                                |
| Cookies       | `setAuthCookies`, `clearAuthCookies`, `generateCsrfToken`, cookie name constants                                                                                 |
| CSRF          | `createCsrfMiddleware`                                                                                                                                           |
| Route helpers | `serviceError`, `serviceResponse`, `getErrorStatus`, `escapeLikePattern`                                                                                         |
| Password      | `hashPassword`, `verifyPassword`, `passwordNeedsRehash`, `ARGON2_OPTIONS`, `isPasswordHashSaturated`, `setPasswordMetricsCounters`, `PasswordHashSaturatedError` |
| Login helpers | `verifyPasswordConstantTime`, `checkPerAccountLoginRateLimit`, `maybeRehashInBackground`                                                                         |
| Rate limiting | `checkRateLimit`, `checkRateLimitGeneric`, `rateLimit` (middleware)                                                                                              |
| Sessions      | `storeSession`, `getSession`, `deleteSession`, `invalidateAllUserSessions`                                                                                       |
| Auth gate     | `markPublic`, `authGate`                                                                                                                                         |
| Security      | `securityHeaders`                                                                                                                                                |
| Crypto        | `sha256Hex`                                                                                                                                                      |
| Body limits   | `bodyLimit`, `FILE_UPLOAD_BODY_LIMIT`                                                                                                                            |

## Security Notes

- **Password hashing**: Argon2id with RFC 9106 SECOND RECOMMENDED params (t=3, p=4, m=64 MiB). Concurrency semaphore (`MAX_CONCURRENT_HASHES=2`) caps peak memory at 128 MB. Semaphore has a 10-second waiter timeout and 50-deep queue limit — throws `PasswordHashSaturatedError` when saturated (mapped to 503). All callers import from this package — no duplicated params.
- **JWT** (see [ADR-017](../../docs/adr/017-jwt-algorithm-and-hardening.md)): Tokens include `iss: "commune"`, `aud: "commune-api"` (main) or `"commune-admin-api"` (admin), `sub: userId`, `jti` (nanoid per token), plus `typ: "JWT"` in the protected header. Algorithm pinned to HS256 on both sign and verify. Verify enforces `typ: "JWT"`, `clockTolerance: 5s` for NTP drift, and the full claim set. Secret pre-imported as `CryptoKey` at startup. `JWT_SECRET` is decoded as hex (exactly 64 chars → 32 raw bytes), base64 (≥44 chars, must decode to ≥32 raw bytes), or UTF-8 fallback (≥44 chars; production emits a warning steering operators toward `openssl rand`). **Audience is pinned on verify in both gateways** — admin middlewares pin to `commune-admin-api`, main-gateway auth middleware pins to `commune-api`, so the audience claim is a bidirectional wall. **Emergency revocation**: every access token's `jti` is consulted against `access_token_denylist:{jti}` in Redis on every authenticated request; `revokeAccessToken(jti)` / `isAccessTokenDenylisted(jti)` live in `access-token-denylist.ts`.
- **Cookies**: Names conditional on `NODE_ENV` — `__Host-`/`__Secure-` prefixed in production, plain in dev. Constants exported from `cookies.ts`. **CSRF cookie TTL is 24 h (not 7 d like refresh)**: the CSRF token is re-issued on every `/auth/refresh` rotation so it stays fresh within an active session; clients must treat a CSRF 403 as a prompt to re-run the refresh flow.
- **Sessions**: Refresh tokens SHA-256 hashed before Redis storage. Absolute 30-day timeout enforced across refresh chains. Token rotation generates and stores the NEW session before deleting the OLD one so a transient failure never strands the user (SEC-002).
- **Rate limiting**: Atomic Lua script (INCR + EXPIRE in single round-trip). Rate limit is NOT reset on successful login. Two buckets for login: per-IP (20/15min, loose broad guard) and per-account (10/15min, stuffing backstop across rotating IPs). **Fail-closed: Redis errors surface as 500s rather than bypassing rate limits.**

## Conventions

- All utilities are Hono middleware or pure functions — no app-specific logic
- Import via `@commune/gateway-shared` (single entry point)
- Dependencies: `@commune/types`, `@commune/utils`, `hono`, `jose`, `argon2`
- Tests in `__tests__/` using vitest

## Ownership

- **Lead owns** this package — changes affect both gateways' auth and security
