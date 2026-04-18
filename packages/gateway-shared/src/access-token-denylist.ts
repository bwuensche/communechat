// Access-token denylist (JWT-HARDEN-005).
//
// Access tokens are short-lived (15 min) and stateless, so the "log out
// everyone now" primitive traditionally costs up to 15 minutes of post-
// revocation access. This module gives operators an emergency kill-switch
// by letting the auth middleware consult a Redis denylist keyed on the
// token's `jti` claim.
//
// Budget: one GET per authenticated request. The cost is intentional —
// revocation is a security feature, and Redis GET is ~sub-millisecond on
// the same host.

import { getRedis } from "@commune/utils/redis";
import { ACCESS_TOKEN_LIFETIME_SECONDS } from "./jwt";

export const ACCESS_TOKEN_DENYLIST_PREFIX = "access_token_denylist:";

// TTL slightly exceeds the access-token lifetime so a denylist entry
// outlives every in-flight token carrying that jti, even accounting for
// the verify clock tolerance. After this window the token has expired on
// its own and the denylist entry can be garbage-collected.
const DENYLIST_TTL_SECONDS = ACCESS_TOKEN_LIFETIME_SECONDS + 60;

function key(jti: string): string {
  return `${ACCESS_TOKEN_DENYLIST_PREFIX}${jti}`;
}

/**
 * Mark an access-token `jti` as revoked for the remainder of its lifetime.
 * Subsequent calls to {@link isAccessTokenDenylisted} return `true` until
 * the entry expires.
 *
 * Fails open on Redis outage — the error surfaces to the caller so the
 * admin flow that initiated revocation can fail loudly rather than claim
 * success silently.
 */
export async function revokeAccessToken(jti: string): Promise<void> {
  const redis = getRedis();
  await redis.set(key(jti), "1", "EX", DENYLIST_TTL_SECONDS);
}

/**
 * Check whether an access-token `jti` has been revoked. Used by the auth
 * middleware on every authenticated request.
 *
 * Fails closed: a Redis outage surfaces as an exception so the middleware
 * can return 503 rather than bypass the denylist and admit revoked tokens.
 */
export async function isAccessTokenDenylisted(jti: string): Promise<boolean> {
  const redis = getRedis();
  const value = await redis.get(key(jti));
  return value !== null;
}
