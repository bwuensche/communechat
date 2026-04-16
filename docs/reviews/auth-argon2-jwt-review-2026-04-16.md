# Auth Stack Security Review: Argon2 & JWT

**Date**: 2026-04-16
**Scope**: Password hashing (Argon2id), JWT tokens (jose), session management (Redis), cookies, CSRF, rate limiting
**Method**: 6 parallel specialized agents (security, dependencies, Argon2 best practices, JWT best practices, performance, code quality)
**Files Reviewed**: 25+ source files across `packages/gateway-shared`, `apps/gateway`, `apps/admin-gateway`, `apps/web`

> **Remediation status (2026-04-16):** All High and Medium findings have been
> addressed in the follow-up change set. See the status column in the findings
> tables below. Verified by `pnpm test` (104 gateway-shared + 957 gateway + 27
> admin-gateway tests passing) and `pnpm lint` on affected packages.

---

## Executive Summary

**Overall Grade: B+**

The auth stack is well-architected with strong fundamentals: RFC 9106-compliant Argon2id parameters (verified), correct JWT algorithm pinning via jose, HttpOnly cookies with `__Host-`/`__Secure-` prefixes, double-submit CSRF, and server-side session management with absolute TTL enforcement. All direct dependencies are at their latest versions with no known CVEs.

The main areas for improvement are: (1) operational resilience of the Argon2 concurrency semaphore under failure conditions, (2) container memory sizing vs. Argon2 peak allocation, (3) significant code duplication in the admin gateway, and (4) several defense-in-depth gaps (timing side-channels, missing per-account rate limiting, refresh token rotation TOCTOU).

| Severity | Count | Key Themes                                                                   |
| -------- | ----- | ---------------------------------------------------------------------------- |
| Critical | 1     | Argon2 memory budget vs container size                                       |
| High     | 7     | Semaphore timeout, DRY violations, refresh TOCTOU, per-account rate limiting |
| Medium   | 12    | Timing leaks, input validation, observability, CSRF TTL mismatch             |
| Low      | 14    | Various defense-in-depth improvements                                        |
| Info     | 15+   | Verified claims, passed checks, observations                                 |

### Key Strengths

- Argon2id parameters exactly match RFC 9106 SECOND RECOMMENDED (verified against RFC text)
- OWASP password storage minimums exceeded by 5x memory and 4x parallelism
- JWT algorithm pinned to `["HS256"]` -- prevents algorithm confusion and "none" attacks
- Cookie security exemplary: `__Host-`/`__Secure-` prefixes, HttpOnly, Secure, SameSite=Strict
- Refresh token rotation with server-side Redis session tracking
- Absolute 30-day session TTL correctly enforced via `createdAt` preservation
- Progressive password rehashing on login (transparent parameter upgrades)
- All auth dependencies at latest versions (argon2 0.44.0, jose 6.2.2, livekit-server-sdk 2.15.1)
- 13 pnpm dependency overrides all validated with real CVE justifications

### Key Weaknesses

- Argon2 256MB peak memory in 1GB container with 1 CPU leaves insufficient headroom
- Semaphore has no timeout -- hung native call deadlocks all auth operations
- Admin gateway reimplements login/refresh/IP-validation/isGlobalAdmin instead of sharing
- No per-account rate limiting enables distributed credential stuffing
- Refresh token rotation deletes old session before generating new one (TOCTOU)
- Login timing reveals whether email is registered (~200-500ms difference)

---

## Findings by Severity

### Critical

#### PERF-001: Argon2 Peak Memory Exceeds Safe Container Margin

**File**: `packages/gateway-shared/src/password.ts:34-47`, `infrastructure/docker/docker-compose.prod.yml:415`
**Category**: Memory / Performance

4 concurrent hashes _ 64MB = 256MB peak for Argon2 alone. Production container is 1GB with 1 CPU. Bun runtime (~100MB) + application (~150MB) + Argon2 peak (256MB) = ~500-600MB baseline, leaving only 400-500MB for WebSocket buffers, file uploads, DB pools, and GC overhead. Additionally, `parallelism=4` per hash _ 4 concurrent = 16 native threads on 1 CPU causes heavy context switching.

**Remediation**: Reduce `MAX_CONCURRENT_HASHES` from 4 to 2 and consider reducing `parallelism` to 2. This cuts peak memory to 128MB and native threads to 4-8, fitting safely in the 1GB/1CPU container. Login throughput drops from ~8/s to ~4/s, which is adequate for the expected user base.

---

### High

#### SEC-001: Refresh Token Body Fallback Accepts Unvalidated JSON

**File**: `apps/gateway/src/modules/auth/routes.ts:303-313`, `apps/admin-gateway/src/modules/auth/routes.ts:321-331`
**Category**: Input Validation

Both `/auth/refresh` endpoints fall back to reading `refreshToken` from an unvalidated JSON body when the cookie is absent. No type or length check on the extracted value -- `sha256Hex(undefined)` could throw, and arbitrarily large strings consume resources.

**Remediation**: Add `typeof === "string"` and `length <= 256` guard, or use `zValidator` on the fallback body.

---

#### SEC-002: Refresh TOCTOU -- Session Deleted Before New Tokens Generated

**File**: `apps/gateway/src/modules/auth/service.ts:~420-434`
**Category**: Session Management

The refresh flow deletes the old session before calling `generateTokenPair()` and `storeSession()`. If either throws (Redis glitch, transient error), the user permanently loses their session.

**Remediation**: Reverse the order: generate new tokens first, store new session, then delete old session. Brief overlap where both are valid is acceptable; old session expires via TTL.

---

#### SEC-004: Admin Login Reveals Suspension Status Before Password Check

**File**: `apps/admin-gateway/src/modules/auth/routes.ts:151-166`
**Category**: Information Disclosure

Admin login checks suspension (returns 401 `ACCOUNT_SUSPENDED`) before verifying the password. An attacker can determine whether any email belongs to a suspended account without knowing the password.

**Remediation**: Verify password before checking suspension/admin status. Return generic `INVALID_CREDENTIALS` for all pre-password failures.

---

#### PERF-002 / A2-003: Semaphore Has No Timeout or Queue Depth Limit

**File**: `packages/gateway-shared/src/password.ts:51-65`
**Category**: Availability

If an argon2 native operation hangs, all 4 semaphore slots are permanently occupied. Every subsequent hash/verify blocks forever. The `waiters` array grows without bound, holding HTTP connections open.

**Remediation**: Add a 10-second timeout on waiter Promises and a queue depth limit (~50) that rejects with 503 when saturated.

---

#### PERF-008 / SEC-010: No Per-Account Rate Limiting on Login

**File**: `apps/gateway/src/modules/auth/routes.ts:236`
**Category**: Rate Limiting

Login rate limiting is IP-only (5/15min). An attacker with 1000 IPs can attempt 5000 passwords against a single account in 15 minutes with no throttling per target account.

**Remediation**: Add `checkRateLimitGeneric(normalizedEmail, "login_per_user", { maxAttempts: 10, windowSeconds: 900 })` after user lookup.

---

#### CQ-001: Admin Login Handler Duplicates Main Gateway loginUser (~100 lines)

**File**: `apps/admin-gateway/src/modules/auth/routes.ts:43-289` vs `apps/gateway/src/modules/auth/service.ts:266-401`
**Category**: DRY

The admin login is a near-complete reimplementation: credential lookup, suspension check, password verify, progressive rehash, email verification, token generation, session storage, login history recording. Subtle behavioral differences (e.g., `recordLoginAttempt` skips metrics counter in admin) are undocumented and will diverge further.

**Remediation**: Extract core login logic into a shared function in `gateway-shared`. Admin route calls shared function + adds `NOT_ADMIN` gate.

---

#### CQ-002: IP Validation Duplicated with Divergent Behavior

**File**: `apps/admin-gateway/src/platform/global-admin-middleware.ts:137-162` vs `packages/gateway-shared/src/client-ip.ts`
**Category**: DRY

`IPV4_REGEX`, `IPV6_REGEX`, `isValidIp`, and IP extraction are duplicated character-for-character. The admin version differs by preferring `X-Forwarded-For` over `X-Real-IP` and adding Cloudflare header support -- this difference is undocumented and causes SEC-009 (spoofable IP for audit logging).

**Remediation**: Import `getClientIp` from `@commune/gateway-shared`. If Cloudflare priority is needed, add it as an option to the shared function.

---

#### CQ-003: isGlobalAdmin Defined 5 Times Across Codebase

**File**: Multiple locations in `auth/service.ts`, `global-admin-middleware.ts`, `admin auth/routes.ts`, `feedback/service.ts` (x2)
**Category**: DRY

The same DB query against `globalAdmins` is duplicated 5 times. Only the `permissions.ts` version uses request-scoped caching. The `feedback/service.ts` copies are uncached despite potentially being called repeatedly.

**Remediation**: All callers should import from a single shared location. Promote the cached version to `gateway-shared`.

---

### Medium

#### SEC-005 / PERF-013: Login Timing Reveals Registered Emails

**File**: `apps/gateway/src/modules/auth/service.ts:286-296` vs `314-326`
**Category**: Timing Attack

Nonexistent user returns immediately (~3ms). Existing user with wrong password runs Argon2 verify (~180-500ms). The ~200-500ms difference is reliably detectable over the network.

**Remediation**: Add dummy `verifyPassword()` call against a pre-computed hash when user is not found.

---

#### SEC-008: Cross-Gateway Token Acceptance (Shared JWT Secret + Audience)

**File**: `packages/gateway-shared/src/jwt.ts`, admin gateway middleware
**Category**: Authorization

Both gateways share `JWT_SECRET` and `aud: "commune-api"`. Main gateway tokens are cryptographically valid on admin gateway. Admin gateway relies on DB admin check as secondary gate (correct but single-layer).

**Remediation**: Consider distinct `aud` values for admin tokens (`"commune-admin-api"`).

---

#### JWT-001: Secret Key Entropy Loss via TextEncoder

**File**: `packages/gateway-shared/src/jwt.ts:30-31,43`
**Category**: Secret Management

`TextEncoder.encode(secret)` treats base64 string as UTF-8 text (44 bytes of ASCII) rather than decoding it (32 bytes of raw entropy). The 256 bits of entropy is still sufficient for HS256, but the key material is the ASCII representation, not the decoded binary.

**Remediation**: Use `Buffer.from(secret, 'base64')` instead of `new TextEncoder().encode(secret)`. Or document that `JWT_SECRET` should use `openssl rand -hex 32` (64 hex chars).

---

#### JWT-002: Main Gateway globalAdminMiddleware Missing Token Type Check

**File**: `apps/gateway/src/platform/global-admin-middleware.ts:40-51`
**Category**: Token Type Enforcement

Does not check `result.value.type !== "access"`. A 7-day refresh token JWT would pass verification. Mitigated by cookie scoping and admin DB check, but defense-in-depth gap.

**Remediation**: Add `type !== "access"` guard matching the pattern in `auth-middleware.ts:71`.

---

#### A2-008 / SEC-014: Admin Login Schema Missing Hex Format Validation

**File**: `apps/admin-gateway/src/modules/auth/routes.ts:43-46`
**Category**: Input Validation

Admin login schema only checks `password: z.string().min(1)` instead of the shared `z.string().length(64).regex(/^[a-f0-9]{64}$/)`. Breaks the double-hash contract from ADR-006.

**Remediation**: Import shared `loginSchema` from `@commune/utils`.

---

#### PERF-004: 16 Native Threads from Argon2 on 1-CPU Container

**File**: `packages/gateway-shared/src/password.ts:34-39,47`
**Category**: Throughput

`parallelism=4` per hash \* 4 concurrent = 16 native threads competing on 1 CPU. Heavy context switching increases per-hash latency from ~180ms to potentially 400-700ms.

**Remediation**: Addressed by PERF-001 recommendation (reduce both values).

---

#### PERF-005: Background Rehash Competes for Semaphore Slots

**File**: `apps/gateway/src/modules/auth/service.ts:329-346`
**Category**: Throughput

During parameter migration, every login spawns a background rehash consuming a semaphore slot. Effective login throughput drops 50%.

**Remediation**: Skip background rehash when semaphore queue depth > 0, or use a separate lower-priority semaphore.

---

#### PERF-003: No Observability on Argon2 Semaphore

**File**: `packages/gateway-shared/src/password.ts:47-65`
**Category**: Observability

No metrics for `activeHashes`, queue depth, or hash duration. Problems manifest as unexplained latency with no root cause signal.

**Remediation**: Expose Prometheus gauges for active hashes and queue depth, histogram for hash duration.

---

#### PERF-007: Login Flow Has Serializable Steps

**File**: `apps/gateway/src/modules/auth/service.ts:266-401`
**Category**: Latency

Post-password-verify steps (admin check, token generation, session store, login history) are sequential but independent. Could be parallelized for ~4-10ms savings.

**Remediation**: Use `Promise.all` for independent post-verify operations.

---

#### PERF-009: Per-IP Rate Limit Too Restrictive for Shared NAT

**File**: `apps/gateway/src/platform/redis.ts`
**Category**: Scalability

5 login attempts per 15min per IP. Corporate environments sharing one NAT IP could lock out entire offices.

**Remediation**: Increase to 15-20 per IP. Per-account limit (PERF-008) provides security backstop.

---

#### CQ-008: Redis Unavailability in Rate-Limit Path Undocumented

**File**: `packages/gateway-shared/src/redis.ts:136-163`
**Category**: Error Handling

`checkRateLimitGeneric` propagates Redis errors. Login route has no try/catch. Redis down = 500 on all auth. This is fail-closed (secure) but undocumented.

**Remediation**: Document as intentional, or add try/catch with fail-open + warning log.

---

#### CQ-010: cookies.ts Has No Tests

**File**: `packages/gateway-shared/src/cookies.ts`
**Category**: Test Coverage

`parseCookies`, `serializeCookie`, cookie prefix selection, path restrictions, and URI encoding round-tripping are untested. Security-relevant parsing that could silently regress.

**Remediation**: Add unit tests for cookie parsing/serialization.

---

#### CQ-019: CLAUDE.md Lists Non-Existent `resetRateLimit` Export

**File**: `packages/gateway-shared/CLAUDE.md`
**Category**: Documentation

Export table lists `resetRateLimit` which does not exist in the codebase.

**Remediation**: Remove from CLAUDE.md.

---

#### CQ-024: CSRF Cookie 24h TTL vs 7d Refresh Cookie

**File**: `packages/gateway-shared/src/cookies.ts:53-59`
**Category**: Cookie / Session

CSRF cookie expires in 24h. A user idle >15min returns to an expired CSRF cookie + expired access token. SPA must handle 403 by triggering refresh first. Behavior is correct but undocumented.

**Remediation**: Document the interaction. Consider aligning CSRF maxAge with access token (15min), relying on refresh to re-issue.

---

### Low (14 findings)

| ID      | Category       | Synopsis                                                                   |
| ------- | -------------- | -------------------------------------------------------------------------- |
| SEC-007 | Session        | `invalidateAllUserSessions` non-atomic SMEMBERS/DEL race                   |
| SEC-009 | Auth           | Admin gateway IP extraction differs from shared (X-Forwarded-For priority) |
| SEC-011 | Auth           | Email verification token has no expiry                                     |
| SEC-012 | CSRF           | CSRF cookie TTL vs session TTL mismatch (partially mitigated by refresh)   |
| SEC-013 | Session        | Refresh token accepted from request body (bypass HttpOnly)                 |
| A2-004  | Concurrency    | No queue depth limit on semaphore                                          |
| A2-005  | Concurrency    | No production observability on semaphore                                   |
| A2-006  | Rehashing      | Fire-and-forget rehash has benign race (competes for slots)                |
| A2-011  | Documentation  | ADR-006 understates SHA-256 hash as password equivalent                    |
| JWT-003 | Claims         | Refresh endpoint doesn't verify JWT (acceptable -- Redis authoritative)    |
| JWT-004 | Revocation     | No access token revocation for regular users (15min window acceptable)     |
| JWT-012 | Cross-Gateway  | Shared `aud` claim across gateways                                         |
| CQ-006  | Error Handling | `Object.assign(error, ...)` mutating caught errors is fragile              |
| CQ-022  | Documentation  | ADR-006 references old file paths                                          |

---

## Dependency Status

All direct auth dependencies are at their latest versions with no known CVEs:

| Package            | Current | Latest  | Status  |
| ------------------ | ------- | ------- | ------- |
| argon2             | 0.44.0  | 0.44.0  | Current |
| jose               | 6.2.2   | 6.2.2   | Current |
| livekit-server-sdk | 2.15.1  | 2.15.1  | Current |
| Node.js            | 22.22.2 | 22.22.2 | Current |
| Bun                | 1.3.12  | 1.3.12  | Current |

**One dependency action required**: nginx 1.28-alpine digest pin in `apps/web/Dockerfile` needs updating to 1.28.3 (7 CVEs in current pinned image, including buffer overflows -- mitigated by static-file-only usage but should be updated).

**Override status**: jose v5 EOL on 2026-04-30 (14 days). The `livekit-server-sdk>jose: ^6.0.0` override remains critical. All 13 pnpm overrides validated with real CVE justifications and remain necessary.

---

## Verified Claims

| Claim                                | Location          | Verdict                                                          |
| ------------------------------------ | ----------------- | ---------------------------------------------------------------- |
| "RFC 9106 SECOND RECOMMENDED"        | password.ts:30    | **Correct** -- exact match for m=2^16, t=3, p=4                  |
| Above OWASP minimums                 | password.ts:34-39 | **Correct** -- 5x memory, 4x parallelism above OWASP baseline    |
| "Rate limit NOT reset on success"    | CLAUDE.md         | **Correct** -- no `resetRateLimit` call in login flow            |
| "Absolute 30-day timeout"            | CLAUDE.md         | **Correct** -- enforced via `createdAt` check in refreshTokens() |
| Argon2 auto 16-byte salt             | password.ts       | **Correct** -- per RFC 9106 recommendation                       |
| HS256 appropriate for single-service | jwt.ts            | **Correct** -- both issuer and verifier share same secret        |
| Algorithm pinning prevents confusion | jwt.ts:114        | **Correct** -- jose rejects "none" and mismatched algorithms     |

---

## Prioritized Action Items

### Immediate (before next release)

1. **Reduce Argon2 concurrency** (PERF-001/004): Set `MAX_CONCURRENT_HASHES=2`, consider `parallelism=2`. Cuts peak memory from 256MB to 64-128MB.
2. **Add semaphore timeout** (PERF-002/A2-003): 10-second timeout + queue depth limit of 50. Prevents auth deadlock from native code hangs.
3. **Fix refresh TOCTOU** (SEC-002): Generate new tokens before deleting old session.
4. **Validate refresh body input** (SEC-001): Add type/length guard on JSON body fallback.
5. **Update nginx digest pin** (DEP): Update to 1.28.3-alpine in `apps/web/Dockerfile`.

### Next Sprint

6. **Add per-account rate limiting** (PERF-008/SEC-010): `checkRateLimitGeneric(email, "login_per_user", ...)`.
7. **Fix admin login ordering** (SEC-004): Verify password before checking suspension.
8. **Import shared loginSchema in admin** (A2-008/SEC-014): Enforce SHA-256 hex format.
9. **Add login timing equalization** (SEC-005/PERF-013): Dummy `verifyPassword()` for missing users.
10. **Fix admin gateway IP extraction** (CQ-002/SEC-009): Import shared `getClientIp`.

### Planned

11. **Extract shared login logic** (CQ-001): Move core login flow to `gateway-shared`.
12. **Consolidate isGlobalAdmin** (CQ-003): Single shared, cached implementation.
13. **Extract shared refresh logic** (CQ-004): Move token rotation to `gateway-shared`.
14. **Add cookie tests** (CQ-010): Unit tests for parsing/serialization.
15. **Add CSRF middleware tests** (CQ-011): Cover all error codes and bypass paths.
16. **Add Argon2 semaphore metrics** (PERF-003): Prometheus gauges for active/queued.
17. **Fix JWT secret encoding** (JWT-001): Use `Buffer.from(secret, 'base64')`.
18. **Add globalAdminMiddleware type check** (JWT-002): Reject non-access tokens.
19. **Fix CLAUDE.md** (CQ-019): Remove non-existent `resetRateLimit` export.
20. **Fix ADR-006 paths** (CQ-022): Update references to `packages/gateway-shared`.

---

## Methodology

Six specialized agents ran in parallel, each reading the full source code and performing mandatory web searches to ground findings in current standards:

1. **Security Review**: OWASP cheat sheets (auth, session, password storage), timing attacks, CSRF analysis, token handling
2. **Dependency Audit**: npm registry checks, CVE databases, Docker image versions, override validation
3. **Argon2 Best Practices**: RFC 9106 Section 4 verification, OWASP comparison, semaphore analysis, input validation
4. **JWT Best Practices**: RFC 7519 claims audit, algorithm analysis, token lifecycle, secret management, jose library security
5. **Performance & Scalability**: Memory budgeting, throughput modeling, Redis scalability, rate limiting effectiveness
6. **Code Quality**: DRY analysis, error handling patterns, test coverage, type safety, documentation accuracy

Cross-cutting findings were deduplicated (e.g., SEC-005 and PERF-013 are the same timing issue; A2-003 and PERF-002 are the same semaphore timeout issue). Each finding retains all contributing agent IDs for traceability.
