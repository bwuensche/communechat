# Feature: User Authentication

**ID**: F001 | **Status**: 📋 Ready | **Priority**: P0 | **Size**: M

## What

Users can create accounts, log in with email/password, and maintain authenticated sessions. The system issues JWT tokens with automatic refresh.

## Why

Authentication is the foundation for all user-specific features. Users need secure, persistent sessions to access their servers and messages.

## Acceptance Criteria

- [ ] Users can register with email, username, and password
- [ ] Email addresses must be unique and valid format
- [ ] Usernames must be unique, 3-32 characters, alphanumeric + underscores
- [ ] Passwords must be at least 8 characters
- [ ] Passwords are hashed with argon2id before storage
- [ ] Users can log in with email and password
- [ ] Login returns access token (15 min) and refresh token (7 days)
- [ ] Access tokens are JWTs with user ID and permissions
- [ ] Refresh tokens can be used to get new access tokens
- [ ] Refresh tokens are invalidated on logout
- [ ] Invalid/expired tokens return 401 Unauthorized
- [ ] Rate limiting: 5 failed login attempts per 15 minutes

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| packages/db | New | User schema, migration |
| apps/gateway | New | Auth routes, middleware |
| apps/web | New | Login/register forms, token storage |

### Interface Contract

```typescript
// POST /api/v1/auth/register
interface RegisterRequest {
  email: string;
  username: string;
  password: string;
}
interface RegisterResponse {
  user: {
    id: string;
    email: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    createdAt: string;
  };
  tokens: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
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
  code: 'INVALID_CREDENTIALS' | 'EMAIL_EXISTS' | 'USERNAME_EXISTS' | 'RATE_LIMITED';
  message: string;
}
```

### Data Changes

```sql
-- Migration: 0001_create_users.ts

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         VARCHAR(255) UNIQUE NOT NULL,
  username      VARCHAR(32) UNIQUE NOT NULL,
  display_name  VARCHAR(64),
  password_hash VARCHAR(255) NOT NULL,
  avatar_url    TEXT,
  status        VARCHAR(20) DEFAULT 'offline',
  created_at    TIMESTAMP DEFAULT NOW(),
  updated_at    TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_username ON users(username);
```

Redis keys:
```
session:{refreshToken} → { userId, deviceId, createdAt } (TTL: 7 days)
ratelimit:{ip}:login → counter (TTL: 15 min)
```

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Register success | Valid email/username/password | POST /auth/register | 201, user + tokens |
| Register duplicate email | Email exists | POST /auth/register | 400, EMAIL_EXISTS |
| Register duplicate username | Username exists | POST /auth/register | 400, USERNAME_EXISTS |
| Register weak password | Password < 8 chars | POST /auth/register | 400, validation error |
| Login success | Valid credentials | POST /auth/login | 200, user + tokens |
| Login invalid password | Wrong password | POST /auth/login | 401, INVALID_CREDENTIALS |
| Login unknown email | Email not found | POST /auth/login | 401, INVALID_CREDENTIALS |
| Login rate limited | 5 failed attempts | POST /auth/login | 429, RATE_LIMITED |
| Refresh success | Valid refresh token | POST /auth/refresh | 200, new tokens |
| Refresh expired | Expired refresh token | POST /auth/refresh | 401, token expired |
| Logout success | Valid access token | POST /auth/logout | 200, refresh invalidated |
| Protected route | No token | GET /api/servers | 401 |
| Protected route | Invalid token | GET /api/servers | 401 |
| Protected route | Valid token | GET /api/servers | 200 |

## Dependencies

- **Requires**: None (first feature)
- **Blocks**: F002 (Servers), F008 (Presence)

## Open Questions

- [ ] Should we support OAuth providers (Google, GitHub) in MVP?
- [ ] Do we need email verification before account is active?
- [ ] Should passwords have complexity requirements beyond length?
