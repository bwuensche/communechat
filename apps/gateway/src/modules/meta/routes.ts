// GET /api/v1/meta/version — route-drift handshake for commune-cli.
//
// Unauth, no CSRF. See apps/gateway/src/meta/route-hash.ts for the drift
// story; see packages/types/src/meta.ts for the response shape.
//
// The mount must live in the main chain BEFORE the broad `/api/v1`
// catch-alls so Hono's registration-order match doesn't route us through
// their `authMiddleware`. But `computeRouteHash(app)` only sees all routes
// after the chain is built. We resolve the chicken-and-egg with a
// module-scoped hash ref: the router exports as a top-level `const` (so
// scripts/validate-route-security.ts can introspect it), the handler reads
// `routeHashRef.value` at request time, and index.ts calls `setRouteHash()`
// post-chain with the computed value.

import { Hono } from "hono";
import type { MetaVersionResponse } from "@commune/types";
import { markPublic } from "../../platform/auth-gate";

const COMMUNE_VERSION = process.env.npm_package_version || "dev";
const GIT_COMMIT = process.env.GIT_COMMIT;

const routeHashRef: { value: string } = { value: "uninitialized" };

export function setRouteHash(hash: string): void {
  routeHashRef.value = hash;
}

export const metaRoutes = new Hono().get("/version", markPublic(), (c) => {
  const body: MetaVersionResponse = {
    commune: COMMUNE_VERSION,
    routeHash: routeHashRef.value,
    ...(GIT_COMMIT ? { gitCommit: GIT_COMMIT } : {}),
  };
  return c.json(body);
});
