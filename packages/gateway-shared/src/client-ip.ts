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

type HeaderSource = "x-real-ip" | "x-forwarded-for" | "cf-connecting-ip";

export interface GetClientIpOptions {
  /**
   * Header lookup order. First header with a valid IP wins. Defaults to the
   * public gateway order (x-real-ip, x-forwarded-for, cf-connecting-ip) which
   * matches our nginx/Traefik setup. Admin gateway uses a Cloudflare-first
   * variant.
   */
  headerOrder?: readonly HeaderSource[];
}

const DEFAULT_ORDER: readonly HeaderSource[] = [
  "x-real-ip",
  "x-forwarded-for",
  "cf-connecting-ip",
];

function readHeader(
  c:
    | Pick<Context, "req">
    | { req: { header: (name: string) => string | undefined } },
  source: HeaderSource,
): string | undefined {
  const raw = c.req.header(source);
  if (!raw) return undefined;
  // X-Forwarded-For is a comma-separated chain; the leftmost entry is the
  // originating client in our single-proxy topology.
  if (source === "x-forwarded-for") return raw.split(",")[0]?.trim();
  return raw.trim();
}

/**
 * Extract the client IP from request headers with validation.
 *
 * Prefers x-real-ip (set by the closest reverse proxy, e.g. nginx/Traefik)
 * over x-forwarded-for (which can be appended to by upstream clients).
 *
 * Returns null when no valid IP can be determined. In production this means
 * the request arrived without proxy headers — callers should reject it (fail closed).
 * In development a loopback sentinel is returned so direct connections still work.
 *
 * Use {@link GetClientIpOptions.headerOrder} to customize precedence (e.g. the
 * admin gateway runs behind Cloudflare and prefers `cf-connecting-ip`).
 */
export function getClientIp(
  c:
    | Pick<Context, "req">
    | { req: { header: (name: string) => string | undefined } },
  options?: GetClientIpOptions,
): string | null {
  const order = options?.headerOrder ?? DEFAULT_ORDER;
  for (const source of order) {
    const candidate = readHeader(c, source);
    if (candidate && isValidIp(candidate)) return candidate;
  }

  // In development allow direct connections without proxy headers
  if (process.env.NODE_ENV !== "production") {
    return "127.0.0.1";
  }

  return null;
}
