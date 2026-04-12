// Security headers middleware
// Adds OWASP-recommended security headers to all responses

import type { MiddlewareHandler } from "hono";

// Content Security Policy for API responses
// Restrictive policy since this is an API, not serving HTML
const CSP_POLICY = [
  "default-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();

  // Prevent clickjacking — allow routes to override (e.g. artifact render uses SAMEORIGIN)
  if (!c.res.headers.get("X-Frame-Options")) {
    c.header("X-Frame-Options", "DENY");
  }

  // Prevent MIME type sniffing
  c.header("X-Content-Type-Options", "nosniff");

  // Enable browser XSS filter (legacy, but doesn't hurt)
  c.header("X-XSS-Protection", "1; mode=block");

  // Don't send referrer information
  c.header("Referrer-Policy", "no-referrer");

  // Permissions policy - allow camera/mic/screen for communication app
  c.header(
    "Permissions-Policy",
    "camera=(self), microphone=(self), display-capture=(self), fullscreen=(self), geolocation=()",
  );

  // Content Security Policy — allow routes to override (e.g. artifact render allows framing)
  if (!c.res.headers.get("Content-Security-Policy")) {
    c.header("Content-Security-Policy", CSP_POLICY);
  }

  // HSTS - enforce HTTPS (only in production)
  // max-age=31536000 = 1 year; preload enables HSTS preload list inclusion
  if (process.env.NODE_ENV === "production") {
    c.header(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload",
    );
  }

  // Prevent browsers from caching sensitive responses
  // Individual routes can override this for static content
  if (!c.res.headers.get("Cache-Control")) {
    c.header("Cache-Control", "no-store");
  }
};
