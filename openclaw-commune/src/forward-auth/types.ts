/**
 * Forward-auth provider interface — extensible abstraction for SSO gateways.
 *
 * When Commune is deployed behind a reverse proxy with forward-auth (e.g.,
 * Authentik, Authelia, Keycloak), API clients must present credentials that
 * satisfy the SSO layer before requests reach the Commune gateway.
 *
 * Providers implement this interface to obtain and refresh tokens/cookies
 * for the configured SSO solution.
 */

/**
 * Headers that a forward-auth provider injects into every outbound request.
 * These are added alongside the Commune Bearer token.
 */
export type ForwardAuthHeaders = Record<string, string>;

/**
 * Base configuration shared by all forward-auth providers.
 */
export interface ForwardAuthConfigBase {
  /** Provider type identifier (e.g., "authentik"). */
  provider: string;
  /** Whether forward-auth is enabled. Default: true when config block exists. */
  enabled?: boolean;
}

/**
 * Authentik-specific configuration for OAuth2 client credentials flow.
 */
export interface AuthentikForwardAuthConfig extends ForwardAuthConfigBase {
  provider: "authentik";
  /** Authentik token endpoint URL (e.g., https://auth.example.com/application/o/token/) */
  tokenUrl: string;
  /** OAuth2 client ID from Authentik application */
  clientId: string;
  /** OAuth2 client secret from Authentik application */
  clientSecret: string;
  /** OAuth2 scopes to request. Default: ["openid"] */
  scopes?: string[];
}

/**
 * Union of all supported forward-auth configs.
 * Extend this union when adding new providers.
 */
export type ForwardAuthConfig = AuthentikForwardAuthConfig;

/**
 * A forward-auth provider instance manages token lifecycle.
 */
export interface ForwardAuthProvider {
  /** Provider type name. */
  readonly name: string;

  /**
   * Obtain the current set of headers to inject.
   * May trigger a token refresh if the current token is expired or missing.
   * Throws if authentication fails.
   */
  getHeaders(): Promise<ForwardAuthHeaders>;

  /**
   * Force a token refresh regardless of expiry state.
   * Useful after receiving a 401 from the upstream.
   */
  refresh(): Promise<void>;

  /**
   * Clean up resources (timers, etc.).
   */
  dispose(): void;
}
