// TestAuthClient - simulates browser authentication with cookie and CSRF handling
// Used for integration tests that need to test auth flows end-to-end

import { getClientPasswordHash } from "./factories/user-factory";

// Cookie names (must match apps/gateway/src/lib/cookies.ts)
const ACCESS_TOKEN_COOKIE = "access_token";
const REFRESH_TOKEN_COOKIE = "refresh_token";
const CSRF_TOKEN_COOKIE = "csrf_token";
const CSRF_HEADER = "X-CSRF-Token";

interface CookieEntry {
  value: string;
  path: string;
  expires?: Date;
}

/**
 * TestAuthClient simulates a browser's cookie jar and CSRF token handling.
 * It maintains cookies across requests and automatically includes CSRF tokens.
 */
export class TestAuthClient {
  private cookieJar: Map<string, CookieEntry> = new Map();
  private baseUrl: string;

  constructor(baseUrl: string = "http://localhost:3000") {
    this.baseUrl = baseUrl;
  }

  /**
   * Login with email and password
   * Handles the client-side password hashing that the real client does
   */
  async login(email: string, password: string): Promise<Response> {
    // Hash password client-side (SHA-256) like the real client does
    const clientHash = getClientPasswordHash(password);

    const response = await this.post("/api/v1/auth/login", {
      email,
      password: clientHash,
    });

    return response;
  }

  /**
   * Logout the current user
   */
  async logout(): Promise<Response> {
    const response = await this.post("/api/v1/auth/logout", {});
    return response;
  }

  /**
   * Refresh the access token using the refresh token cookie
   */
  async refresh(): Promise<Response> {
    const response = await this.post("/api/v1/auth/refresh", {});
    return response;
  }

  /**
   * Make a GET request with cookies
   */
  async get(endpoint: string): Promise<Response> {
    const url = this.buildUrl(endpoint);
    const headers = this.buildHeaders();

    const response = await fetch(url, {
      method: "GET",
      headers,
    });

    this.handleSetCookies(response);
    return response;
  }

  /**
   * Make a POST request with cookies and CSRF token
   */
  async post(endpoint: string, body: object): Promise<Response> {
    const url = this.buildUrl(endpoint);
    const headers = this.buildHeaders();
    headers["Content-Type"] = "application/json";

    // Include CSRF token in header for non-auth POST requests
    const csrfToken = this.getCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    this.handleSetCookies(response);
    return response;
  }

  /**
   * Make a PUT request with cookies and CSRF token
   */
  async put(endpoint: string, body?: object): Promise<Response> {
    const url = this.buildUrl(endpoint);
    const headers = this.buildHeaders();

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const csrfToken = this.getCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }

    const response = await fetch(url, {
      method: "PUT",
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    this.handleSetCookies(response);
    return response;
  }

  /**
   * Make a PATCH request with cookies and CSRF token
   */
  async patch(endpoint: string, body: object): Promise<Response> {
    const url = this.buildUrl(endpoint);
    const headers = this.buildHeaders();
    headers["Content-Type"] = "application/json";

    const csrfToken = this.getCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }

    const response = await fetch(url, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    });

    this.handleSetCookies(response);
    return response;
  }

  /**
   * Make a DELETE request with cookies and CSRF token
   */
  async delete(endpoint: string): Promise<Response> {
    const url = this.buildUrl(endpoint);
    const headers = this.buildHeaders();

    const csrfToken = this.getCsrfToken();
    if (csrfToken) {
      headers[CSRF_HEADER] = csrfToken;
    }

    const response = await fetch(url, {
      method: "DELETE",
      headers,
    });

    this.handleSetCookies(response);
    return response;
  }

  /**
   * Get the current CSRF token from cookies
   */
  getCsrfToken(): string | null {
    const cookie = this.cookieJar.get(CSRF_TOKEN_COOKIE);
    return cookie?.value ?? null;
  }

  /**
   * Manually clear the CSRF token (for testing CSRF validation)
   */
  clearCsrfToken(): void {
    this.cookieJar.delete(CSRF_TOKEN_COOKIE);
  }

  /**
   * Clear all cookies (simulates closing browser)
   */
  clearAllCookies(): void {
    this.cookieJar.clear();
  }

  /**
   * Check if user is logged in (has access token cookie)
   */
  isLoggedIn(): boolean {
    return this.cookieJar.has(ACCESS_TOKEN_COOKIE);
  }

  /**
   * Get the current access token (for debugging)
   */
  getAccessToken(): string | null {
    const cookie = this.cookieJar.get(ACCESS_TOKEN_COOKIE);
    return cookie?.value ?? null;
  }

  /**
   * Get the current refresh token (for debugging)
   */
  getRefreshToken(): string | null {
    const cookie = this.cookieJar.get(REFRESH_TOKEN_COOKIE);
    return cookie?.value ?? null;
  }

  /**
   * Get the Cookie header string for manual requests (e.g., fetch with FormData)
   */
  getCookieHeader(): string {
    const cookieParts: string[] = [];
    for (const [name, entry] of this.cookieJar) {
      // Skip expired cookies
      if (entry.expires && entry.expires < new Date()) {
        this.cookieJar.delete(name);
        continue;
      }
      cookieParts.push(`${name}=${encodeURIComponent(entry.value)}`);
    }
    return cookieParts.join("; ");
  }

  /**
   * Build full URL from endpoint
   */
  private buildUrl(endpoint: string): string {
    if (endpoint.startsWith("http")) {
      return endpoint;
    }
    return `${this.baseUrl}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
  }

  /**
   * Build request headers including Cookie header
   */
  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {};

    // Build Cookie header from cookie jar
    const cookieParts: string[] = [];
    for (const [name, entry] of this.cookieJar) {
      // Skip expired cookies
      if (entry.expires && entry.expires < new Date()) {
        this.cookieJar.delete(name);
        continue;
      }
      cookieParts.push(`${name}=${encodeURIComponent(entry.value)}`);
    }

    if (cookieParts.length > 0) {
      headers["Cookie"] = cookieParts.join("; ");
    }

    return headers;
  }

  /**
   * Handle Set-Cookie headers from response
   */
  private handleSetCookies(response: Response): void {
    // Get all Set-Cookie headers - make a mutable copy
    let setCookieHeaders: string[] = [];

    // Try getSetCookie() first (Node.js 20+)
    const getSetCookieResult = response.headers.getSetCookie?.();
    if (getSetCookieResult && getSetCookieResult.length > 0) {
      setCookieHeaders = [...getSetCookieResult];
    }

    // Fallback for environments without getSetCookie or if it returned empty
    if (setCookieHeaders.length === 0) {
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) {
        // Split by comma+space followed by word char (handles multiple cookies)
        // This regex looks for ", " followed by a cookie name pattern
        setCookieHeaders = setCookie.split(/,\s*(?=[a-zA-Z_][a-zA-Z0-9_]*=)/);
      }
    }

    for (const header of setCookieHeaders) {
      this.parseCookie(header);
    }
  }

  /**
   * Parse a Set-Cookie header and store in cookie jar
   */
  private parseCookie(header: string): void {
    const parts = header.split(";").map((p) => p.trim());
    const [nameValue] = parts;

    if (!nameValue) return;

    const [name, ...valueParts] = nameValue.split("=");
    if (!name) return;

    const value = decodeURIComponent(valueParts.join("="));

    // Parse attributes
    let path = "/";
    let expires: Date | undefined;
    let maxAge: number | undefined;

    for (const part of parts.slice(1)) {
      const [attrName, attrValue] = part.split("=");
      const lowerAttr = attrName?.toLowerCase();

      if (lowerAttr === "path" && attrValue) {
        path = attrValue;
      } else if (lowerAttr === "max-age" && attrValue) {
        maxAge = parseInt(attrValue, 10);
      } else if (lowerAttr === "expires" && attrValue) {
        expires = new Date(attrValue);
      }
    }

    // Handle Max-Age (takes precedence over Expires)
    if (maxAge !== undefined) {
      if (maxAge <= 0) {
        // Delete cookie
        this.cookieJar.delete(name);
        return;
      }
      expires = new Date(Date.now() + maxAge * 1000);
    }

    // Store cookie
    this.cookieJar.set(name, { value, path, expires });
  }
}

/**
 * Create a new TestAuthClient instance
 */
export function createTestAuthClient(baseUrl?: string): TestAuthClient {
  return new TestAuthClient(baseUrl);
}
