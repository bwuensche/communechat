# ADR-011: API Token Authentication Design for Native Agents

## Status

Accepted

## Context

Native agents (F045) need headless API authentication without browser sessions or cookies. The existing auth system uses JWT access tokens stored in httpOnly cookies, which requires a browser-based login flow. Agents are automated processes that need to authenticate programmatically with long-lived credentials.

Three related design decisions were made together:

1. **Token format and storage**: How to generate, store, and verify API tokens
2. **User type modeling**: How to distinguish agent users from human users in the database
3. **Status/presence approach**: Whether to extend the existing presence system or create a new one for agents

## Decision

### Token Authentication

Use SHA-256 hashed tokens with the following scheme:

- **Format**: `cmc_` prefix + 48 random bytes (base64url encoded), yielding ~68-char tokens like `cmc_A1b2C3d4...`
- **Storage**: Only the SHA-256 hash of the full token is stored in the database. The `token_prefix` column stores the first 8 characters for display and lookup.
- **Lookup flow**: Extract prefix from incoming token -> query `api_tokens` by prefix (partial index WHERE revoked_at IS NULL) -> SHA-256 hash the full token -> timing-safe compare against stored `token_hash`
- **Scoping**: Each token has a `scopes` array (e.g., `agent:status`, `agent:artifacts`, `messages:send`) to limit what it can do

### User Type Column

Use a single `user_type VARCHAR(10)` column with a CHECK constraint (`'human'` | `'agent'`) instead of multiple boolean flags (`is_bot`, `is_agent`, etc.).

### Agent Activity (not presence)

Create a dedicated `activity_events` table rather than extending the existing Redis-based presence system. Agent activity is event-based (discrete actions) rather than presence-based (continuous online/offline state). The existing `agent:status:update` WebSocket event (F042) is reused for real-time status display.

## Consequences

### Positive

- **Simple, proven pattern**: GitHub PATs, Stripe API keys all use prefix + SHA-256 hash
- **O(1) lookup**: Partial index on `token_prefix` gives constant-time lookup
- **Full token shown once**: Plaintext token only returned at creation time
- **No refresh flow**: Unlike JWTs, API tokens are long-lived and do not require refresh
- **Extensible user type**: Adding new types only requires updating the CHECK constraint
- **Activity events are persistent**: Stored in PostgreSQL, queryable historically

### Negative

- **Token rotation requires manual action**: Users must create a new token and revoke the old one
- **SHA-256 is not bcrypt**: Mitigated by 384 bits of entropy (48 random bytes), making brute force infeasible
- **Prefix collision risk**: Astronomically unlikely at our scale; full hash comparison handles them correctly

## Alternatives Considered

### bcrypt for Token Hashing

- Pros: Stronger against brute force
- Cons: Cannot do prefix-based lookup (random salts). 384-bit entropy already makes brute force infeasible.
- **Rejected**: Lookup-by-prefix pattern is incompatible with bcrypt

### JWT Tokens for Agents

- Pros: Stateless verification
- Cons: Short-lived by design, requires refresh flow. Revocation requires a blocklist.
- **Rejected**: Agents need long-lived, revocable credentials

### OAuth2 Client Credentials

- Pros: Industry standard
- Cons: Over-engineered for first-party agents. Full OAuth2 spec adds complexity without benefit.
- **Rejected**: First-party agents don't need OAuth2's delegation model

### Multiple Boolean Columns for User Types

- Pros: Simple queries
- Cons: Combinatorial explosion as types grow. Cannot enforce mutual exclusivity cleanly.
- **Rejected**: Single enum-style column with CHECK constraint is cleaner

## References

- [F045: Native Agent Integration](../features/f045-native-agent-integration.md)
- [F045 Plan](../plans/F045-native-agent-integration.md)
- GitHub Personal Access Token design (same prefix + SHA-256 pattern)
