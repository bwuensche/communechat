import type { Context } from "hono";

const IPV4_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
const IPV6_REGEX =
  // eslint-disable-next-line security/detect-unsafe-regex
  /^(?:[a-fA-F0-9]{1,4}:){7}[a-fA-F0-9]{1,4}$|^::(?:[a-fA-F0-9]{1,4}:){0,6}[a-fA-F0-9]{1,4}$|^(?:[a-fA-F0-9]{1,4}:){1,6}::$/;

function isValidIp(ip: string): boolean {
  return IPV4_REGEX.test(ip) || IPV6_REGEX.test(ip);
}

/**
 * Extract the client IP from request headers with validation.
 * Prefers x-real-ip (set by the closest reverse proxy, e.g. nginx/Traefik)
 * over x-forwarded-for (which can be appended to by upstream clients).
 *
 * Returns null when no valid IP can be determined. In production this means
 * the request arrived without proxy headers — callers should reject it (fail closed).
 * In development a loopback sentinel is returned so direct connections still work.
 */
export function getClientIp(
  c:
    | Pick<Context, "req">
    | { req: { header: (name: string) => string | undefined } },
): string | null {
  const realIp = c.req.header("x-real-ip");
  if (realIp && isValidIp(realIp)) {
    return realIp;
  }

  const forwardedFor = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedFor && isValidIp(forwardedFor)) {
    return forwardedFor;
  }

  // In development allow direct connections without proxy headers
  if (process.env.NODE_ENV !== "production") {
    return "127.0.0.1";
  }

  return null;
}
