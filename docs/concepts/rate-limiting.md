# Concept: Rate Limiting

## Overview

Redis-backed rate limiting using token bucket pattern. Tracks request counts per identifier (IP, user ID) within sliding time windows to prevent abuse and ensure fair resource usage.

## When to Use

- Authentication endpoints (login, register, password reset)
- Resource-intensive operations (file uploads, search queries)
- Public APIs that need abuse prevention
- Any endpoint vulnerable to brute force or spam attacks

## How It Works

### Atomic Counter Algorithm

Rate limiting uses an atomic Lua script that performs INCR + conditional EXPIRE + TTL in a single Redis round-trip:

1. Lua script increments counter and sets TTL atomically
2. If counter exceeds limit, reject request
3. After TTL expires, counter resets automatically

```typescript
// Redis key format: ratelimit:{identifier}:{action}
// Example: ratelimit:192.168.1.1:login

// The Lua script ensures INCR and EXPIRE are atomic — a crash between
// separate INCR and EXPIRE calls could leave a counter without TTL,
// causing permanent lockout. See packages/gateway-shared/src/redis.ts.
async function checkRateLimit(
  identifier: string,
  action: string,
  config: RateLimitConfig,
): Promise<RateLimitResult> {
  const key = `ratelimit:${identifier}:${action}`;
  // Single atomic Lua call: INCR + conditional EXPIRE + TTL
  const [count, ttl] = await redis.eval(
    rateLimitLuaScript,
    1,
    key,
    config.windowSeconds,
  );
  return {
    allowed: count <= config.maxAttempts,
    remaining: Math.max(0, config.maxAttempts - count),
    resetIn: ttl,
  };
}
```

### Rate Limit Configurations

Different endpoints have different limits:

```typescript
// apps/gateway/src/lib/redis.ts
export const RATE_LIMITS = {
  login: {
    maxAttempts: 5,
    windowSeconds: 15 * 60, // 5 attempts per 15 minutes
  },
  register: {
    maxAttempts: 3,
    windowSeconds: 60 * 60, // 3 registrations per hour
  },
  resendVerification: {
    maxAttempts: 3,
    windowSeconds: 15 * 60, // 3 resends per 15 minutes
  },
  fileUpload: {
    maxAttempts: 30,
    windowSeconds: 60, // 30 uploads per minute
  },
} as const;
```

### Response Format

Rate limit results include metadata for client feedback:

```typescript
interface RateLimitResult {
  allowed: boolean; // Can the request proceed?
  remaining: number; // Requests left in window
  resetIn: number; // Seconds until counter resets
}
```

## Example Usage

### Protecting Login Endpoint

```typescript
// apps/gateway/src/routes/auth-routes.ts
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";

authRoutes.post("/login", async (c) => {
  const ip =
    c.req.header("x-forwarded-for") ||
    c.req.header("cf-connecting-ip") ||
    "unknown";

  // Check rate limit before processing
  const rateLimit = await checkRateLimitGeneric(ip, "login", RATE_LIMITS.login);

  if (!rateLimit.allowed) {
    return c.json(
      {
        code: "RATE_LIMIT_EXCEEDED",
        message: `Too many login attempts. Try again in ${Math.ceil(rateLimit.resetIn / 60)} minutes.`,
        resetIn: rateLimit.resetIn,
      },
      429,
    );
  }

  // Set rate limit headers (informational)
  c.header("X-RateLimit-Limit", String(RATE_LIMITS.login.maxAttempts));
  c.header("X-RateLimit-Remaining", String(rateLimit.remaining));
  c.header("X-RateLimit-Reset", String(Date.now() + rateLimit.resetIn * 1000));

  // Process login...
});
```

### Per-User Rate Limiting

For authenticated endpoints, use user ID instead of IP:

```typescript
// Rate limit file uploads per user
authRoutes.post("/channels/:id/files", authMiddleware, async (c) => {
  const userId = c.get("userId");

  const rateLimit = await checkRateLimitGeneric(
    userId,
    "fileUpload",
    RATE_LIMITS.fileUpload,
  );

  if (!rateLimit.allowed) {
    return c.json(
      {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Upload rate limit exceeded. Slow down.",
      },
      429,
    );
  }

  // Process upload...
});
```

### No Reset on Successful Login

Rate limits are **not** reset after successful authentication. This prevents an attacker with one valid credential from cycling 4 wrong + 1 right attempts indefinitely to brute-force other accounts from the same IP.

## Best Practices

### 1. Choose Appropriate Identifiers

| Endpoint Type     | Identifier | Rationale                                      |
| ----------------- | ---------- | ---------------------------------------------- |
| Login/Register    | IP Address | Prevent credential stuffing from single source |
| Authenticated API | User ID    | Prevent abuse per account                      |
| Public API        | API Key    | Track usage per client                         |

### 2. Set Reasonable Limits

```typescript
// Too strict - frustrates legitimate users
{ maxAttempts: 1, windowSeconds: 3600 }  // ❌

// Too lenient - doesn't prevent abuse
{ maxAttempts: 1000, windowSeconds: 1 }  // ❌

// Balanced - allows normal usage, blocks abuse
{ maxAttempts: 5, windowSeconds: 900 }   // ✅ (5 per 15 min)
```

### 3. Include Reset Information

Always tell users when they can retry:

```typescript
return c.json(
  {
    code: "RATE_LIMIT_EXCEEDED",
    message: `Try again in ${Math.ceil(resetIn / 60)} minutes`,
    resetIn: resetIn, // Seconds until reset
  },
  429,
);
```

### 4. Use Standard HTTP Headers

```typescript
c.header("X-RateLimit-Limit", String(maxAttempts));
c.header("X-RateLimit-Remaining", String(remaining));
c.header("X-RateLimit-Reset", String(resetTimestamp));
c.header("Retry-After", String(resetIn)); // Standard HTTP header
```

### 5. Log Rate Limit Violations

```typescript
if (!rateLimit.allowed) {
  console.warn(`Rate limit exceeded for ${identifier} on ${action}`);
  // Consider sending to monitoring system
}
```

## Advanced Patterns

### Adaptive Rate Limiting

Adjust limits based on user behavior:

```typescript
// Premium users get higher limits
const config = user.isPremium
  ? { maxAttempts: 100, windowSeconds: 60 }
  : RATE_LIMITS.fileUpload;

const rateLimit = await checkRateLimitGeneric(userId, "fileUpload", config);
```

### Distributed Rate Limiting

Redis provides automatic distributed rate limiting across multiple Gateway instances:

- All Gateway instances share the same Redis
- Counters are synchronized automatically
- No coordination needed between instances

### Graceful Degradation

If Redis is unavailable, allow requests but log warnings:

```typescript
try {
  const rateLimit = await checkRateLimitGeneric(identifier, action, config);
  if (!rateLimit.allowed) {
    return c.json({ code: 'RATE_LIMIT_EXCEEDED', ... }, 429);
  }
} catch (error) {
  console.error('Rate limit check failed, allowing request:', error);
  // Allow request to proceed
}
```

## Testing Rate Limits

```typescript
import { describe, it, expect, beforeEach } from "vitest";
import { checkRateLimitGeneric } from "../lib/redis";

describe("Rate Limiting", () => {
  beforeEach(async () => {
    // Clear test keys before each test
    await redis.flushdb();
  });

  it("allows requests within limit", async () => {
    const config = { maxAttempts: 3, windowSeconds: 60 };

    for (let i = 0; i < 3; i++) {
      const result = await checkRateLimitGeneric("test-user", "action", config);
      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(3 - i - 1);
    }
  });

  it("blocks requests exceeding limit", async () => {
    const config = { maxAttempts: 2, windowSeconds: 60 };

    // First 2 succeed
    await checkRateLimitGeneric("test-user", "action", config);
    await checkRateLimitGeneric("test-user", "action", config);

    // Third is blocked
    const result = await checkRateLimitGeneric("test-user", "action", config);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it("resets after window expires", async () => {
    const config = { maxAttempts: 1, windowSeconds: 1 };

    // First request allowed
    const first = await checkRateLimitGeneric("test-user", "action", config);
    expect(first.allowed).toBe(true);

    // Second blocked
    const second = await checkRateLimitGeneric("test-user", "action", config);
    expect(second.allowed).toBe(false);

    // Wait for window to expire
    await new Promise((resolve) => setTimeout(resolve, 1100));

    // Third allowed (window reset)
    const third = await checkRateLimitGeneric("test-user", "action", config);
    expect(third.allowed).toBe(true);
  });
});
```

## Related

- [Security Middleware](security-middleware.md) - Other security patterns
- [Gateway API](../architecture/components/gateway.md) - API security requirements
- [INTEGRATIONS.md](../architecture/INTEGRATIONS.md) - Redis configuration
