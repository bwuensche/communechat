// URL validation for webhook URLs to prevent SSRF attacks
//
// Blocks requests to internal Docker services and cloud metadata endpoints
// while allowing localhost (needed for host-based bots like OpenClaw).

import dns from "node:dns";

/** Docker internal hostnames that should never be webhook targets */
const BLOCKED_HOSTNAMES = new Set([
  "redis",
  "postgres",
  "postgresql",
  "livekit",
  "minio",
  "gateway",
  "chat",
  "media",
  "bots",
]);

/** Ports commonly used by internal services */
const BLOCKED_PORTS = new Set([6379, 5432, 5433, 9000, 7880]);

/** Hosts that are always allowed (e.g. for host-based bots).
 *  Can be extended via ALLOWED_WEBHOOK_HOSTS env var (comma-separated). */
function getAllowedHosts(): Set<string> {
  const defaults = ["localhost", "127.0.0.1"];
  const extra = process.env.ALLOWED_WEBHOOK_HOSTS;
  if (extra) {
    defaults.push(...extra.split(",").map((h) => h.trim().toLowerCase()));
  }
  return new Set(defaults);
}

type ValidationResult = { ok: true } | { ok: false; error: string };

/**
 * Synchronous format validation for webhook URLs.
 * Checks scheme, hostname blocklist, and port blocklist.
 * Use at bot creation/update time.
 */
export function validateWebhookUrl(url: string): ValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "Invalid URL format" };
  }

  // Scheme check
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      error: `URL scheme must be http or https, got ${parsed.protocol.replace(":", "")}`,
    };
  }

  const hostname = parsed.hostname.toLowerCase();

  // Block Docker internal hostnames
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { ok: false, error: `Hostname '${hostname}' is not allowed` };
  }

  // Block dangerous ports (only when explicitly specified)
  if (parsed.port) {
    const port = Number(parsed.port);
    if (BLOCKED_PORTS.has(port)) {
      return {
        ok: false,
        error: `Port ${port} is not allowed for webhook URLs`,
      };
    }
  }

  // Block 0.0.0.0
  if (hostname === "0.0.0.0") {
    return { ok: false, error: "0.0.0.0 is not allowed" };
  }

  // Block link-local / metadata IPs (169.254.x.x)
  if (isLinkLocalIp(hostname)) {
    return {
      ok: false,
      error: "Link-local / cloud metadata addresses are not allowed",
    };
  }

  // Block private IP ranges (except 127.0.0.0/8 which is needed for host bots)
  if (isPrivateIp(hostname) && !isLoopbackIp(hostname)) {
    const allowed = getAllowedHosts();
    if (!allowed.has(hostname)) {
      return {
        ok: false,
        error: `Private IP address ${hostname} is not allowed`,
      };
    }
  }

  // Block IPv6 loopback and private ranges
  if (hostname === "::1" || hostname === "[::1]") {
    return { ok: false, error: "IPv6 loopback is not allowed" };
  }

  return { ok: true };
}

/**
 * Async validation with DNS resolution for defense-in-depth.
 * Resolves the hostname and checks whether it points to a blocked IP.
 * Use before actually dispatching a fetch.
 */
export async function validateWebhookUrlBeforeFetch(
  url: string,
): Promise<ValidationResult> {
  // Run format checks first
  const formatResult = validateWebhookUrl(url);
  if (!formatResult.ok) return formatResult;

  const parsed = new URL(url);
  const hostname = parsed.hostname.toLowerCase();

  // If hostname is already an allowed literal IP, skip DNS resolution
  const allowedHosts = getAllowedHosts();
  if (allowedHosts.has(hostname)) {
    return { ok: true };
  }

  // If hostname is already an IP literal, check it directly
  if (isIpLiteral(hostname)) {
    return checkResolvedIp(hostname);
  }

  // Resolve hostname to IPs
  // Use lookup() not resolve4() — lookup checks /etc/hosts first (needed for
  // Docker extra_hosts like host.docker.internal), then falls back to DNS.
  try {
    const { address } = await dns.promises.lookup(hostname, { family: 4 });
    const ipResult = checkResolvedIp(address);
    if (!ipResult.ok) {
      return {
        ok: false,
        error: `${hostname} resolves to blocked IP ${address}: ${ipResult.error}`,
      };
    }
  } catch {
    // Resolution failed — could be a hostname that only exists inside Docker's
    // internal DNS, or a legitimate hostname with temporary issues.
    // Block it to be safe.
    return {
      ok: false,
      error: `DNS resolution failed for ${hostname}`,
    };
  }

  return { ok: true };
}

/** Check whether a resolved IP address is in a blocked range */
function checkResolvedIp(ip: string): ValidationResult {
  if (ip === "0.0.0.0") {
    return { ok: false, error: "0.0.0.0 is not allowed" };
  }
  if (isLinkLocalIp(ip)) {
    return {
      ok: false,
      error: "Link-local / cloud metadata addresses are not allowed",
    };
  }
  // Block private ranges except loopback (127.x.x.x is OK for host bots)
  if (isPrivateIp(ip) && !isLoopbackIp(ip)) {
    return {
      ok: false,
      error: `Private IP address ${ip} is not allowed`,
    };
  }
  return { ok: true };
}

// ─── IP helpers ────────────────────────────────────────────────────────────

function isIpLiteral(hostname: string): boolean {
  return /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
}

function ipParts(ip: string): [number, number, number, number] {
  const [a = NaN, b = NaN, c = NaN, d = NaN] = ip.split(".").map(Number);
  return [a, b, c, d];
}

/** 127.0.0.0/8 */
function isLoopbackIp(ip: string): boolean {
  if (!isIpLiteral(ip)) return false;
  return ipParts(ip)[0] === 127;
}

/** 169.254.0.0/16 */
function isLinkLocalIp(ip: string): boolean {
  if (!isIpLiteral(ip)) return false;
  const p = ipParts(ip);
  return p[0] === 169 && p[1] === 254;
}

/** 10/8, 172.16/12, 192.168/16, 127/8 */
function isPrivateIp(ip: string): boolean {
  if (!isIpLiteral(ip)) return false;
  const p = ipParts(ip);
  if (p[0] === 10) return true; // 10.0.0.0/8
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true; // 172.16.0.0/12
  if (p[0] === 192 && p[1] === 168) return true; // 192.168.0.0/16
  if (p[0] === 127) return true; // 127.0.0.0/8
  return false;
}
