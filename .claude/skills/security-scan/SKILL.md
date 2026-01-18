# Security Scan Skill

Automated security scanning for the Commune codebase.

## Purpose

Run comprehensive security checks to identify vulnerabilities, misconfigurations, and security anti-patterns in the codebase.

## Usage

```
/security-scan [scope]
```

**Scope options:**

- `full` (default) - Complete security scan
- `critical` - Only critical security patterns
- `auth` - Authentication and authorization focus
- `api` - API security focus
- `deps` - Dependency vulnerabilities

## Scan Categories

### 1. Critical Security Patterns

Check for dangerous code patterns:

```bash
# Code injection
grep -rn "eval\|new Function\|vm\.run" apps/ services/ packages/ --include="*.ts" --include="*.js"

# XSS vectors
grep -rn "dangerouslySetInnerHTML\|innerHTML\|document\.write" apps/web/

# SQL injection (raw SQL without parameterization)
grep -rn "sql\`.*\$\{" apps/ services/ --include="*.ts" | grep -v "drizzle"
```

### 2. Secret Detection

```bash
# Hardcoded secrets or fallbacks
grep -rn "process\.env\.\w\+.*||" apps/ services/ --include="*.ts"

# API keys or tokens
grep -rn "API_KEY\|SECRET\|TOKEN\|PASSWORD" apps/ services/ --include="*.ts" | grep -v "\.env\|\.example"
```

### 3. Authentication Security

```bash
# Check JWT configuration
cat apps/gateway/src/lib/jwt.ts | grep -A5 "JWT_SECRET"

# Check cookie security
cat apps/gateway/src/lib/cookies.ts | grep -A10 "CookieOptions"

# Rate limiting coverage
grep -rn "checkRateLimit\|RATE_LIMITS" apps/gateway/src/routes/
```

### 4. API Security

```bash
# CORS configuration
grep -n "cors(" apps/gateway/src/index.ts

# Security headers
grep -rn "X-Frame-Options\|Strict-Transport\|Content-Security-Policy" apps/gateway/

# Auth middleware coverage
grep -rn "authMiddleware" apps/gateway/src/routes/
```

### 5. Dependency Vulnerabilities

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

2. **Pattern Scanning**
   - Scan for dangerous patterns (eval, innerHTML, etc.)
   - Check for hardcoded secrets
   - Verify authentication coverage

3. **Configuration Review**
   - CORS origin restrictions
   - Cookie security settings
   - Rate limiting configuration
   - Security headers presence

4. **Dependency Check**
   - Run `pnpm audit`
   - Flag critical/high vulnerabilities

## Output Format

Generate a security report with:

```
## Security Scan Results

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
- When adding new API endpoints

## Related Commands

- `/docs-validate` - Check documentation integrity
- `pnpm audit` - NPM security audit
- `pnpm lint` - Code style and quality

## Files to Monitor

Key security-sensitive files:

- `apps/gateway/src/lib/jwt.ts` - JWT configuration
- `apps/gateway/src/lib/cookies.ts` - Cookie security
- `apps/gateway/src/lib/s3.ts` - S3 credentials
- `apps/gateway/src/middleware/security-middleware.ts` - Security headers
- `apps/gateway/src/routes/internal-routes.ts` - Internal API auth
- `.env.example` - Environment variable documentation
