# ADR-017: JWT Algorithm Choice and Verification Hardening

## Status

Accepted — 2026-04-18

## Context

Commune mints short-lived access tokens (15 min) and refresh tokens (7 d) for user authentication on both the main gateway (`apps/gateway`, audience `commune-api`) and the admin gateway (`apps/admin-gateway`, audience `commune-admin-api`). Both processes share a single `JWT_SECRET`; the audience claim is the only cryptographic wall between them. Tokens ride in `__Host-`/`__Secure-` cookies over HTTPS, or as `Authorization: Bearer` in programmatic flows.

Before this ADR the signing stack was:

- Library: `jose@^6.0.0` (resolved at `6.2.2` at the time of writing)
- Algorithm: **HS256** (HMAC-SHA-256, symmetric), pinned on both sign and verify via `algorithms: ["HS256"]` (guards against alg-confusion / `alg: "none"`)
- Key material: `JWT_SECRET` decoded auto-format (hex 64 chars, base64 ≥44 chars, or UTF-8 fallback), pre-imported as a WebCrypto `CryptoKey` at module init
- Claims: `iss`, `aud`, `sub`, `type: access|refresh`, plus `iat`/`exp`
- Verify options: issuer + audience + algorithm
- No `typ` header, no `clockTolerance`, no `jti`, no revocation primitive, no key rotation machinery

Greenfield deployment (no backward-compat debt). The question is whether HS256 is still the right choice and what else on the verify path needs hardening before first production cut.

## Decision

**Keep HS256.** Switching to EdDSA (Ed25519), ES256, or RS256 buys nothing for our deployment profile: two in-process verifiers, both operator-controlled, both trusted equivalently. Asymmetric signing solves "an untrusted party verifies tokens" — we don't have that problem, and HS256 is 10–50× faster than EdDSA/ES256 on the hot auth path (every WebSocket connect + every REST request).

**Do not add JWE (payload encryption).** `__Host-` + `httpOnly` + HTTPS + same-origin BFF means tokens never appear in JS, URLs, or cross-origin contexts. The only leakage surface is our own server logs, which we fix by not logging tokens — not by doubling crypto cost on every verify.

**Do not build `kid`/JWKS/rotation machinery now.** One operator, one secret, two in-process verifiers. Rotation when needed will be a second env var (`JWT_SECRET_NEXT`) + a two-entry decode list during the overlap window — ≤30 lines. Revisit only if/when a third verifier process should verify without holding the signing secret.

**Harden the verify path instead:**

1. **`clockTolerance: 5` seconds** on `jwtVerify` — absorbs NTP drift between gateway instances so tokens don't flap at expiry boundaries.
2. **`typ: "JWT"` pinned** on sign and required on verify — cross-protocol confusion guard if we later add a second jose-based token flow.
3. **Format-aware secret-length gate** — hex/base64 inputs must decode to ≥32 raw bytes (256 bits, NIST SP 800-107 §5.3.4); UTF-8 fallback keeps the 44-char floor and emits a production `warn` so operators are steered toward `openssl rand`. Matching base64 inputs commit to base64 unconditionally; a short base64 secret is no longer silently reinterpreted as a longer UTF-8 key.
4. **Symmetric audience pinning** — both main-gateway and admin-gateway middlewares now pin `expectedAudience` to their own audience. Previously only admin was pinned; the main gateway defaulted to accepting either. Greenfield means no migration window.
5. **`jti` + Redis denylist** — every access token carries a unique `jti` (nanoid). Operators can call `revokeAccessToken(jti)` to blacklist an in-flight session for the remainder of its ≤15 min lifetime. The auth middleware consults `access_token_denylist:{jti}` on every authenticated request (sub-millisecond Redis GET). Replaces the "wait up to 15 min for the access token to expire" gap in the revocation story.

## Consequences

### Positive

- **No migration cost.** Staying on HS256 keeps the hot path fast and avoids private/public key lifecycle work.
- **Defense-in-depth on both ends of the trust boundary.** Admin middleware (already pinned) + main middleware (newly pinned) means the audience claim is now a bidirectional wall, not a one-way one.
- **True "kill this session now" primitive.** The denylist closes the revocation-latency window that's inherent to stateless JWTs without demoting access-token lifetime.
- **Operator footguns removed.** A 31-byte base64 secret, a 44-char UTF-8 string pretending to be random, or a token minted for a different jose flow — all now fail loudly instead of silently producing weaker-than-intended security.

### Negative

- **One Redis GET per authenticated request.** Fail-closed: a Redis outage causes 503s rather than bypassing revocation. Accepted — the denylist is a security feature, and the gateway already depends on Redis for sessions and rate limiting. WebSocket connections pay the cost once at connect time, not per frame.
- **Clock-tolerance window of 5 s** means a recently revoked token could technically verify for up to 5 s past `exp`. The denylist still catches it during that window; tokens whose `exp` is already past merely get a brief grace period.

### Neutral

- **Refresh-token rotation unchanged.** Refresh tokens still rotate through Redis session storage; the denylist is strictly an access-token primitive.
- **`nbf` not set.** We don't use deferred-activation tokens; jose validates `nbf` when present, so if we ever do, it just works.

## Alternatives Considered

### Alternative 1: Switch to EdDSA (Ed25519)

- **Pros:** Asymmetric — private key on issuer, public on verifier; no shared secret risk; strong primitive.
- **Cons:** No current threat model benefit (both verifiers already hold equivalent trust); 10–50× slower than HS256 on the hot path; key-management burden (rotation, JWKS, key storage) for zero threat-model gain.
- **Why rejected:** Ceremony without a corresponding attacker. If we ever add a verifier that should NOT hold signing authority, EdDSA becomes the right call and we migrate then — it's a weekend's work.

### Alternative 2: JWE (encrypted tokens)

- **Pros:** Confidentiality of claims.
- **Cons:** `__Host-` cookie + `httpOnly` + HTTPS already keeps tokens off the wire and out of JS. JWE doubles crypto cost on every verify. Our only leak surface is internal logs, which we fix by not logging tokens.
- **Why rejected:** Solving the wrong problem.

### Alternative 3: `kid` header + JWKS endpoint + formal key rotation

- **Pros:** Industry-standard rotation mechanism.
- **Cons:** Overbuilt for one-operator, two-in-process-verifier deployments. Adds a network dependency (`/.well-known/jwks.json` between services) that we don't need. A `JWT_SECRET_NEXT` env var + two-entry decode list is 30 lines when we actually rotate.
- **Why rejected:** Textbook YAGNI. Reconsider if/when a third verifier process joins that shouldn't hold the signing secret.

### Alternative 4: Access-token lifetime < 15 min (no denylist)

- **Pros:** Simpler — no Redis state for revocation.
- **Cons:** Without revocation, lifetime IS the revocation window. Dropping to 5 min would quadruple refresh traffic to Redis and hurt UX without closing the window meaningfully.
- **Why rejected:** The denylist is a better answer — it makes lifetime a performance knob, not a security one.

## References

- RFC 7519 — JSON Web Token
- RFC 8725 — JWT Best Current Practices
- NIST SP 800-107 §5.3.4 — HMAC key size recommendations
- OWASP JWT Cheat Sheet (clock tolerance, `typ` pinning, alg confusion)
- [jose@6.2.2 JWTVerifyOptions](https://github.com/panva/jose) — `clockTolerance`, `typ`, `requiredClaims`
- `packages/gateway-shared/src/jwt.ts` — implementation
- `packages/gateway-shared/src/access-token-denylist.ts` — revocation primitive
- `packages/gateway-shared/src/__tests__/jwt-*.test.ts` — regression coverage
- `apps/gateway/src/platform/auth-middleware.ts` — main-gateway audience pin + denylist check
- `apps/admin-gateway/src/platform/auth-middleware.ts` — admin-gateway audience pin + denylist check
- `apps/admin-gateway/src/platform/global-admin-middleware.ts` — admin audience pin + denylist check
- `apps/gateway/src/ws/websocket-handler.ts` — WS connect-time denylist check
