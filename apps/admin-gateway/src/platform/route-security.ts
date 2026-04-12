// Route security manifest for admin-gateway API coverage.
// Mirrors the pattern from apps/gateway/src/platform/route-security.ts.
// Validated by scripts/validate-admin-route-security.ts (runs as part of pnpm lint).

export type RouteMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RouteVisibility = "public" | "authenticated";

export type RouteAuthMechanism = "none" | "jwt" | "global-admin";

export type RouteAuthorization = "none" | "global-admin";

export interface RouteSecurityPolicy {
  method: RouteMethod;
  path: string;
  visibility: RouteVisibility;
  auth: RouteAuthMechanism;
  authorization: RouteAuthorization;
  rationale?: string;
}

export function routePolicyKey(method: RouteMethod, path: string): string {
  return `${method} ${path}`;
}

export const ROUTE_SECURITY_POLICIES: RouteSecurityPolicy[] = [
  // ============================================================================
  // Public endpoints
  // ============================================================================
  {
    method: "GET",
    path: "/health",
    visibility: "public",
    auth: "none",
    authorization: "none",
    rationale:
      "Health check for load balancer probes — must be unauthenticated.",
  },
  // Note: GET /metrics is registered via shared metricsRoutes from @commune/gateway-shared.
  // It uses markPublic() internally. Not discoverable by AST-based validation because
  // it's imported from a package, not a local module (same as the public gateway).
  {
    method: "POST",
    path: "/api/v1/auth/login",
    visibility: "public",
    auth: "none",
    authorization: "none",
    rationale:
      "Login endpoint must be public. Admin status is verified during login flow.",
  },
  {
    method: "POST",
    path: "/api/v1/auth/refresh",
    visibility: "public",
    auth: "none",
    authorization: "none",
    rationale:
      "Token refresh uses refresh token from cookie, not auth middleware. Re-verifies admin status.",
  },
  {
    method: "GET",
    path: "/api/v1/auth/csrf-token",
    visibility: "public",
    auth: "none",
    authorization: "none",
    rationale:
      "CSRF token must be obtainable before login for the login form itself.",
  },

  // ============================================================================
  // Authenticated (JWT only, not global-admin)
  // ============================================================================
  {
    method: "POST",
    path: "/api/v1/auth/logout",
    visibility: "authenticated",
    auth: "jwt",
    authorization: "none",
    rationale:
      "Logout requires a valid JWT to identify the session but not global-admin check — allows graceful logout even if admin status is revoked.",
  },

  // ============================================================================
  // Global admin routes — User Management
  // ============================================================================
  {
    method: "GET",
    path: "/api/v1/admin/users",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/users/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "PATCH",
    path: "/api/v1/admin/users/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "DELETE",
    path: "/api/v1/admin/users/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "PATCH",
    path: "/api/v1/admin/users/:id/suspend",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "PATCH",
    path: "/api/v1/admin/users/:id/unsuspend",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/force-reset",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "POST",
    path: "/api/v1/admin/users/:id/grant-admin",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "DELETE",
    path: "/api/v1/admin/users/:id/revoke-admin",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },

  // ============================================================================
  // Global admin routes — Server Management
  // ============================================================================
  {
    method: "GET",
    path: "/api/v1/admin/servers",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },

  // ============================================================================
  // Global admin routes — Platform Stats & Activity
  // ============================================================================
  {
    method: "GET",
    path: "/api/v1/admin/stats",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/activity",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },

  // ============================================================================
  // Global admin routes — Platform Settings (F053)
  // ============================================================================
  {
    method: "GET",
    path: "/api/v1/admin/settings",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "PATCH",
    path: "/api/v1/admin/settings",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },

  // ============================================================================
  // Global admin routes — Feedback (F031)
  // ============================================================================
  {
    method: "GET",
    path: "/api/v1/admin/feedback",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/feedback/stats",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/feedback/assignees",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/feedback/export",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/feedback/attachments/:attachmentId/content",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/feedback/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "PATCH",
    path: "/api/v1/admin/feedback/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "DELETE",
    path: "/api/v1/admin/feedback/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },

  // ============================================================================
  // Global admin routes — Audit (F017)
  // ============================================================================
  {
    method: "GET",
    path: "/api/v1/admin/audit/servers/:serverId/logs",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
  {
    method: "GET",
    path: "/api/v1/admin/audit/:id",
    visibility: "authenticated",
    auth: "global-admin",
    authorization: "global-admin",
  },
];

export const ROUTE_SECURITY_POLICY_MAP = new Map(
  ROUTE_SECURITY_POLICIES.map((policy) => [
    routePolicyKey(policy.method, policy.path),
    policy,
  ]),
);
