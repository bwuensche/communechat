# Security Scan Skill

Automated security scanning for the Commune codebase.

## Purpose

Run comprehensive security checks to identify vulnerabilities, misconfigurations, and security anti-patterns across all gateway services (public and admin).

## Usage

```
/security-scan [scope]
```

**Scope options:**

- `full` (default) - Complete security scan across all services
- `critical` - Only critical security patterns
- `auth` - Authentication and authorization focus (both gateways)
- `api` - API security focus
- `permissions` - Permission enforcement coverage
- `admin` - Admin gateway security focus
- `deps` - Dependency vulnerabilities

## Architecture Context

Commune has two separate gateway services:

- **Public Gateway** (`apps/gateway`, port 3000) - User-facing API + WebSocket
  - Platform layer: `apps/gateway/src/platform/` (auth, permissions, CSRF, cookies, JWT, etc.)
  - Modules: `apps/gateway/src/modules/{name}/` (routes.ts, service.ts)
- **Admin Gateway** (`apps/admin-gateway`, port 3005) - VPN-only admin API
  - Platform layer: `apps/admin-gateway/src/platform/` (auth, global-admin, API keys, bootstrap)
  - Modules: `apps/admin-gateway/src/modules/{name}/`
- **Shared**: `packages/gateway-shared/` (CSRF middleware, rate limiting, security headers, auth patterns)

Both gateways must be scanned. The admin gateway is network-isolated (VPN-only) but still requires defense-in-depth.

## Scan Categories

### 1. Critical Security Patterns

Check for dangerous code patterns:

```bash
# Code injection
grep -rn "eval\|new Function\|vm\.run" apps/ packages/ --include="*.ts" --include="*.js"

# XSS vectors
grep -rn "dangerouslySetInnerHTML\|innerHTML\|document\.write" apps/web/ apps/admin/

# SQL injection (raw SQL without parameterization)
grep -rn "sql\`.*\$\{" apps/ packages/ --include="*.ts" | grep -v "drizzle"

# Unsafe regex (ReDoS)
grep -rn "new RegExp(" apps/ packages/ --include="*.ts"
```

### 2. Secret Detection

```bash
# Hardcoded secrets or fallbacks
grep -rn "process\.env\.\w\+.*||" apps/ packages/ --include="*.ts"

# API keys or tokens in source
grep -rn "API_KEY\|SECRET\|TOKEN\|PASSWORD" apps/ packages/ --include="*.ts" | grep -v "\.env\|\.example\|\.test\.\|__tests__"

# Check for leaked secrets in git
git log --all --diff-filter=A -- "*.env" "*.pem" "*.key" 2>/dev/null
```

### 3. Authentication Security

#### Public Gateway

```bash
# JWT configuration — algorithm pinning, typ enforcement, clock tolerance,
# secret-length gate, jti presence (ADR-017)
cat packages/gateway-shared/src/jwt.ts

# Verify the jose options pin algorithm + typ + clockTolerance
grep -n 'algorithms:\|typ:\|clockTolerance' packages/gateway-shared/src/jwt.ts

# Every access-token path must consult the jti denylist post-verify
grep -rn 'isAccessTokenDenylisted' apps/gateway/src apps/admin-gateway/src

# Every authMiddleware must pin expectedAudience (no default "accept either")
grep -rn 'verifyToken(' apps/gateway/src apps/admin-gateway/src | grep -v 'expectedAudience\|mocks\|__tests__\|\.test\.' | grep -v 'modules/tokens/service'

# Cookie security settings
cat apps/gateway/src/platform/cookies.ts | grep -A10 "CookieOptions\|httpOnly\|secure\|sameSite"

# Auth gate coverage - verify all module routes pass through authGate
grep -rn "authGate\|authMiddleware\|auth-gate" apps/gateway/src/

# Rate limiting coverage
grep -rn "checkRateLimit\|RATE_LIMITS\|rateLimiter" apps/gateway/src/modules/
```

**JWT red flags (ADR-017)**:

- `verifyToken(` call without an `expectedAudience` options object — audience wall is bypassed.
- New JWT sign call without `setJti(` — denylist loses coverage for tokens from that path.
- A claim-carrying middleware that skips the `isAccessTokenDenylisted(result.value.jti)` check — emergency revocation becomes a no-op on that path.
- Any `algorithms:` list longer than `["HS256"]`, or a `typ:` option missing from `jwtVerify` — alg-confusion / cross-protocol regressions.
- `JWT_SECRET` fallback strings baked into source (other than the explicit dev-only branch in `getJwtSecret`).

#### Admin Gateway

```bash
# Admin JWT configuration
cat apps/admin-gateway/src/platform/auth-middleware.ts | grep -A10 "JWT_SECRET\|verify"

# Admin API key security (timing-safe comparison, minimum length)
cat apps/admin-gateway/src/platform/api-key-middleware.ts | grep -A10 "timingSafe\|sha256\|minLength\|adminkey_"

# Global admin middleware enforcement
grep -rn "globalAdminMiddleware" apps/admin-gateway/src/

# Bootstrap security (advisory locks, idempotency)
cat apps/admin-gateway/src/platform/bootstrap.ts | grep -A5 "advisoryLock\|ADMIN_BOOTSTRAP"

# Admin login security (lockout, suspension, admin-only gate)
grep -rn "NOT_ADMIN\|lockout\|suspended\|recordLoginAttempt" apps/admin-gateway/src/modules/auth/

# Token revocation (Redis revocation list)
grep -rn "revoc\|revoke" apps/admin-gateway/src/
```

### 4. API Security

```bash
# CORS configuration - both gateways
grep -n "cors(" apps/gateway/src/index.ts apps/admin-gateway/src/index.ts

# Security headers
grep -rn "X-Frame-Options\|Strict-Transport\|Content-Security-Policy\|securityHeaders" apps/gateway/src/platform/ apps/admin-gateway/src/

# CSRF middleware configuration
grep -rn "csrfMiddleware\|createCsrfMiddleware\|exemptPaths" apps/gateway/src/ apps/admin-gateway/src/ packages/gateway-shared/

# Body size limits
grep -rn "bodyLimit\|body-limit\|maxSize" apps/gateway/src/ apps/admin-gateway/src/
```

### 5. Permission Enforcement

```bash
# Routes without permission checks (potential authorization bypass)
# List all route handlers and check for checkPermission/requireScope/checkMembership
grep -rn "\.get\|\.post\|\.put\|\.patch\|\.delete" apps/gateway/src/modules/*/routes.ts | grep -v "checkPermission\|checkMembership\|requireScope\|checkChannel"

# Verify all agent routes enforce agent permissions (F060)
grep -rn "MANAGE_AGENTS\|ASSIGN_AGENTS\|TRANSFER_AGENT_OWNERSHIP" apps/gateway/src/modules/agents/

# requireScope usage - verify token-based routes check scopes
grep -rn "requireScope" apps/gateway/src/modules/

# Global admin bypass patterns - ensure isGlobalAdmin checks are correct
grep -rn "isGlobalAdmin" apps/gateway/src/platform/ apps/admin-gateway/src/

# Permission projection integrity - ensure recompute is called on role changes
grep -rn "recomputePermissionProjections" apps/gateway/src/modules/roles/ apps/gateway/src/modules/servers/

# Fail-closed channel permissions
grep -rn "PERMISSION_DENIED\|fail.closed\|no projection" apps/gateway/src/platform/permissions.ts
```

### 6. WebSocket Security

```bash
# WebSocket authentication
grep -rn "authenticate\|token\|userId" apps/gateway/src/ws/

# Message validation in WS handlers
grep -rn "validate\|schema\|parse\|zod" apps/gateway/src/ws/

# Rate limiting on WS events
grep -rn "rateLimit\|throttle" apps/gateway/src/ws/
```

### 7. Dependency Vulnerabilities

```bash
# Check for known vulnerabilities
pnpm audit --json 2>/dev/null | jq '.vulnerabilities | length'

# List outdated packages
pnpm outdated 2>/dev/null | head -20
```

## Automated Checks

When running `/security-scan`, perform these checks:

1. **Environment Validation**
   - Verify required env vars have no insecure defaults
   - Check for production-ready configuration
   - Verify admin gateway env vars (ADMIN_API_KEY min length, bootstrap vars)

2. **Pattern Scanning**
   - Scan for dangerous patterns (eval, innerHTML, etc.)
   - Check for hardcoded secrets
   - Verify authentication coverage on both gateways

3. **Configuration Review**
   - CORS origin restrictions (both gateways - no wildcards)
   - Cookie security settings (httpOnly, secure, sameSite)
   - Rate limiting configuration
   - Security headers presence
   - CSRF exempt paths (should be minimal)

4. **Authorization Review**
   - Permission checks on all mutating routes
   - `requireScope()` on API token routes
   - Agent permission enforcement (MANAGE_AGENTS, ASSIGN_AGENTS, TRANSFER_AGENT_OWNERSHIP)
   - Global admin verification at login AND token refresh
   - Fail-closed channel permission resolution

5. **Admin Gateway Review**
   - Global admin middleware on all routes
   - API key timing-safe comparison
   - Token revocation via Redis
   - Audit logging coverage (all admin actions logged with IP + user agent)
   - Bootstrap security (advisory lock, idempotent)

6. **Dependency Check**
   - Run `pnpm audit`
   - Flag critical/high vulnerabilities

## Output Format

Generate a security report with:

```
## Security Scan Results

**Scan scope:** full | critical | auth | api | permissions | admin | deps
**Date:** YYYY-MM-DD
**Gateways scanned:** public, admin

### Critical Issues
- [CRITICAL] Description of issue
  - File: path/to/file.ts:line
  - Fix: Recommended action

### High Priority
- [HIGH] Description
  - File: location
  - Fix: Action

### Warnings
- [WARN] Description

### Passed Checks
- [OK] Check description
```

## Integration

This skill should be run:

- Before each deployment
- Weekly as part of maintenance
- After major dependency updates
- When adding new API endpoints or modules
- When modifying permission definitions or role logic
- After changes to admin gateway authentication

## Related Commands

- `/docs-validate` - Check documentation integrity
- `/feature-review` - Grade feature implementation quality
- `pnpm audit` - NPM security audit
- `pnpm lint` - Code style and quality

## Files to Monitor

Key security-sensitive files across both gateways:

### Public Gateway (`apps/gateway`)

- `src/platform/jwt.ts` - JWT configuration
- `src/platform/cookies.ts` - Cookie security
- `src/platform/s3.ts` - S3 credentials
- `src/platform/security-headers.ts` - Security headers
- `src/platform/auth-gate.ts` - Auth enforcement gate
- `src/platform/auth-middleware.ts` - Token verification + scope enforcement
- `src/platform/permissions.ts` - Permission checks (server + channel)
- `src/platform/permissions-projection.ts` - Precomputed permission tables
- `src/platform/csrf.ts` - CSRF protection
- `src/platform/route-security.ts` - Route-level security utilities
- `src/ws/` - WebSocket handlers (authentication, message validation)
- `src/index.ts` - Middleware pipeline order

### Admin Gateway (`apps/admin-gateway`)

- `src/platform/auth-middleware.ts` - Admin JWT verification
- `src/platform/global-admin-middleware.ts` - Global admin enforcement + IP tracking
- `src/platform/api-key-middleware.ts` - IaC API key auth (timing-safe)
- `src/platform/bootstrap.ts` - First admin auto-creation
- `src/modules/auth/routes.ts` - Login, refresh, CSRF (admin-specific)
- `src/modules/admin/routes.ts` - All admin management endpoints
- `src/index.ts` - Admin middleware pipeline order

### Shared Packages

- `packages/gateway-shared/src/jwt.ts` - JWT sign/verify (ADR-017)
- `packages/gateway-shared/src/access-token-denylist.ts` - Emergency revocation primitive (ADR-017)
- `packages/gateway-shared/` - CSRF middleware, rate limiting, security headers
- `packages/permissions/src/catalog.ts` - Permission definitions (28 permissions)
- `packages/permissions/src/utils.ts` - Bitwise permission operations
- `packages/types/src/entities/index.ts` - Permission enum + defaults
- `.env.example` - Environment variable documentation
