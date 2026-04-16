// Compute a stable hash of the Hono route registry.
//
// commune-cli binaries embed this hash at build time (via bun build --define
// BUILD_ROUTE_HASH="...") and compare it to the live gateway's /meta/version
// on first use per process. A mismatch means (METHOD, PATH) pairs have been
// added, removed, or renamed — the CLI refuses the call so users never send
// wrong-shape requests against a drifted gateway. See ROADMAP Phase 4.1.
//
// The hash only covers method+path. Body-schema drift within a stable route
// is already caught by the CLI's type-only AppType import at gateway-build
// time (the CI pipeline builds both from the same commit). So this runtime
// check is a route-set boundary check, not a deep structural check — which
// is honest, cheap, and sufficient.
//
// Stability requirements:
//   - Deterministic: same route registry → same 16-char hex string.
//   - Canonical: routes sorted lexicographically so registration order
//     does not shift the hash.
//   - Hono-internal middleware paths ("*", "/*") are filtered out — they
//     are not part of the public surface and their presence depends on
//     middleware composition, which we don't want to track.

import { createHash } from "crypto";
import type { Hono } from "hono";

const MIDDLEWARE_PATHS = new Set(["*", "/*"]);

export interface RouteLike {
  method: string;
  path: string;
}

interface RouteSource {
  routes?: RouteLike[];
}

export function computeRouteHash(app: Hono | RouteSource): string {
  const routes = ((app as RouteSource).routes ?? []) as RouteLike[];
  const seen = new Set<string>();
  const sigs: string[] = [];
  for (const r of routes) {
    if (!r.method || !r.path) continue;
    // Skip catch-all middleware entries — not user-visible routes.
    if (
      (r.method === "ALL" || r.method === "USE") &&
      MIDDLEWARE_PATHS.has(r.path)
    ) {
      continue;
    }
    const sig = `${r.method} ${r.path}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    sigs.push(sig);
  }
  sigs.sort();
  return createHash("sha256")
    .update(sigs.join("\n"))
    .digest("hex")
    .slice(0, 16);
}
