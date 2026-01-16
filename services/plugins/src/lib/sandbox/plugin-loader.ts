// Plugin Loader for F021d - Fetches and validates plugin code from entryPoint URLs

import type { PluginLoadResult, PluginLoadError, LoadedPlugin } from './types';
import { DEFAULT_ISOLATE_CONFIG } from './types';

/** Timeout for fetching plugin code */
const FETCH_TIMEOUT_MS = 10000; // 10 seconds

/** Allowed URL protocols */
const ALLOWED_PROTOCOLS = ['https:'];

/** In development, also allow http for local testing */
const DEV_ALLOWED_PROTOCOLS = ['https:', 'http:'];

/**
 * Private/internal IP ranges that should be blocked (SSRF protection)
 */
const PRIVATE_IP_PATTERNS = [
  // IPv4 loopback
  /^127\./,
  // IPv4 private ranges
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  // IPv4 link-local
  /^169\.254\./,
  // IPv6 loopback
  /^::1$/,
  /^0:0:0:0:0:0:0:1$/,
  // IPv6 private ranges
  /^fc00:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
  // Localhost variants
  /^localhost$/i,
  /^localhost\./i,
];

/**
 * Check if a hostname resolves to a private/internal IP address
 */
function isPrivateHost(hostname: string): boolean {
  // Check against known private patterns
  for (const pattern of PRIVATE_IP_PATTERNS) {
    if (pattern.test(hostname)) {
      return true;
    }
  }

  // Block .local domains (mDNS)
  if (hostname.endsWith('.local')) {
    return true;
  }

  // Block .internal domains
  if (hostname.endsWith('.internal')) {
    return true;
  }

  return false;
}

/**
 * Validate that a URL is allowed for plugin loading
 * Checks protocol and blocks private/internal IP addresses (SSRF protection)
 */
export function isValidPluginUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const allowedProtocols =
      process.env.NODE_ENV === 'development' ? DEV_ALLOWED_PROTOCOLS : ALLOWED_PROTOCOLS;

    // Check protocol
    if (!allowedProtocols.includes(parsed.protocol)) {
      return false;
    }

    // SSRF protection: Block private/internal IP addresses
    // In development, allow localhost for local plugin testing
    if (process.env.NODE_ENV !== 'development') {
      if (isPrivateHost(parsed.hostname)) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Compute SHA-256 hash of content
 */
async function computeHash(content: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(content);

  // Use Web Crypto API (available in Bun)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Basic syntax validation - checks for obvious issues
 * QuickJS will do proper parsing, this is just a sanity check
 */
function isValidJavaScript(code: string): boolean {
  const trimmed = code.trim();

  // Empty code is invalid
  if (trimmed.length === 0) {
    return false;
  }

  // Check for common binary file signatures (not JavaScript)
  const binarySignatures = [
    '\x89PNG', // PNG
    '\xFF\xD8\xFF', // JPEG
    'GIF8', // GIF
    'PK\x03\x04', // ZIP
    '\x1F\x8B', // GZIP
    '%PDF', // PDF
  ];

  for (const sig of binarySignatures) {
    if (trimmed.startsWith(sig)) {
      return false;
    }
  }

  return true;
}

/**
 * Load plugin code from an entryPoint URL
 *
 * @param entryPoint - URL to fetch plugin code from
 * @param maxSizeBytes - Maximum allowed code size (default from config)
 * @returns Result containing loaded plugin or error
 */
export async function loadPluginCode(
  entryPoint: string,
  maxSizeBytes: number = DEFAULT_ISOLATE_CONFIG.maxCodeSizeBytes
): Promise<PluginLoadResult> {
  // Validate URL format
  if (!isValidPluginUrl(entryPoint)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_URL',
        message: `Invalid plugin URL: ${entryPoint}. Must use HTTPS${process.env.NODE_ENV === 'development' ? ' (or HTTP in development)' : ''}.`,
      },
    };
  }

  try {
    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(entryPoint, {
        signal: controller.signal,
        headers: {
          Accept: 'text/javascript, application/javascript, text/plain, */*',
          'User-Agent': 'Commune-Plugin-Loader/1.0',
        },
      });
    } finally {
      clearTimeout(timeoutId);
    }

    // Check HTTP status
    if (!response.ok) {
      return {
        ok: false,
        error: {
          code: 'FETCH_ERROR',
          message: `Failed to fetch plugin: HTTP ${response.status} ${response.statusText}`,
          statusCode: response.status,
        },
      };
    }

    // Check content length header if available
    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = parseInt(contentLengthHeader, 10);
      if (contentLength > maxSizeBytes) {
        return {
          ok: false,
          error: {
            code: 'TOO_LARGE',
            message: `Plugin code exceeds maximum size: ${contentLength} bytes > ${maxSizeBytes} bytes limit`,
          },
        };
      }
    }

    // Read response body
    const code = await response.text();

    // Verify actual size
    const sizeBytes = new TextEncoder().encode(code).length;
    if (sizeBytes > maxSizeBytes) {
      return {
        ok: false,
        error: {
          code: 'TOO_LARGE',
          message: `Plugin code exceeds maximum size: ${sizeBytes} bytes > ${maxSizeBytes} bytes limit`,
        },
      };
    }

    // Basic syntax validation
    if (!isValidJavaScript(code)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_CODE',
          message: 'Invalid plugin code: file appears to be empty or binary',
        },
      };
    }

    // Compute content hash for caching
    const contentHash = await computeHash(code);

    const loadedPlugin: LoadedPlugin = {
      code,
      entryPoint,
      fetchedAt: new Date(),
      contentHash,
      sizeBytes,
    };

    return { ok: true, value: loadedPlugin };
  } catch (error) {
    // Handle abort (timeout)
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        ok: false,
        error: {
          code: 'TIMEOUT',
          message: `Plugin fetch timed out after ${FETCH_TIMEOUT_MS}ms`,
        },
      };
    }

    // Handle network errors
    if (error instanceof TypeError && error.message.includes('fetch')) {
      return {
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: `Network error fetching plugin: ${error.message}`,
        },
      };
    }

    // Generic error
    return {
      ok: false,
      error: {
        code: 'FETCH_ERROR',
        message: `Failed to load plugin: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
}

/**
 * Validate plugin code structure (called after loading)
 * Checks for required exports and disallowed patterns
 *
 * Security: Blocks dangerous JavaScript patterns that could bypass the sandbox
 */
export function validatePluginCode(code: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Check for disallowed patterns
  // These patterns detect various ways to execute arbitrary code
  const disallowedPatterns = [
    // eval variations
    { pattern: /\beval\s*\(/, message: 'eval() is not allowed in plugins' },
    { pattern: /\beval\s*`/, message: 'eval with template literals is not allowed' },
    { pattern: /\(\s*0\s*,\s*eval\s*\)/, message: 'Indirect eval is not allowed' },
    { pattern: /\[\s*['"]eval['"]\s*\]/, message: 'eval property access is not allowed' },
    { pattern: /globalThis\s*\.\s*eval/, message: 'globalThis.eval is not allowed' },
    { pattern: /window\s*\.\s*eval/, message: 'window.eval is not allowed' },

    // Function constructor variations
    { pattern: /\bFunction\s*\(/, message: 'Function constructor is not allowed' },
    { pattern: /\bnew\s+Function\b/, message: 'new Function is not allowed' },
    { pattern: /\[\s*['"]Function['"]\s*\]/, message: 'Function property access is not allowed' },

    // Dynamic imports
    {
      pattern: /\bimport\s*\(\s*[^)]*\bhttp/i,
      message: 'Dynamic imports from URLs are not allowed',
    },
    { pattern: /\bimport\s*\(/, message: 'Dynamic import() is not allowed in plugins' },

    // CommonJS
    { pattern: /\brequire\s*\(/, message: 'CommonJS require() is not allowed, use ES imports' },

    // WebAssembly (could bypass sandbox)
    { pattern: /\bWebAssembly\b/, message: 'WebAssembly is not allowed in plugins' },

    // Dangerous globals that shouldn't be accessed
    { pattern: /\bprocess\s*\./, message: 'process object access is not allowed' },
    { pattern: /\b__dirname\b/, message: '__dirname is not allowed' },
    { pattern: /\b__filename\b/, message: '__filename is not allowed' },

    // setTimeout/setInterval with string argument (code execution)
    {
      pattern: /\bsetTimeout\s*\(\s*['"`]/,
      message: 'setTimeout with string argument is not allowed',
    },
    {
      pattern: /\bsetInterval\s*\(\s*['"`]/,
      message: 'setInterval with string argument is not allowed',
    },
  ];

  for (const { pattern, message } of disallowedPatterns) {
    if (pattern.test(code)) {
      errors.push(message);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
