// CSRF middleware for the main gateway
// Uses the shared factory with gateway-specific exempt paths

import { createCsrfMiddleware } from "@commune/gateway-shared";

// Paths that are exempt from CSRF protection in the main gateway
const EXEMPT_PATHS = [
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/verify-email",
  "/api/v1/auth/resend-verification",
  "/api/v1/internal",
  "/api/v1/webhooks", // F057: only covers ingest endpoint; management routes (/servers/:id/webhooks) are NOT exempt
  "/ws",
];

export const csrfMiddleware = createCsrfMiddleware(EXEMPT_PATHS);
