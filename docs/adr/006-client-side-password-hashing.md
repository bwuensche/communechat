# ADR-006: Client-Side Password Hashing with Double-Hash Security

**Status:** Accepted
**Date:** 2026-01-12
**Deciders:** Development Team
**Related:** [F001 - User Authentication](../features/f001-user-authentication.md)

## Context

The current authentication system sends passwords in plaintext JSON from frontend to backend, relying solely on HTTPS for transport security. While this is industry-standard practice for direct client-to-server connections, several factors motivated a more defense-in-depth approach:

### Current Implementation

- Frontend sends passwords as plain JSON to backend
- Backend immediately hashes with Argon2id upon receipt
- Database stores only Argon2id hashes (never plaintext)
- Transport security depends entirely on HTTPS

### Challenges

1. **SSL Offloading Architecture**: Production deployment will use Nginx with SSL offloading, meaning the gateway service will receive unencrypted HTTP traffic after SSL termination. While this is acceptable for most data, passwords are particularly sensitive.

2. **Defense-in-Depth**: Current architecture has a single point of failure - if HTTPS is misconfigured or compromised, passwords are exposed in transit and in server logs.

3. **Log Safety**: Request logging (for debugging, auditing, or monitoring) could inadvertently capture plaintext passwords in request bodies.

4. **Development Environment**: During local development without SSL, passwords are transmitted in plaintext over HTTP.

## Decision

Implement **double-hash password security** using a two-layer hashing approach:

### Architecture

```
┌─────────────┐                    ┌─────────────┐                    ┌──────────────┐
│   Client    │                    │   Server    │                    │  Database    │
│  (Browser)  │                    │  (Gateway)  │                    │ (PostgreSQL) │
└─────────────┘                    └─────────────┘                    └──────────────┘
       │                                  │                                   │
       │ 1. User enters password          │                                   │
       │    "mySecurePass123"             │                                   │
       │                                  │                                   │
       │ 2. SHA-256 hash client-side     │                                   │
       │    → "3a7bd3e2360a3d..."        │                                   │
       │                                  │                                   │
       │ 3. Send hash via HTTP/HTTPS     │                                   │
       ├─────────────────────────────────>│                                   │
       │                                  │                                   │
       │                                  │ 4. Argon2id hash server-side    │
       │                                  │    → "$argon2id$v=19$..."       │
       │                                  │                                   │
       │                                  │ 5. Store double-hashed password  │
       │                                  ├───────────────────────────────────>
       │                                  │                                   │
```

### Implementation Details

**Client-Side (Frontend)**

- Hash password using SHA-256 via Web Crypto API
- Send 64-character hex hash to server
- Implementation: `apps/web/src/lib/crypto.ts`

**Server-Side (Backend)**

- Receive SHA-256 hash (64 hex characters)
- Hash the client hash using Argon2id
- Store double-hashed result in database
- Implementation: `apps/gateway/src/lib/password.ts`

**Database**

- Schema remains unchanged (`password_hash VARCHAR(255)`)
- Stores: `Argon2id(SHA256(plaintext_password))`
- Previously stored: `Argon2id(plaintext_password)`

### Security Properties

1. **Passwords never transmitted in plaintext** - even without HTTPS
2. **Client hash alone cannot authenticate** - requires server-side Argon2id layer
3. **Server logs safe** - only contain SHA-256 hashes, not plaintext
4. **Rainbow table resistant** - Argon2id provides strong protection
5. **Defense-in-depth** - Two independent security layers

## Consequences

### Positive

✅ **SSL-offloading safe**: Gateway never sees plaintext passwords, even behind Nginx SSL termination

✅ **Log safety**: Request logs won't expose plaintext passwords, only SHA-256 hashes

✅ **Defense-in-depth**: Multiple security layers protect passwords throughout the stack

✅ **Minimal latency**: SHA-256 hashing adds <5ms client-side (negligible UX impact)

✅ **No new dependencies**: Web Crypto API is browser-native (supported since 2015)

✅ **Server-agnostic**: Backend logic unchanged - Argon2id works with any string input

✅ **Future-proof**: Supports advanced deployment architectures (CDN, edge functions, etc.)

### Negative

❌ **Breaking change**: Existing password hashes incompatible (requires database clear/migration)

❌ **Cannot recover passwords**: Even with full database access, original passwords are unknowable

❌ **Debugging complexity**: Network requests show hashes instead of plaintext (intentional but less readable)

❌ **Client requirements**: Requires modern browser with Web Crypto API (all browsers since 2015)

❌ **Migration complexity**: All users must re-register after migration

### Neutral

⚪ **Not true end-to-end encryption**: Server can still verify passwords (this is by design for authentication)

⚪ **Future password features**: Reset/change flows must implement same double-hash approach

⚪ **Stateful validation**: Client validates plaintext (min 8 chars), server validates hash format (64 hex chars)

## Alternatives Considered

### Alternative 1: HTTPS Only (Status Quo)

**Approach**: Keep current implementation, rely solely on HTTPS for transport security

**Pros**:

- Simple, standard practice used by most web applications
- No code changes required
- Industry-standard approach (GitHub, Google, AWS all use this)

**Cons**:

- Fails at SSL termination (Nginx offloading exposes plaintext to gateway)
- No defense-in-depth (single point of failure)
- Plaintext in server logs if request logging enabled
- Vulnerable to HTTPS misconfiguration

**Why rejected**: Insufficient for planned Nginx SSL-offloading architecture. Doesn't meet defense-in-depth requirements.

### Alternative 2: SRP (Secure Remote Password)

**Approach**: Implement zero-knowledge password protocol where server never sees password

**Pros**:

- True zero-knowledge authentication
- Strongest theoretical security
- Server compromise doesn't expose password hashes

**Cons**:

- Complex implementation (challenge-response flow)
- Breaks standard REST/JSON API patterns
- Requires significant frontend/backend changes
- Poor browser support (requires JavaScript crypto library)
- Overkill for threat model

**Why rejected**: Over-engineered for requirements. Adds significant complexity without proportional security benefit given existing Argon2id protection.

### Alternative 3: bcrypt/scrypt on Client

**Approach**: Use slow hashing algorithm (bcrypt/scrypt) on client-side instead of SHA-256

**Pros**:

- Slow hashing makes brute-force attacks harder
- Industry-proven password hashing algorithms

**Cons**:

- Requires JavaScript library (bundle size increase)
- Slow client-side execution (UX impact: 100-500ms delay)
- Redundant with server-side Argon2id (no additional security)
- Mobile devices suffer disproportionately (battery drain, slow CPUs)

**Why rejected**: SHA-256 is sufficient given server-side Argon2id. Slow hashing on client degrades UX without security benefit.

### Alternative 4: Password Encryption (AES)

**Approach**: Encrypt passwords with AES before transmission instead of hashing

**Pros**:

- Reversible if needed for password recovery
- Strong encryption (AES-256)

**Cons**:

- Key management complexity (where to store encryption key?)
- If key is client-side, no security benefit (attacker has same key)
- If key is server-side, server can decrypt (same as current)
- Passwords should NEVER be reversible (security best practice)

**Why rejected**: Passwords should be hashed, never encrypted. Violates security best practices. No advantage over hashing.

## Implementation Notes

### Migration Strategy

**Database**: Drop and recreate users table (user approved clearance - no production data exists)

**Migration File**: `packages/db/migrations/0001_add_client_side_hashing.sql`

**Steps**:

1. Drop tables with foreign keys to users (CASCADE)
2. Drop users table
3. Recreate users table with same schema (password format changes internally)
4. Recreate dependent tables (members, member_roles, messages, etc.)

### Validation Changes

**Client-Side**: Frontend validates plaintext passwords (min 8 characters)

**Server-Side**: Backend expects 64-character hex strings (SHA-256 format)

**Updated Files**:

- `packages/utils/src/validation.ts` - server schemas expect hash format
- `apps/web/src/components/LoginForm/LoginForm.tsx` - client validation
- `apps/web/src/components/RegisterForm/RegisterForm.tsx` - client validation

### Future Password Features

Any future password-related features **MUST** implement the same double-hash flow:

1. **Password Reset**:
   - User enters new password
   - Client hashes with SHA-256
   - Server hashes SHA-256 hash with Argon2id
   - Store double-hash in database

2. **Password Change**:
   - User enters old and new passwords
   - Client hashes both with SHA-256
   - Server verifies old password hash
   - Server hashes new password hash with Argon2id
   - Store new double-hash in database

3. **Password Requirements**:
   - Client validates plaintext (length, complexity)
   - Server validates hash format (64 hex chars)

## Testing Requirements

### Unit Tests

- ✅ SHA-256 hash consistency (same input = same output)
- ✅ Hash format validation (64 hex characters)
- ✅ Different passwords produce different hashes
- ✅ Web Crypto API availability detection

### Integration Tests

- ✅ Registration with SHA-256 hash succeeds
- ✅ Login with SHA-256 hash succeeds
- ✅ Plaintext passwords rejected by server
- ✅ Invalid hash format rejected by server
- ✅ Old password hashes cannot authenticate

### Manual Testing

- ✅ Cross-browser compatibility (Chrome, Firefox, Safari)
- ✅ Network inspection shows hash, not plaintext
- ✅ Database stores Argon2id hash (starts with `$argon2id$`)
- ✅ Old users cannot login after migration
- ✅ New users can register and login successfully

## Security Review

### Threat Model

| Threat                       | Mitigation                                                |
| ---------------------------- | --------------------------------------------------------- |
| **MITM Attack**              | HTTPS + client-side hashing (defense-in-depth)            |
| **Server Log Exposure**      | Logs contain SHA-256 hashes, not plaintext                |
| **SSL Misconfiguration**     | Client-side hashing protects even without HTTPS           |
| **Database Breach**          | Argon2id protects against rainbow tables                  |
| **Client Hash Interception** | Server-side Argon2id prevents replay attacks              |
| **Replay Attacks**           | Hash alone cannot authenticate (requires server Argon2id) |

### Known Limitations

1. **Not zero-knowledge**: Server can verify passwords (required for authentication)
2. **Client hash reuse**: Attacker who intercepts SHA-256 hash cannot use it without knowing server-side Argon2id parameters
3. **Requires JavaScript**: Non-JS clients cannot authenticate (acceptable for modern web app)

## References

- [Web Crypto API - MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [Argon2 - Password Hashing Competition Winner](https://github.com/P-H-C/phc-winner-argon2)
- [Feature: User Authentication](../features/f001-user-authentication.md)

## Approval

**Decision Date**: 2026-01-12
**Approved By**: Development Team
**Implementation**: In Progress
**Review Date**: 2026-04-12 (3 months post-implementation)
