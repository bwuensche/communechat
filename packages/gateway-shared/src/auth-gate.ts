// Auth enforcement gate — safety net ensuring every route has auth properly resolved.

import type { Context, Next } from "hono";
import { createLogger } from "@commune/utils/logger";

const authLog = createLogger("auth-gate");

/**
 * Middleware to mark a route as intentionally public (no auth required).
 * Use this on routes like /auth/login, /auth/register, etc.
 */
export function markPublic() {
  return async (c: Context, next: Next) => {
    c.set("authResolved", true);
    await next();
  };
}

/**
 * Auth gate middleware — mount BEFORE route handlers so it wraps them.
 * After the route handler runs, checks whether authResolved was set.
 *
 * Controlled by AUTH_GATE_MODE env var:
 * - "warn" (default): logs a warning for unresolved routes
 * - "enforce": returns 403 for unresolved routes
 */
export async function authGate(c: Context, next: Next) {
  await next();

  // Skip check for OPTIONS (CORS preflight)
  if (c.req.method === "OPTIONS") return;

  // Skip check for health and metrics endpoints
  if (c.req.path.match(/\/health/)) return;
  if (c.req.path === "/metrics") return;

  // Skip if the route already responded with a client/server error
  // (auth middleware itself returns 401/403, no need to flag those)
  const status = c.res.status;
  if (status >= 400) return;

  const authResolved = c.get("authResolved");
  if (authResolved) return;

  // Default to "enforce" in production, "warn" in development — override with AUTH_GATE_MODE
  const mode =
    process.env.AUTH_GATE_MODE ||
    (process.env.NODE_ENV === "production" ? "enforce" : "warn");

  if (mode === "enforce") {
    c.res = new Response(
      JSON.stringify({
        code: "AUTH_MISSING",
        message: "Route has no auth resolution",
      }),
      {
        status: 403,
        headers: { "Content-Type": "application/json" },
      },
    );
    return;
  }

  // Default: warn mode
  authLog.warn("No auth resolution for route", {
    method: c.req.method,
    path: c.req.path,
  });
}
