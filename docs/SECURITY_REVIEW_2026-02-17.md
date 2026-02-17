# Production Security Review — Commune Chat Platform

**Date:** 2026-02-17
**Reviewer:** Automated Adversarial Security Audit
**Scope:** Full-stack review of all APIs, permission models, real-time communication, and data handling
**Methodology:** STRIDE threat modeling, OWASP Top 10, manual code review of all security-critical paths

---

## 1. Executive Summary

**Overall Risk Level: MEDIUM-HIGH**

The Commune platform demonstrates solid foundational security practices — httpOnly cookies, Argon2 password hashing, JWT with short-lived access tokens, CSRF double-submit protection, RBAC with bitwise permissions, input validation via Zod schemas, security headers, and rate limiting. These represent a well-above-average security posture for a pre-production application.

However, the adversarial review identified **3 critical**, **7 high**, **8 medium**, and **6 low** severity findings that must be addressed before production deployment. The most urgent issues are:

1. **SSRF in link preview service** — server can be used to scan internal networks
2. **Channel permission override privilege escalation** — users with MANAGE_CHANNELS can grant themselves ADMINISTRATOR
3. **JWT tokens leaked in HTTP response bodies** — undermines httpOnly cookie protection
4. **Internal API key comparison vulnerable to timing attacks** — service-to-service auth bypassable
5. **User enumeration via registration/login error messages** — facilitates credential stuffing

The platform is **NOT ready for production** without addressing all critical and high findings. With focused remediation (estimated 1–2 sprint cycles), it can reach an acceptable security posture.

---

## 2. Threat Model

### 2.1 Trust Boundaries

```
┌─────────────────────────────────────────────────────────────────┐
│                        INTERNET (Untrusted)                     │
│  [Browser]  [Mobile App]  [Bot Client]  [Attacker]              │
└──────────────────────────┬──────────────────────────────────────┘
                           │ HTTPS / WSS
                           ▼
┌──────────────────────────────────────────────────────────────────┐
│  TRUST BOUNDARY 1: Edge / Load Balancer                         │
│  - TLS termination                                              │
│  - X-Forwarded-For injection point                              │
└──────────────────────────┬──────────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────────┐
│  TRUST BOUNDARY 2: Gateway (Hono/Bun)                           │
│  - CORS, CSRF, Security Headers, Auth Middleware                │
│  - JWT validation, Rate limiting                                │
│  - REST API + WebSocket upgrade                                 │
└──────┬──────────┬──────────┬──────────┬─────────────────────────┘
       │          │          │          │
       ▼          ▼          ▼          ▼
┌──────────┐ ┌────────┐ ┌────────┐ ┌────────┐
│Chat Svc  │ │Media   │ │Bots    │ │Plugins │
│(Hono)    │ │(Rust)  │ │(Hono)  │ │(Hono)  │
└────┬─────┘ └───┬────┘ └───┬────┘ └───┬────┘
     │           │          │          │
┌────▼───────────▼──────────▼──────────▼──────┐
│  TRUST BOUNDARY 3: Data Layer               │
│  PostgreSQL  |  Redis  |  MinIO (S3)        │
│  LiveKit     |                              │
└─────────────────────────────────────────────┘
```

### 2.2 Sensitive Assets

| Asset | Sensitivity | Location |
|-------|------------|----------|
| User credentials (password hashes) | CRITICAL | PostgreSQL `users.password_hash` |
| JWT signing secret | CRITICAL | Environment variable `JWT_SECRET` |
| Internal API key | CRITICAL | Environment variable `INTERNAL_API_KEY` |
| S3 credentials | HIGH | Environment variables `S3_ACCESS_KEY/SECRET_KEY` |
| LiveKit API keys | HIGH | Environment variables |
| Refresh tokens | HIGH | Redis sessions, httpOnly cookies |
| Access tokens | HIGH | httpOnly cookies, **response bodies** |
| Private message content | HIGH | PostgreSQL `messages`, `dm_messages` |
| User email addresses | MEDIUM | PostgreSQL `users.email` |
| Server membership data | MEDIUM | PostgreSQL `members` |
| Invite codes | MEDIUM | PostgreSQL `invites` |
| Audit logs | MEDIUM | PostgreSQL `audit_logs` |

### 2.3 Attacker Profiles

| Attacker | Capabilities | Goals |
|----------|-------------|-------|
| **External unauthenticated** | Network access, can register | Account takeover, data exfiltration, SSRF |
| **Authenticated non-member** | Valid JWT, no server membership | Access private servers, enumerate servers/users |
| **Authenticated member (low-priv)** | Member of server, no special roles | Privilege escalation, data exfiltration, spam |
| **Malicious moderator** | MANAGE_CHANNELS or MANAGE_ROLES | Grant self ADMINISTRATOR, access all channels |
| **Compromised account** | Stolen valid JWT | Lateral movement, data exfiltration |
| **Malicious bot operator** | Bot account + webhook | SSRF via webhooks, server resource abuse |

### 2.4 Attack Surfaces

| Surface | Entry Points | Protocols |
|---------|-------------|-----------|
| REST API | 37+ route files, ~150 endpoints | HTTPS |
| WebSocket | `/ws` endpoint, 50+ event types | WSS |
| File uploads | Server icons, channel files, avatars | HTTPS multipart |
| Link previews | User-supplied URLs in messages | Server-side HTTP fetch |
| Webhooks | Bot webhook delivery | HTTPS |
| Invite system | `/api/v1/invites/:code` | HTTPS |
| Media service | Voice/video/screen share | LiveKit/WebRTC |
| Internal API | `/api/v1/internal/*` | HTTP (service-to-service) |

### 2.5 STRIDE Analysis

| Threat | Category | Key Risks |
|--------|----------|-----------|
| **Spoofing** | Identity | JWT token theft via response body leak; X-Forwarded-For spoofing for rate limit bypass |
| **Tampering** | Data integrity | Channel permission override manipulation; role position manipulation |
| **Repudiation** | Audit gaps | Channel override changes not audit-logged; no audit trail for permission escalation |
| **Information Disclosure** | Confidentiality | User enumeration via error messages; SSRF for internal network scanning; metadata leaks via error differentiation |
| **Denial of Service** | Availability | Rate limit bypass via IP spoofing; voice channel resource exhaustion; link preview fetch abuse |
| **Elevation of Privilege** | Authorization | Channel override privilege escalation; permission grant bypass; global admin flag in JWT |

---

## 3. Vulnerability Findings

### CRITICAL Findings

#### CRIT-01: SSRF via Link Preview Service

**File:** `services/chat/src/services/link-preview-service.ts:17-31, 153-165`
**CVSS Estimate:** 8.6 (High)

The link preview service fetches user-supplied URLs server-side with inadequate SSRF protection.

**Current protection (regex-based blocklist):**
```typescript
const BLOCKED_PATTERNS = [
  /^https?:\/\/localhost/i,
  /^https?:\/\/127\./i,
  /^https?:\/\/10\./i,
  /^https?:\/\/192\.168\./i,
  /^https?:\/\/172\.(1[6-9]|2[0-9]|3[0-1])\./i,
  /^https?:\/\/0\./i,
  /^https?:\/\/\[::1\]/i,
];
```

**Bypass vectors:**

1. **Missing 169.254.x.x (cloud metadata):** `http://169.254.169.254/latest/meta-data/` bypasses all patterns. This is the AWS/GCP/Azure metadata endpoint — a classic SSRF target that can leak IAM credentials, instance identity, and network configuration.

2. **DNS rebinding:** Attacker registers `evil.com` with TTL=0 pointing to external IP. First DNS lookup passes validation. By the time `fetch()` connects, DNS returns `127.0.0.1`. The service connects to localhost.

3. **Redirect-based bypass:** `fetch()` is called with `redirect: 'follow'` (line 164). Attacker's server at `https://safe.example.com` returns `302 Location: http://127.0.0.1:6379/`. The fetch follows the redirect to Redis without re-validating.

4. **URL encoding bypass:** `http://127%2e0%2e0%2e1/` — regex tests the encoded form which doesn't match `/127\./`. `fetch()` decodes and connects to 127.0.0.1.

5. **IPv6 gaps:** Only `[::1]` is blocked. `[::ffff:127.0.0.1]` (IPv4-mapped IPv6), `[0:0:0:0:0:0:0:1]`, and `[fc00::]` (unique local) all bypass.

6. **Decimal/octal IP notation:** `http://2130706433/` (decimal for 127.0.0.1) and `http://0177.0.0.1/` (octal) bypass regex.

**Impact:** Attacker can scan internal network, access cloud metadata endpoints, interact with Redis (command injection via HTTP), read PostgreSQL error pages, and potentially exfiltrate secrets.

**Remediation:**
```typescript
import { isIP } from 'net';
import dns from 'dns/promises';

async function isSafeUrl(url: string): Promise<boolean> {
  const parsed = new URL(url);
  const hostname = parsed.hostname;

  // Resolve hostname to IP
  let ip: string;
  if (isIP(hostname)) {
    ip = hostname;
  } else {
    const result = await dns.lookup(hostname, { family: 4 });
    ip = result.address;
  }

  // Parse IP octets
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4) return false;

  // Block ALL private/reserved ranges
  if (parts[0] === 127) return false;                    // Loopback
  if (parts[0] === 10) return false;                     // RFC 1918
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
  if (parts[0] === 192 && parts[1] === 168) return false;
  if (parts[0] === 169 && parts[1] === 254) return false; // Link-local/metadata
  if (parts[0] === 0) return false;                       // Current network
  if (parts[0] >= 224) return false;                      // Multicast/reserved

  return true;
}

// Disable redirect following; validate each hop manually
const response = await fetch(url, {
  redirect: 'manual',  // Don't auto-follow
  signal: controller.signal,
});

if (response.status >= 300 && response.status < 400) {
  const location = response.headers.get('location');
  if (location && await isSafeUrl(location)) {
    // Recursively fetch with depth limit
  }
}
```

---

#### CRIT-02: Channel Permission Override Privilege Escalation

**File:** `apps/gateway/src/services/channel-override-service.ts:110-209`
**CVSS Estimate:** 8.1 (High)

A user with `MANAGE_CHANNELS` permission can set arbitrary permission overrides on any channel, including granting `ADMINISTRATOR` to their own role.

**Vulnerable code:**
```typescript
export async function setChannelOverride(
  channelId: string,
  roleId: string,
  allow: bigint,    // ← No validation against actor's own permissions
  deny: bigint,
  actorUserId: string
): Promise<OverrideResult<ChannelOverride>> {
  // ...
  // Line 130: Only checks MANAGE_CHANNELS — not whether actor has the permissions being granted
  const permCheck = await checkManageChannelsPermission(actorUserId, channel.serverId);
  // ...
  // Line 172: Inserts arbitrary allow/deny values
  await db.insert(channelPermissionOverrides).values({
    channelId, roleId, allow, deny,
  });
```

**Compare with role-service.ts (correctly protected):**
```typescript
// role-service.ts line 182-191 — CORRECT pattern
const requestedPerms = data.permissions ?? 0n;
if (!hasPermission(userPerms, requestedPerms)) {
  return { error: { code: 'CANNOT_GRANT_PERMISSIONS' } };
}
```

**Attack scenario:**
1. Attacker has `MANAGE_CHANNELS` permission (moderator-level)
2. Attacker calls `PUT /api/v1/channels/:channelId/overrides/:roleId` with `allow: "4294967295"` (all permission bits set, including ADMINISTRATOR)
3. Attacker sets this override on their own role
4. Attacker now has ADMINISTRATOR in that channel, which bypasses all further permission checks
5. ADMINISTRATOR is checked via `(basePermissions & Permissions.ADMINISTRATOR) !== 0n` which returns the base permissions — so the escalation is channel-scoped but still grants full control

**Additionally:** No audit logging exists for channel override changes (unlike role changes which are logged). This means the escalation leaves no trace.

**Remediation:**
```typescript
// Add after permCheck (line 130):
const { permissions: actorPerms } = permCheck.value;
// Actor cannot grant permissions they don't have
if ((allow & ~actorPerms) !== 0n) {
  return {
    ok: false,
    error: {
      code: 'PERMISSION_DENIED',
      message: 'Cannot grant permissions you do not have',
    },
  };
}

// Add audit logging
await createAuditLog(channel.serverId, actorUserId, 'CHANNEL_OVERRIDE_SET', {
  targetType: 'channel',
  targetId: channelId,
  metadata: { roleId, allow: allow.toString(), deny: deny.toString() },
});
```

---

#### CRIT-03: JWT Tokens Returned in HTTP Response Bodies

**File:** `apps/gateway/src/routes/auth-routes.ts:141-146, 229-236, 280-284`
**CVSS Estimate:** 7.5 (High)

Access and refresh tokens are returned in JSON response bodies alongside httpOnly cookies, completely undermining the protection that httpOnly cookies provide.

**Vulnerable code (login endpoint):**
```typescript
// auth-routes.ts line 229-236
return c.json({
  user,
  expiresIn: tokens.expiresIn,
  // Include tokens for backward compatibility during migration
  // TODO: Remove tokens from response after frontend migration complete
  tokens,  // ← Contains accessToken AND refreshToken in plaintext
});
```

This pattern repeats in:
- `POST /api/v1/auth/login` (line 232-235)
- `POST /api/v1/auth/verify-email` (line 141-146)
- `POST /api/v1/auth/refresh` (line 280-283)

**Impact:** Any XSS vulnerability anywhere in the application can steal both access and refresh tokens by reading the response body of auth endpoints. This transforms any XSS from "session riding" (limited by httpOnly cookies) to "full account takeover" (attacker gets long-lived refresh token).

**Remediation:**
Remove `tokens` from all response bodies immediately. The frontend should read tokens from httpOnly cookies exclusively (which it appears to already support via cookie-based auth).

```typescript
return c.json({
  user,
  expiresIn: tokens.expiresIn,
  // Tokens are in httpOnly cookies - do NOT include in response body
});
```

---

### HIGH Findings

#### HIGH-01: Internal API Key Timing-Vulnerable Comparison

**File:** `apps/gateway/src/routes/internal-routes.ts:36`
**CVSS Estimate:** 7.4

```typescript
if (!apiKey || apiKey !== INTERNAL_API_KEY) {
```

The `!==` operator performs byte-by-byte comparison and returns on first mismatch. An attacker on the same network (or with precise timing) can extract the API key character by character.

**Remediation:**
```typescript
import { timingSafeEqual } from 'crypto';

if (!apiKey || !timingSafeEqual(
  Buffer.from(apiKey),
  Buffer.from(INTERNAL_API_KEY)
)) {
```

---

#### HIGH-02: User Enumeration via Registration and Login Errors

**File:** `apps/gateway/src/routes/auth-routes.ts:96-99, 207-215`

**Registration leaks existing users:**
```typescript
if (code === "EMAIL_EXISTS" || code === "USERNAME_EXISTS") {
  return c.json({ code, message }, 400);
}
```

**Login leaks valid emails:**
```typescript
if (code === "INVALID_CREDENTIALS") { return c.json(..., 401); }
if (code === "EMAIL_NOT_VERIFIED") { return c.json(..., 403); }
```

Different error codes and HTTP status codes allow attackers to:
1. Enumerate valid email addresses via registration
2. Enumerate verified vs. unverified accounts via login
3. Build targeted credential-stuffing lists

**Remediation:** Return identical error responses:
```typescript
// Registration: always return 201 with generic message
return c.json({ message: "If this email is available, a verification email has been sent." }, 201);

// Login: always return 401 for any failure
return c.json({ code: "INVALID_CREDENTIALS", message: "Invalid email or password" }, 401);
```

---

#### HIGH-03: CSRF Token Comparison Timing Leak

**File:** `apps/gateway/src/middleware/csrf-middleware.ts:70-78`

```typescript
if (cookieToken.length !== headerToken.length) {
  return c.json({ code: "CSRF_TOKEN_MISMATCH" }, 403);
}
```

The length check returns early before the constant-time comparison loop. Since CSRF tokens are 64 hex characters (`randomBytes(32).toString("hex")`), an attacker who knows the expected length can skip length-based enumeration. However, the early return on length mismatch is still a timing oracle that reveals whether the attacker's token length matches.

**Remediation:**
```typescript
import { timingSafeEqual } from 'crypto';

const a = Buffer.from(cookieToken || '');
const b = Buffer.from(headerToken || '');
if (a.length !== b.length || !timingSafeEqual(a, b)) {
  return c.json({ code: "CSRF_TOKEN_MISMATCH" }, 403);
}
```

Note: Use `timingSafeEqual` which handles length checks internally with constant-time behavior.

---

#### HIGH-04: Rate Limiting TOCTOU Race Condition

**File:** `apps/gateway/src/lib/redis.ts` (rate limiting implementation)

The rate limiter uses separate `INCR` and `EXPIRE` commands:

```typescript
const count = await redis.incr(key);
if (count === 1) {
  await redis.expire(key, config.windowSeconds);
}
```

**Race condition:** If the process crashes between `INCR` and `EXPIRE`, the key persists forever with no TTL, permanently blocking that identifier. Multiple concurrent requests can also result in `count > 1` on first access, skipping the `EXPIRE` call entirely.

**Remediation:** Use a Lua script for atomic increment-with-TTL:
```lua
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
```

---

#### HIGH-05: X-Forwarded-For Spoofing for Rate Limit Bypass

**File:** `apps/gateway/src/routes/auth-routes.ts:53-68`

```typescript
function getClientIp(c): string {
  const forwardedFor = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor && isValidIp(forwardedFor)) {
    return forwardedFor;
  }
  // ...
  return "unknown";
}
```

Without a trusted proxy configuration, any client can set `X-Forwarded-For: 1.2.3.4` to appear as a different IP on every request, completely bypassing IP-based rate limiting. The "unknown" fallback when no valid IP is found means all rate-limited users behind the same condition share a single bucket.

**Remediation:**
- Configure a trusted proxy list and only trust X-Forwarded-For from those IPs
- If behind a single reverse proxy, use `X-Real-IP` set by the proxy
- Add a secondary user-based rate limit (by `userId` from JWT) for authenticated endpoints

---

#### HIGH-06: Invite Code Generation TOCTOU

**File:** `apps/gateway/src/lib/invite-codes.ts:15-30`

```typescript
export async function generateUniqueInviteCode(): Promise<string> {
  for (let i = 0; i < MAX_RETRIES; i++) {
    const code = nanoid(INVITE_CODE_LENGTH);
    const existing = await db.query.invites.findFirst({
      where: eq(invites.code, code),
    });
    if (!existing) {
      return code;  // ← Code is returned but not yet inserted!
    }
  }
  throw new Error('Failed to generate unique invite code after retries');
}
```

Between the uniqueness check and the actual `INSERT` in `createInvite()`, a concurrent request can generate the same code. With 8-character nanoid (62^8 ≈ 2.18 × 10^14 space), collision probability is extremely low, but the pattern is incorrect.

**Remediation:** Use `INSERT ... ON CONFLICT` or generate the code inline with the insert:
```typescript
const code = nanoid(INVITE_CODE_LENGTH);
await db.insert(invites).values({ serverId, code, ... })
  .onConflictDoNothing(); // Retry on conflict
```

---

#### HIGH-07: No Suspension Check on Active Sessions

**File:** `apps/gateway/src/middleware/auth-middleware.ts:14-69`

When an admin suspends a user, existing JWT access tokens remain valid for up to 15 minutes (until expiry). The auth middleware only verifies token validity and type — it does not check if the user is suspended.

```typescript
export async function authMiddleware(c: Context, next: Next) {
  // ...
  const result = await verifyToken(token);
  if (!result.ok) { return 401; }
  if (result.value.type !== 'access') { return 401; }
  c.set('userId', result.value.userId);
  // ← No suspension check here
  await next();
}
```

**Impact:** A suspended user continues to have full access for up to 15 minutes. For severe incidents (compromised account, active attacker), this is too long.

**Remediation:**
- Add a Redis-based suspension check in auth middleware (fast, cache-friendly)
- Or: Implement a JWT revocation list in Redis
- Or: Reduce access token lifetime to 5 minutes for faster revocation

---

### MEDIUM Findings

#### MED-01: Missing Audit Logging for Permission-Critical Operations

Channel override create/update/delete operations (`channel-override-service.ts`) have no audit logging. Compare with `role-service.ts` which correctly logs all changes via `createAuditLog()`. This means privilege escalation via CRIT-02 would leave no audit trail.

**Remediation:** Add `createAuditLog()` calls to `setChannelOverride()` and `deleteChannelOverride()`.

---

#### MED-02: Invite Details Endpoint Leaks Server Metadata Without Auth

**File:** `apps/gateway/src/routes/invite-routes.ts:14`

```typescript
// GET /api/v1/invites/:code - Get invite details (no auth required)
inviteRoutes.get("/:code", async (c) => {
```

An unauthenticated user with a valid invite code can view server name, icon, description, and member count. While this is useful for invite previews, it also means:
- Leaked invite codes expose server metadata
- Combined with brute-forcing (8-char codes), server enumeration is theoretically possible

**Remediation:** This is an acceptable design tradeoff for UX, but increase invite code length to 12+ characters and add rate limiting to this endpoint.

---

#### MED-03: File Upload Content-Type Trusted from Client

**File:** `apps/gateway/src/lib/s3.ts:99, 54-72`

File type validation uses `file.type` which is the MIME type reported by the client. A malicious client can upload an executable with `Content-Type: image/png`.

```typescript
if (!ALLOWED_ICON_TYPES.includes(file.type)) { // ← Client-controlled
```

**Remediation:**
- Validate file magic bytes (first few bytes) against expected MIME type
- Use a library like `file-type` to detect actual content type
- Re-encode images using Sharp (already a dependency) to strip embedded payloads

---

#### MED-04: WebSocket Has No Per-Message Rate Limiting

**File:** `apps/gateway/src/ws/websocket-handler.ts:229-797`

The WebSocket handler processes all incoming messages without rate limiting. A malicious client can flood the server with messages, typing events, or voice state updates. The only protection is the 256KB message size limit.

**Remediation:**
```typescript
// Add per-user rate limiting
const userMessageCounts = new Map<string, { count: number; resetAt: number }>();
const WS_RATE_LIMIT = 120; // messages per minute

// In message handler:
const now = Date.now();
const bucket = userMessageCounts.get(userId);
if (bucket && bucket.resetAt > now && bucket.count >= WS_RATE_LIMIT) {
  ws.send(JSON.stringify({ type: "error", code: "RATE_LIMITED" }));
  return;
}
```

---

#### MED-05: CORS Allows Null Origin

**File:** `apps/gateway/src/index.ts:57-63`

```typescript
origin: (origin) => {
  if (!origin) return null;  // ← Allows requests with no Origin header
  if (ALLOWED_ORIGINS.includes(origin)) return origin;
  return null;
},
```

Requests without an `Origin` header (e.g., from `curl`, server-side scripts, or some mobile frameworks) bypass CORS entirely. While CORS is a browser-enforced mechanism, returning `null` for missing origins means the response includes no `Access-Control-Allow-Origin` header, which is correct. However, this should be explicitly documented as intentional.

---

#### MED-06: Components Field Bypasses Zod Validation

**File:** `apps/gateway/src/routes/message-routes.ts:62-64`

```typescript
const { content, fileIds, nonce } = c.req.valid("json");
// GenUI: Extract optional components (not in zod schema, read from raw body)
const body = await c.req.json();
const components = body.components;  // ← Unvalidated!
```

The `components` field is extracted from the raw body, bypassing Zod schema validation. This allows arbitrary JSON to be stored in the database and broadcast to all clients via WebSocket.

**Impact:** Stored XSS if components are rendered unsafely; JSON injection; oversized payloads.

**Remediation:** Add `components` to the Zod schema with proper validation, or validate via the existing `component-validation.ts` utility before passing to the service.

---

#### MED-07: Permission Override Allows Allow to Override Deny

**File:** `apps/gateway/src/lib/permissions.ts:348-349`

```typescript
const effectivePermissions = (basePermissions & ~combinedDeny) | combinedAllow;
```

The formula applies deny first, then allow. This means if a permission is both denied and allowed across different role overrides, **allow wins**. In Discord's model, deny takes precedence for the same permission bit.

**Scenario:** Role A denies SEND_MESSAGES. Role B allows SEND_MESSAGES. User has both roles. Result: SEND_MESSAGES is allowed (deny is masked, then allow is applied).

**Remediation:** Change to: deny takes precedence when both are set:
```typescript
const effectivePermissions = (basePermissions & ~combinedDeny) | (combinedAllow & ~combinedDeny);
```

---

#### MED-08: No Server Creation Rate Limit

**File:** `apps/gateway/src/routes/server-routes.ts:47`

The server creation endpoint has no rate limiting. An attacker could create thousands of servers, each with associated roles, categories, and channels, consuming significant database resources.

**Remediation:** Add rate limiting (e.g., 5 servers per hour per user).

---

### LOW Findings

#### LOW-01: Development Secrets in Non-Production Mode

**Files:** `apps/gateway/src/lib/jwt.ts:16`, `apps/gateway/src/lib/s3.ts:24-25`, `apps/gateway/src/routes/internal-routes.ts:24`

Development fallback secrets are hardcoded:
- JWT: `"development-secret-do-not-use-in-production"`
- S3: `"commune"` / `"commune123"`
- Internal API: `"development-internal-key"`

While these only activate in non-production, they could leak into staging environments or misconfigured deployments.

**Remediation:** Require all secrets to be set via environment variables in all environments. Generate unique dev secrets automatically.

---

#### LOW-02: Error Messages Leak Stack Traces in Development

**File:** `apps/gateway/src/index.ts:81-93`

```typescript
message: process.env.NODE_ENV === "production"
  ? "An internal error occurred"
  : err.message,
```

Correct for production, but ensure `NODE_ENV` is always set in production deployments.

---

#### LOW-03: S3 Bucket Public URL Construction

**File:** `apps/gateway/src/lib/s3.ts:122`

```typescript
const url = `${PUBLIC_URL}/${AVATARS_BUCKET}/${key}`;
```

File URLs are constructed by concatenation. If `PUBLIC_URL` or bucket name contains user-controlled content, path traversal is possible. Currently safe since these are environment variables, but fragile.

---

#### LOW-04: Cookie Parsing Doesn't Handle Encoded Values Robustly

**File:** `apps/gateway/src/lib/cookies.ts:132`

```typescript
cookies[trimmedName] = decodeURIComponent(value);
```

`decodeURIComponent` can throw on malformed input (e.g., `%ZZ`). This could crash the middleware.

**Remediation:** Wrap in try-catch:
```typescript
try {
  cookies[trimmedName] = decodeURIComponent(value);
} catch {
  cookies[trimmedName] = value;
}
```

---

#### LOW-05: Invite Codes Are 8 Characters

**File:** `apps/gateway/src/lib/invite-codes.ts:8`

8-character nanoid provides ~47 bits of entropy. While sufficient against online brute force with rate limiting, increasing to 12 characters (~71 bits) provides much stronger margin.

---

#### LOW-06: No Domain Validation on Server Icon URLs After Upload

After a server icon is uploaded to S3 and the URL is stored, there's no validation that the stored URL points to the expected S3 bucket. If S3 configuration changes, old URLs could point to unexpected locations.

---

## 4. Server Privacy Model Assessment

| Question | Status | Details |
|----------|--------|---------|
| Can a user enumerate server IDs? | **SAFE** | UUIDs (`uuid.defaultRandom()`) are not sequential. No list-all-servers endpoint for non-admins. |
| Can a non-member query server metadata? | **PARTIAL** | `getServerDetails()` checks membership. But `getInviteDetails()` exposes server name/icon/description to anyone with invite code. |
| Can a non-member join voice/video channels? | **SAFE** | `joinVoiceChannel()` checks membership and `CONNECT` permission via `getChannelPermissions()`. |
| Are invite tokens brute-forceable? | **LOW RISK** | 8-char nanoid = ~47 bits entropy. Rate limiting exists but no specific limit on invite lookups. Increase to 12 chars. |
| Are invite links time-bound and single-use? | **CONFIGURABLE** | `expiresIn` and `maxUses` are optional. Invites can be created with no expiry and unlimited uses. |
| Are server IDs predictable? | **SAFE** | UUIDv4 (random), not sequential. |

---

## 5. Exploit Scenarios

### Exploit 1: SSRF to Cloud Metadata Credential Theft

```
Attack Path:
1. Attacker joins a server as a regular member
2. Attacker sends message: "Check out http://169.254.169.254/latest/meta-data/iam/security-credentials/"
3. Link preview service fetches URL (not blocked by BLOCKED_PATTERNS)
4. AWS returns IAM role name
5. Attacker sends: "http://169.254.169.254/latest/meta-data/iam/security-credentials/[role-name]"
6. Link preview fetches and caches AWS access key, secret key, and session token
7. Preview data stored in Redis and returned to attacker in message's linkPreviews field
8. Attacker uses credentials to access S3 buckets, databases, or other AWS services

Impact: Full cloud infrastructure compromise
Mitigation: CRIT-01 remediation (block 169.254.x.x, DNS resolution validation)
```

### Exploit 2: Moderator to Admin Escalation via Channel Overrides

```
Attack Path:
1. User "Mallory" is given Moderator role with MANAGE_CHANNELS permission
2. Mallory creates a new channel or finds existing channel
3. Mallory calls: PUT /api/v1/channels/{channelId}/overrides/{moderatorRoleId}
   Body: { "allow": "4294967295", "deny": "0" }
   (4294967295 = all permission bits including ADMINISTRATOR)
4. Service only checks MANAGE_CHANNELS — allows the override
5. Mallory's effective permissions in that channel now include ADMINISTRATOR
6. With ADMINISTRATOR, Mallory can manage ALL roles, delete channels, ban users
7. No audit log entry is created for the override change

Impact: Full server takeover by any moderator
Mitigation: CRIT-02 remediation (validate actor has permissions being granted)
```

### Exploit 3: Account Takeover via XSS + Token Exfiltration

```
Attack Path:
1. Attacker finds XSS vector (e.g., via unvalidated components field in MED-06)
2. XSS payload calls: fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' })
3. Response body contains: { tokens: { accessToken: "...", refreshToken: "..." } }
4. XSS exfiltrates both tokens to attacker's server
5. Attacker uses refresh token to generate new access tokens for 7 days
6. Victim's password change does NOT invalidate the refresh token (no revocation mechanism)
7. Attacker maintains persistent access until refresh token expires

Impact: Complete account takeover with 7-day persistence
Mitigation: CRIT-03 (remove tokens from body), implement refresh token rotation/revocation
```

### Exploit 4: Distributed Rate Limit Bypass for Credential Stuffing

```
Attack Path:
1. Attacker has list of email/password pairs from breach database
2. Attacker sends login attempts with spoofed X-Forwarded-For headers:
   X-Forwarded-For: 1.1.1.1 → attempt 1
   X-Forwarded-For: 1.1.1.2 → attempt 2
   X-Forwarded-For: 1.1.1.3 → attempt 3
   (each IP gets its own rate limit bucket)
3. Rate limit per IP is ~10 attempts per window
4. With ~16 million IPs in a /8 block, attacker gets 160M attempts per window
5. Registration error codes confirm which emails exist (HIGH-02)
6. Attacker targets confirmed emails for credential stuffing
7. Successful logins return tokens in response body

Impact: Mass credential stuffing at scale
Mitigation: HIGH-05 (trusted proxy), HIGH-02 (generic errors), add account-based rate limiting
```

### Exploit 5: Internal Network Scanning via DNS Rebinding + Link Preview

```
Attack Path:
1. Attacker sets up DNS for evil.com:
   - First query: returns 93.184.216.34 (external IP)
   - Second query (1ms later): returns 10.0.0.1 (internal)
2. Attacker sends message: "http://evil.com:6379/"
3. Link preview service:
   a. Calls isSafeUrl("http://evil.com:6379/") → DNS resolves to 93.184.216.34 → PASS
   b. Actually, isSafeUrl() only checks regex patterns, not DNS at all → PASS
   c. fetch("http://evil.com:6379/") → DNS now resolves to 10.0.0.1
   d. Connects to internal Redis on port 6379
4. Redis responds with error (not HTTP), but attacker confirms internal service exists
5. Attacker iterates through ports and IPs to map internal network
6. With Redis specifically: HTTP-like commands can be injected via URL path

Impact: Internal network reconnaissance, potential Redis command injection
Mitigation: CRIT-01 (DNS resolution before fetch, re-check resolved IP)
```

---

## 6. Production Readiness Verdict

### **VERDICT: NOT READY — Conditional pass after critical remediation**

| Category | Grade | Notes |
|----------|-------|-------|
| Authentication | B+ | Solid JWT + httpOnly cookies, but tokens in response body is critical |
| Authorization | C+ | Good RBAC model, but channel override escalation is critical |
| Input Validation | B | Zod schemas on most routes, but components field bypass exists |
| SSRF Protection | D | Link preview service has multiple bypass vectors |
| Rate Limiting | C | Present but bypassable via IP spoofing and has race conditions |
| Session Management | B | Short-lived tokens, refresh rotation, but no revocation mechanism |
| Cryptographic Safety | B- | Argon2, proper JWT, but timing-unsafe comparisons in multiple places |
| Audit & Logging | B- | Good coverage except channel overrides — critical gap |
| Security Headers | A- | Comprehensive OWASP headers, proper CSP, HSTS |
| Data Protection | B | UUIDs, soft deletes, but plaintext sessions in Redis |
| WebSocket Security | B | Auth on upgrade, message validation, size limits, but no WS rate limiting |
| File Security | B- | Type validation, size limits, but client-trusted Content-Type |

---

## 7. Remediation Roadmap

### Phase 1: Must Fix Before Production (Critical) — Week 1

| ID | Finding | Effort | Owner |
|----|---------|--------|-------|
| CRIT-01 | SSRF in link preview — DNS resolution, block metadata IPs, disable redirect follow | 4h | Backend |
| CRIT-02 | Channel override privilege escalation — validate actor permissions | 2h | Backend |
| CRIT-03 | Remove JWT tokens from response bodies | 1h | Backend + Frontend |
| HIGH-01 | Internal API key timing-safe comparison | 30m | Backend |
| HIGH-02 | Generic error messages for registration/login | 1h | Backend |
| HIGH-07 | Add suspension check in auth middleware | 2h | Backend |

### Phase 2: High Risk — Week 2

| ID | Finding | Effort | Owner |
|----|---------|--------|-------|
| HIGH-03 | Use `crypto.timingSafeEqual()` for CSRF validation | 30m | Backend |
| HIGH-04 | Atomic rate limiting via Redis Lua script | 2h | Backend |
| HIGH-05 | Trusted proxy configuration for X-Forwarded-For | 2h | DevOps |
| HIGH-06 | Atomic invite code generation | 1h | Backend |
| MED-01 | Audit logging for channel overrides | 2h | Backend |
| MED-06 | Validate components field via Zod schema | 2h | Backend |

### Phase 3: Medium Risk — Week 3-4

| ID | Finding | Effort | Owner |
|----|---------|--------|-------|
| MED-03 | File upload magic byte validation | 3h | Backend |
| MED-04 | WebSocket per-message rate limiting | 3h | Backend |
| MED-07 | Fix allow/deny precedence in permission overrides | 1h | Backend |
| MED-08 | Server creation rate limiting | 1h | Backend |
| MED-02 | Rate limit invite preview endpoint, increase code length | 1h | Backend |

### Phase 4: Defense-in-Depth — Sprint 3+

| ID | Finding | Effort | Owner |
|----|---------|--------|-------|
| LOW-01 | Remove hardcoded development secrets | 2h | DevOps |
| LOW-04 | Robust cookie parsing with try-catch | 30m | Backend |
| LOW-05 | Increase invite code length to 12 chars | 30m | Backend |
| — | Implement refresh token rotation | 4h | Backend |
| — | Add JWT revocation list in Redis | 4h | Backend |
| — | Encrypt sensitive data in Redis sessions | 3h | Backend |
| — | Add request signing for service-to-service calls | 8h | Backend |
| — | Implement Content-Security-Policy for web app | 4h | Frontend |
| — | Add security event monitoring/alerting | 8h | DevOps |

---

## 8. Secure Architecture Recommendations

### 8.1 API Design
- Adopt the **principle of least information** — all error responses for auth/authz should be identical
- Use **request-scoped permission caching** — compute permissions once per request and pass through context
- Add **request IDs** to all responses for correlation with audit logs

### 8.2 Middleware Controls
- Add **trusted proxy middleware** — only trust X-Forwarded-For from known proxy IPs
- Add **request body size limits** per-endpoint (not just global)
- Add **user suspension check** to auth middleware with Redis cache (5-minute TTL)

### 8.3 Permission Validation Pattern
```
For any operation that grants permissions:
1. Check actor has the required management permission (e.g., MANAGE_ROLES)
2. Check actor's role position is higher than target role
3. Check actor has ALL permissions being granted (cannot grant what you don't have)
4. Log the operation to audit log with before/after state
```

### 8.4 WebSocket Authorization
- Add per-message rate limiting (120 messages/minute/user)
- Implement **channel-level authorization** for each event (don't trust connection-level auth alone)
- Add periodic re-authentication (every 5 minutes, verify token not revoked)

### 8.5 Media Session Hardening
- LiveKit tokens should have **minimal TTL** (5 minutes)
- Re-verify permissions on each token renewal
- Log all voice/video session joins to audit log

### 8.6 Logging and Audit Design
- All permission changes (role create/update/delete, channel overrides) → audit log
- All admin actions → audit log with IP address
- Failed auth attempts → security event log
- Rate limit hits → security monitoring

### 8.7 Monitoring Recommendations
- Alert on: >100 failed logins from same IP in 5 minutes
- Alert on: >10 invite code lookups from same IP in 1 minute
- Alert on: any ADMINISTRATOR permission granted via channel override
- Alert on: internal API key auth failures
- Alert on: link preview fetches to private IP ranges (should be zero)

### 8.8 Rate Limiting Strategy
```
Endpoint                    | Limit              | Key
--------------------------- | ------------------ | ---
POST /auth/register         | 5/hour             | IP
POST /auth/login            | 10/15min           | IP + email
POST /auth/refresh          | 30/hour            | userId
POST /servers               | 5/hour             | userId
POST /invites/:code/join    | 10/hour            | userId
GET /invites/:code          | 20/hour            | IP
POST /channels/:id/messages | 30/min             | userId + channelId
WebSocket messages          | 120/min            | userId
```

### 8.9 Secrets Management
- Use a secrets manager (Vault, AWS Secrets Manager) — not environment variables in production
- Rotate JWT_SECRET periodically with dual-key support
- Internal API keys should be rotated quarterly
- S3 credentials should use IAM roles, not static keys

### 8.10 Invite System Hardening
- Increase code length to 12 characters (62^12 ≈ 10^21 possibilities)
- Default to 7-day expiry and 25-use limit (instead of unlimited)
- Log invite usage for abuse detection
- Rate limit invite creation per user (10/hour)

### 8.11 Zero-Trust Improvements
- Service-to-service calls should use mutual TLS or signed requests (not just shared API key)
- Each service should validate user authorization independently (not trust gateway assertions)
- Database connections should use per-service credentials with minimal privileges
- Redis should require authentication and use TLS in production

---

*End of Security Review*
