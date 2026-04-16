# Concept: Security Middleware

## Overview

OWASP-recommended HTTP security headers applied globally to all API responses. Protects against common web vulnerabilities including clickjacking, XSS, MIME sniffing, and information leakage.

## When to Use

Security middleware is applied globally to all routes in the Gateway. No explicit usage needed - all responses automatically include security headers.

## How It Works

### Security Headers Applied

```typescript
// apps/gateway/src/middleware/security-middleware.ts

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next(); // Process request first

  // 1. Prevent Clickjacking
  c.header("X-Frame-Options", "DENY");

  // 2. Prevent MIME Type Sniffing
  c.header("X-Content-Type-Options", "nosniff");

  // 3. Enable XSS Filter (legacy, for older browsers)
  c.header("X-XSS-Protection", "1; mode=block");

  // 4. Control Referrer Information
  c.header("Referrer-Policy", "no-referrer");

  // 5. Disable Unnecessary Browser Features
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  // 6. Content Security Policy
  c.header("Content-Security-Policy", CSP_POLICY);

  // 7. Enforce HTTPS (production only)
  if (process.env.NODE_ENV === "production") {
    c.header(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  }

  // 8. Prevent Caching of Sensitive Data
  if (!c.res.headers.get("Cache-Control")) {
    c.header("Cache-Control", "no-store");
  }
};
```

## Header Explanations

### X-Frame-Options: DENY

**Purpose**: Prevents clickjacking attacks
**Effect**: Page cannot be embedded in `<iframe>`, `<frame>`, or `<object>` tags
**Why**: Attackers can't trick users into clicking hidden elements by overlaying UI

```
X-Frame-Options: DENY
```

Alternative values:

- `DENY` - Never allow framing (most secure)
- `SAMEORIGIN` - Allow framing by same origin only
- Not set - Allow all framing (insecure)

### X-Content-Type-Options: nosniff

**Purpose**: Prevents MIME type sniffing
**Effect**: Browser must respect `Content-Type` header exactly
**Why**: Prevents interpreting JSON as HTML, which could execute scripts

```
X-Content-Type-Options: nosniff
```

Attack scenario prevented:

```
// Without nosniff, browser might execute this as HTML:
Content-Type: application/json
{ "name": "<script>alert('xss')</script>" }
```

### X-XSS-Protection: 1; mode=block

**Purpose**: Enable browser XSS filter (legacy)
**Effect**: Browser detects and blocks reflected XSS attempts
**Why**: Defense-in-depth for older browsers

```
X-XSS-Protection: 1; mode=block
```

**Note**: Modern browsers rely on CSP instead. This is for legacy support.

### Referrer-Policy: no-referrer

**Purpose**: Control referrer information leakage
**Effect**: Don't send `Referer` header to external sites
**Why**: Prevents leaking sensitive URLs (e.g., password reset tokens)

```
Referrer-Policy: no-referrer
```

Example leak prevented:

```
User clicks link in email: https://commune.app/reset-password?token=SECRET
External link clicked: https://evil.com
Without this header: evil.com sees the full URL with token
With this header: evil.com sees nothing
```

### Permissions-Policy

**Purpose**: Disable unnecessary browser features
**Effect**: Camera, microphone, geolocation APIs disabled for this origin
**Why**: Reduces attack surface, prevents unexpected permission requests

```
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

**Note**: API responses don't need these features. Individual routes can override for features like voice chat.

### Content-Security-Policy (CSP)

**Purpose**: Prevent content injection attacks
**Effect**: Strictly control what resources can load and execute
**Why**: Defense-in-depth against XSS

```typescript
const CSP_POLICY = [
  "default-src 'none'", // Block everything by default
  "frame-ancestors 'none'", // Can't be framed
  "base-uri 'none'", // Prevent <base> tag injection
  "form-action 'none'", // No form submissions
].join("; ");
```

**Rationale**: Since this is an API (not serving HTML), we use the most restrictive policy. Frontend app has its own CSP.

### Strict-Transport-Security (HSTS)

**Purpose**: Enforce HTTPS connections
**Effect**: Browser always uses HTTPS, even if user types `http://`
**Why**: Prevents protocol downgrade attacks

```
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

- `max-age=31536000` - Remember for 1 year
- `includeSubDomains` - Apply to all subdomains
- Only sent in production (development uses HTTP)

### Cache-Control: no-store

**Purpose**: Prevent caching of sensitive responses
**Effect**: Responses never stored in browser cache or intermediary proxies
**Why**: Prevents exposure of auth tokens, user data in cache

```
Cache-Control: no-store
```

Applied by default, but routes can override for static content:

```typescript
// Route that serves public images
app.get("/public/images/:id", async (c) => {
  c.header("Cache-Control", "public, max-age=86400"); // 1 day
  // ... serve image
});
```

## Cookie Security

Auth cookies are set by `packages/gateway-shared/src/cookies.ts` with these attributes:

| Cookie        | HttpOnly | SameSite | Secure     | Path           | Prefix (production) |
| ------------- | -------- | -------- | ---------- | -------------- | ------------------- |
| Access token  | Yes      | Lax      | Yes (prod) | `/`            | `__Host-`           |
| Refresh token | Yes      | Lax      | Yes (prod) | `/api/v1/auth` | `__Secure-`         |
| CSRF token    | **No**   | Lax      | Yes (prod) | `/`            | `__Secure-`         |

**Key design decisions**:

- **CSRF token is NOT HttpOnly** — JavaScript must read it to send as a request header for CSRF protection (double-submit cookie pattern).
- **Refresh token scoped to `/api/v1/auth`** — browser only sends it on refresh/logout requests, reducing exposure surface.
- **`__Host-` prefix** on access token requires `Secure` + `Path=/` + no `Domain`, preventing subdomain cookie injection.
- **Dev mode uses plain names** — `__Host-`/`__Secure-` prefixes require HTTPS which isn't available on localhost. Cookie name constants are conditional on `NODE_ENV`.

## Example Usage

### Global Application

```typescript
// apps/gateway/src/index.ts
import { securityHeaders } from "./middleware/security-middleware";

const app = new Hono();

// Apply to all routes
app.use("*", securityHeaders);

// All responses now include security headers automatically
```

### Overriding for Specific Routes

If a route needs different headers, set them after security middleware runs:

```typescript
app.get("/public/file/:id", securityHeaders, async (c) => {
  // Override cache control for public files
  c.header("Cache-Control", "public, max-age=31536000");

  // Security headers already set by middleware
  return c.body(fileBuffer);
});
```

## Testing Security Headers

```typescript
import { describe, it, expect } from "vitest";
import { testClient } from "hono/testing";
import app from "../index";

describe("Security Headers", () => {
  const client = testClient(app);

  it("applies security headers to all responses", async () => {
    const res = await client.index.$get();

    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-XSS-Protection")).toBe("1; mode=block");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("includes HSTS only in production", async () => {
    const originalEnv = process.env.NODE_ENV;

    process.env.NODE_ENV = "production";
    const prodRes = await client.index.$get();
    expect(prodRes.headers.get("Strict-Transport-Security")).toContain(
      "max-age=31536000",
    );

    process.env.NODE_ENV = "development";
    const devRes = await client.index.$get();
    expect(devRes.headers.get("Strict-Transport-Security")).toBeNull();

    process.env.NODE_ENV = originalEnv;
  });
});
```

## CORS Configuration

Security middleware works alongside CORS middleware:

```typescript
// apps/gateway/src/middleware/cors-middleware.ts
import { cors } from "hono/cors";

const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",") || [
  "http://localhost:5173", // Development
];

export const corsMiddleware = cors({
  origin: allowedOrigins,
  credentials: true, // Allow cookies
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization"],
  exposeHeaders: ["X-RateLimit-Limit", "X-RateLimit-Remaining"],
  maxAge: 86400, // Preflight cache: 1 day
});

// Apply both
app.use("*", corsMiddleware);
app.use("*", securityHeaders);
```

## Security Checklist

When deploying to production, verify:

- [ ] `ALLOWED_ORIGINS` env var configured with production domains
- [ ] `NODE_ENV=production` set (enables HSTS)
- [ ] SSL/TLS certificates configured on load balancer
- [ ] Security headers present in all responses (test with curl)
- [ ] CSP policy doesn't break legitimate functionality
- [ ] No sensitive data in Cache-Control: public responses

## Common Issues

### Issue: Frontend Can't Connect

**Symptom**: CORS errors in browser console
**Cause**: Frontend origin not in `ALLOWED_ORIGINS`
**Fix**: Add frontend domain to env var

```bash
ALLOWED_ORIGINS=https://app.commune.com,https://staging.commune.com
```

### Issue: Embedded Preview Not Working

**Symptom**: Can't preview in Slack/Discord
**Cause**: `X-Frame-Options: DENY` blocks embedding
**Fix**: Use `SAMEORIGIN` for preview endpoints only

```typescript
app.get("/preview/:messageId", async (c) => {
  c.header("X-Frame-Options", "SAMEORIGIN"); // Override
  // ... render preview
});
```

### Issue: Static Assets Not Cached

**Symptom**: Images reload on every page view
**Cause**: Default `Cache-Control: no-store` applied to everything
**Fix**: Override for static content

```typescript
app.get("/static/*", async (c) => {
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  // ... serve static file
});
```

## Related

- [Rate Limiting](rate-limiting.md) - Additional abuse prevention
- [Gateway API](../architecture/components/gateway.md) - Security requirements per endpoint
- [ADR-006: Client-Side Password Hashing](../adr/006-client-side-password-hashing.md) - Auth security
- [OWASP Secure Headers Project](https://owasp.org/www-project-secure-headers/) - Header reference
