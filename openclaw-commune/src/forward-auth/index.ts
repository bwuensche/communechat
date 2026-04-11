/**
 * Forward-auth provider factory and config resolution.
 *
 * Entry point for the forward-auth subsystem. Resolves configuration
 * from the OpenClaw config and creates the appropriate provider.
 */
import type {
  ForwardAuthConfig,
  ForwardAuthProvider,
  AuthentikForwardAuthConfig,
} from "./types.js";
import { createAuthentikProvider } from "./authentik.js";

export { createAuthentikProvider } from "./authentik.js";
export type { AuthentikProvider } from "./authentik.js";
export type {
  ForwardAuthConfig,
  ForwardAuthProvider,
  ForwardAuthHeaders,
  AuthentikForwardAuthConfig,
} from "./types.js";

/**
 * Create a forward-auth provider from configuration.
 * Throws for unsupported provider types.
 */
export function createForwardAuthProvider(
  config: ForwardAuthConfig,
): ForwardAuthProvider {
  switch (config.provider) {
    case "authentik":
      return createAuthentikProvider(config);
    default:
      throw new Error(
        `Unsupported forward-auth provider: "${(config as { provider: string }).provider}". ` +
          `Supported providers: authentik`,
      );
  }
}

/**
 * Resolve forward-auth configuration from the OpenClaw config object.
 * Returns null if forward-auth is not configured or is explicitly disabled.
 *
 * Config location: channels.commune.forwardAuth
 * Env var fallbacks:
 *   - COMMUNE_FORWARD_AUTH_TOKEN_URL
 *   - COMMUNE_FORWARD_AUTH_CLIENT_ID
 *   - COMMUNE_FORWARD_AUTH_CLIENT_SECRET
 */
export function resolveForwardAuthConfig(
  cfg: Record<string, unknown>,
): ForwardAuthConfig | null {
  const channels = cfg.channels as Record<string, unknown> | undefined;
  const commune = channels?.commune as Record<string, unknown> | undefined;
  const raw = commune?.forwardAuth as Partial<ForwardAuthConfig> | undefined;

  if (!raw) return null;

  // Default enabled to true when config block exists
  const enabled = raw.enabled ?? true;
  if (!enabled) return null;

  const provider = raw.provider ?? "authentik";

  if (provider === "authentik") {
    const authentikRaw = raw as Partial<AuthentikForwardAuthConfig>;
    const tokenUrl =
      authentikRaw.tokenUrl ?? process.env.COMMUNE_FORWARD_AUTH_TOKEN_URL ?? "";
    const clientId =
      authentikRaw.clientId ?? process.env.COMMUNE_FORWARD_AUTH_CLIENT_ID ?? "";
    const clientSecret =
      authentikRaw.clientSecret ??
      process.env.COMMUNE_FORWARD_AUTH_CLIENT_SECRET ??
      "";

    if (!tokenUrl) {
      throw new Error(
        "Forward-auth: tokenUrl is required. Set channels.commune.forwardAuth.tokenUrl or COMMUNE_FORWARD_AUTH_TOKEN_URL.",
      );
    }
    if (!clientId) {
      throw new Error(
        "Forward-auth: clientId is required. Set channels.commune.forwardAuth.clientId or COMMUNE_FORWARD_AUTH_CLIENT_ID.",
      );
    }
    if (!clientSecret) {
      throw new Error(
        "Forward-auth: clientSecret is required. Set channels.commune.forwardAuth.clientSecret or COMMUNE_FORWARD_AUTH_CLIENT_SECRET.",
      );
    }

    return {
      provider: "authentik",
      enabled: true,
      tokenUrl,
      clientId,
      clientSecret,
      scopes: authentikRaw.scopes,
    };
  }

  throw new Error(
    `Unsupported forward-auth provider: "${provider}". Supported providers: authentik`,
  );
}
