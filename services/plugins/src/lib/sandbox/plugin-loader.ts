// Plugin Loader for F020d - Fetches and validates plugin code from entryPoint URLs

import type { PluginLoadResult, PluginLoadError, LoadedPlugin } from './types';
import { DEFAULT_ISOLATE_CONFIG } from './types';

/** Timeout for fetching plugin code */
const FETCH_TIMEOUT_MS = 10000; // 10 seconds

/** Allowed URL protocols */
const ALLOWED_PROTOCOLS = ['https:'];

/** In development, also allow http for local testing */
const DEV_ALLOWED_PROTOCOLS = ['https:', 'http:'];

/**
 * Validate that a URL is allowed for plugin loading
 */
export function isValidPluginUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const allowedProtocols =
      process.env.NODE_ENV === 'development' ? DEV_ALLOWED_PROTOCOLS : ALLOWED_PROTOCOLS;
    return allowedProtocols.includes(parsed.protocol);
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
 */
export function validatePluginCode(code: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  // Check for disallowed patterns
  const disallowedPatterns = [
    { pattern: /\beval\s*\(/, message: 'eval() is not allowed in plugins' },
    { pattern: /\bFunction\s*\(/, message: 'Function constructor is not allowed in plugins' },
    {
      pattern: /\bimport\s*\(\s*[^)]*\bhttp/i,
      message: 'Dynamic imports from URLs are not allowed',
    },
    { pattern: /\brequire\s*\(/, message: 'CommonJS require() is not allowed, use ES imports' },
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
