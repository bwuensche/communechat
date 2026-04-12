# Feature: User Authentication

**ID**: F001 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

> **Note**: This spec covers both F001a (Auth Backend) and F001b (Auth Frontend) from BACKLOG.md. The implementation was done in tandem as the frontend and backend are tightly coupled.

## What

Users can create accounts, log in with email/password, and maintain authenticated sessions. The system issues JWT tokens with automatic refresh.

## Why

Authentication is the foundation for all user-specific features. Users need secure, persistent sessions to access their servers and messages.

## Acceptance Criteria

- [x] Users can register with email, username, and password
- [x] Email addresses must be unique and valid format
- [x] Usernames must be unique, 3-32 characters, alphanumeric + underscores
- [x] Passwords must be at least 8 characters
- [x] Passwords are hashed with argon2id before storage
- [x] Registration sends verification email (users must verify before login)
- [x] Users can verify email via link with token
- [x] Users can resend verification email if needed
- [x] Users can log in with email and password (after verification)
- [x] Login returns access token (15 min) and refresh token (7 days)
- [x] Access tokens are JWTs with user ID and permissions
- [x] Refresh tokens can be used to get new access tokens
- [x] Refresh tokens are invalidated on logout
- [x] Invalid/expired tokens return 401 Unauthorized
- [x] Rate limiting: 5 failed login attempts per 15 minutes

## Technical Approach

### Components Affected

| Component    | Change | Details                             |
| ------------ | ------ | ----------------------------------- |
| packages/db  | New    | User schema, migration              |
| apps/gateway | New    | Auth routes, middleware             |
| apps/web     | New    | Login/register forms, token storage |

### Interface Contract

```typescript
// POST /api/v1/auth/register
interface RegisterRequest {
  email: string;
  username: string;
  password: string;
}
interface RegisterResponse {
  message: string; // "Verification email sent. Please check your inbox."
}

// POST /api/v1/auth/verify-email
interface VerifyEmailRequest {
  token: string; // 64-char verification token from email
}
interface VerifyEmailResponse {
  user: User;
  tokens: TokenPair;
}

// POST /api/v1/auth/resend-verification
interface ResendVerificationRequest {
  email: string;
}
interface ResendVerificationResponse {
  message: string;
}

// POST /api/v1/auth/login
interface LoginRequest {
  email: string;
  password: string;
}
interface LoginResponse {
  user: User;
  tokens: TokenPair;
}

// POST /api/v1/auth/refresh
interface RefreshRequest {
  refreshToken: string;
}
interface RefreshResponse {
  tokens: TokenPair;
}

// POST /api/v1/auth/logout
// Requires: Authorization header
interface LogoutResponse {
  success: boolean;
}

// Error responses
interface AuthError {
  code:
    | "INVALID_CREDENTIALS"
    | "EMAIL_EXISTS"
    | "USERNAME_EXISTS"
    | "RATE_LIMITED"
    | "EMAIL_NOT_VERIFIED"
    | "VERIFICATION_TOKEN_INVALID";
  message: string;
}
```

### Security Architecture

**Double-Hash Password Security** (ADR-006)

The authentication system implements defense-in-depth password protection using a two-layer hashing approach:

#### Flow

1. **Client-side**: User enters password → Client hashes with SHA-256 via Web Crypto API → Produces 64-character hex hash
2. **Transmission**: SHA-256 hash sent to server (not plaintext password)
3. **Server-side**: Server receives SHA-256 hash → Hashes again with Argon2id → Stores double-hash in database
4. **Storage**: Database contains `Argon2id(SHA256(plaintext_password))`

#### Security Benefits

- **Passwords never transmitted in plaintext** - Even without HTTPS or with SSL offloading
- **Server logs safe** - Request logs contain SHA-256 hashes, not plaintext passwords
- **Defense-in-depth** - Two independent security layers protect passwords
- **Rainbow table resistant** - Argon2id with strong parameters (64 MB memory, 3 iterations)
- **Replay attack prevention** - Client hash alone cannot authenticate without server-side Argon2id

#### Implementation Details

**Client-side** (apps/web/src/lib/crypto.ts):

```typescript
// Hash password with SHA-256 before sending
const passwordHash = await hashPassword(password); // Returns 64 hex chars
// Send: { email, password: passwordHash }
```

**Server-side** (apps/gateway/src/lib/password.ts):

```typescript
// Receive SHA-256 hash (64 hex chars)
// Hash again with Argon2id before storage
const finalHash = await argon2.hash(clientHash, {
  type: argon2.argon2id,
  memoryCost: 65536, // 64 MB
  timeCost: 3,
  parallelism: 4,
});
// Store: finalHash in password_hash column
```

**Validation**:

- Client validates plaintext: minimum 8 characters
- Server validates hash format: exactly 64 hex characters matching `/^[a-f0-9]{64}$/`

**Future Password Features**:
Any password reset, change, or update features MUST follow the same double-hash approach. The client always hashes with SHA-256 before sending, and the server always hashes the client hash with Argon2id.

See [ADR-006](../adr/006-client-side-password-hashing.md) for full security architecture and rationale.

### Data Changes

```sql
-- Migration: 0001_create_users.ts

CREATE TABLE users (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email              VARCHAR(255) UNIQUE NOT NULL,
  username           VARCHAR(32) UNIQUE NOT NULL,
  display_name       VARCHAR(64),
  password_hash      VARCHAR(255) NOT NULL,
  avatar_url         TEXT,
  status             VARCHAR(20) DEFAULT 'offline',
  email_verified     BOOLEAN DEFAULT FALSE,
  verification_token VARCHAR(64),
  created_at         TIMESTAMP DEFAULT NOW(),
  updated_at         TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_username ON users(username);
CREATE INDEX idx_users_verification_token ON users(verification_token);
```

Redis keys:

```
session:{refreshToken} → { userId, deviceId, createdAt } (TTL: 7 days)
ratelimit:{ip}:login → counter (TTL: 15 min)
```

## Test Cases

| Scenario                    | Given                         | When                           | Then                            |
| --------------------------- | ----------------------------- | ------------------------------ | ------------------------------- |
| Register success            | Valid email/username/password | POST /auth/register            | 201, message                    |
| Register duplicate email    | Email exists                  | POST /auth/register            | 400, EMAIL_EXISTS               |
| Register duplicate username | Username exists               | POST /auth/register            | 400, USERNAME_EXISTS            |
| Register weak password      | Password < 8 chars            | POST /auth/register            | 400, validation error           |
| Verify email success        | Valid token                   | POST /auth/verify-email        | 200, user + tokens              |
| Verify email invalid        | Invalid/expired token         | POST /auth/verify-email        | 400, VERIFICATION_TOKEN_INVALID |
| Resend verification         | Valid email                   | POST /auth/resend-verification | 200, message                    |
| Login unverified email      | Email not verified            | POST /auth/login               | 403, EMAIL_NOT_VERIFIED         |
| Login success               | Valid credentials, verified   | POST /auth/login               | 200, user + tokens              |
| Login invalid password      | Wrong password                | POST /auth/login               | 401, INVALID_CREDENTIALS        |
| Login unknown email         | Email not found               | POST /auth/login               | 401, INVALID_CREDENTIALS        |
| Login rate limited          | 5 failed attempts             | POST /auth/login               | 429, RATE_LIMITED               |
| Refresh success             | Valid refresh token           | POST /auth/refresh             | 200, new tokens                 |
| Refresh expired             | Expired refresh token         | POST /auth/refresh             | 401, token expired              |
| Logout success              | Valid access token            | POST /auth/logout              | 200, refresh invalidated        |
| Protected route             | No token                      | GET /api/servers               | 401                             |
| Protected route             | Invalid token                 | GET /api/servers               | 401                             |
| Protected route             | Valid token                   | GET /api/servers               | 200                             |

## Dependencies

- **Requires**: None (first feature)
- **Blocks**: F002 (Servers), F008 (Presence)

## Related Documentation

- [Zustand Stores Concept](../concepts/zustand-stores.md) - Frontend state management patterns
- [Result Types Concept](../concepts/result-types.md) - Error handling patterns

## Implementation Notes

**Email Verification**: Implemented - users must verify email before login. Verification emails are sent on registration with a 64-character token. In development, emails are logged to console.

**Frontend Routes**:

- `/register` - Registration form
- `/login` - Login form
- `/verify-email?token=...` - Email verification page (auto-logs in on success)

## ADR References

- [ADR-006: Client-Side Password Hashing](../adr/006-client-side-password-hashing.md) — argon2id hashing in browser before transmission

## Open Questions

- [ ] Should we support OAuth providers (Google, GitHub) in MVP?
- [ ] Should passwords have complexity requirements beyond length?
- [ ] Should verification tokens expire after 24 hours?
