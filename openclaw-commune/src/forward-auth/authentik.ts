/**
 * Authentik forward-auth provider — OAuth2 client credentials flow.
 *
 * Obtains a JWT from Authentik's token endpoint using client credentials.
 * The JWT is injected as an X-Authentik-Authorization header so Traefik's
 * forward-auth middleware passes the request through to Commune.
 */
import type {
  AuthentikForwardAuthConfig,
  ForwardAuthHeaders,
  ForwardAuthProvider,
} from "./types.js";
import { validateUrl, httpError } from "../runtime.js";

const EXPIRY_BUFFER_MS = 60_000;
const TOKEN_FETCH_TIMEOUT_MS = 15_000;

interface TokenState {
  accessToken: string;
  expiresAt: number; // epoch ms
}

export type AuthentikProvider = ForwardAuthProvider;

export function createAuthentikProvider(
  config: AuthentikForwardAuthConfig,
): AuthentikProvider {
  // Validate tokenUrl at construction time to catch SSRF misconfig early
  validateUrl(config.tokenUrl);

  let tokenState: TokenState | null = null;
  let refreshPromise: Promise<TokenState> | null = null;

  const scopes = config.scopes ?? ["openid"];

  async function fetchToken(): Promise<TokenState> {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      scope: scopes.join(" "),
    });

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      TOKEN_FETCH_TIMEOUT_MS,
    );

    try {
      const res = await globalThis.fetch(config.tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        signal: controller.signal,
      });

      if (!res.ok) {
        const text = await res.text();
        throw httpError("Forward-auth token request", res.status, text);
      }

      const data = (await res.json()) as {
        access_token: string;
        token_type: string;
        expires_in: number;
      };

      return {
        accessToken: data.access_token,
        expiresAt: Date.now() + data.expires_in * 1000 - EXPIRY_BUFFER_MS,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  function isExpired(): boolean {
    if (!tokenState) return true;
    return Date.now() >= tokenState.expiresAt;
  }

  /** Coalesce concurrent refreshes behind a single in-flight promise. */
  async function getValidToken(): Promise<TokenState> {
    if (!isExpired()) return tokenState!;
    if (refreshPromise) return refreshPromise;
    refreshPromise = fetchToken().finally(() => {
      refreshPromise = null;
    });
    tokenState = await refreshPromise;
    return tokenState;
  }

  return {
    name: "authentik",

    async getHeaders(): Promise<ForwardAuthHeaders> {
      const state = await getValidToken();
      // Return final header name — no remapping needed by callers
      return {
        "X-Authentik-Authorization": `Bearer ${state.accessToken}`,
      };
    },

    async refresh(): Promise<void> {
      refreshPromise = null;
      tokenState = await fetchToken();
    },

    dispose(): void {
      tokenState = null;
      refreshPromise = null;
    },
  };
}
