/**
 * ACP (Agent Communication Protocol) binding resolution for the Commune plugin.
 *
 * Parses ACP bindings from the OpenClaw config `bindings[]` array, resolves
 * conversations to bound sessions, and generates deterministic session keys
 * matching the OpenClaw convention.
 */
import { createHash } from "node:crypto";
import type {
  OpenClawConfig,
  AcpBindingConfig,
  AcpBindingResult,
  ConfiguredAcpBindingSpec,
} from "./types/plugin-sdk.js";

// ─── Binding Parsing ────────────────────────────────────────────────

/**
 * Extract ACP bindings relevant to the Commune channel from the OpenClaw config.
 * Returns only entries where `type === "acp"` and `match.channel === "commune"`.
 */
export function parseCommuneAcpBindings(
  cfg: OpenClawConfig,
): AcpBindingConfig[] {
  const bindings = (cfg as Record<string, unknown>).bindings;
  if (!Array.isArray(bindings)) return [];

  return bindings.filter((b: unknown): b is AcpBindingConfig => {
    if (typeof b !== "object" || b === null) return false;
    const obj = b as Record<string, unknown>;
    if (obj.type !== "acp" || typeof obj.agentId !== "string") return false;

    const match = obj.match;
    if (typeof match !== "object" || match === null) return false;
    const m = match as Record<string, unknown>;
    if (m.channel !== "commune" || typeof m.accountId !== "string")
      return false;

    const peer = m.peer;
    if (typeof peer !== "object" || peer === null) return false;
    const p = peer as Record<string, unknown>;
    if (typeof p.id !== "string") return false;
    if (!["channel", "dm", "thread"].includes(p.kind as string)) return false;

    return true;
  });
}

// ─── Binding Resolution ─────────────────────────────────────────────

/**
 * Resolve an ACP binding for a specific Commune conversation.
 *
 * Matches against channel, accountId, peer kind, and peer ID.
 * Returns `{ bound: true, sessionKey, ... }` if a binding matches,
 * or `{ bound: false }` if no binding applies.
 */
export function resolveAcpBinding(
  bindings: AcpBindingConfig[],
  accountId: string,
  conversationId: string,
  conversationKind: "channel" | "dm" | "thread",
): AcpBindingResult {
  const match = bindings.find(
    (b) =>
      b.match.accountId === accountId &&
      b.match.peer.kind === conversationKind &&
      b.match.peer.id === conversationId,
  );

  if (!match) return { bound: false };

  const spec: ConfiguredAcpBindingSpec = {
    channel: "commune",
    accountId,
    conversationId,
    agentId: match.agentId,
    mode: match.acp?.mode ?? "persistent",
    cwd: match.acp?.cwd,
    backend: match.acp?.backend,
    label: match.acp?.label,
  };

  return {
    bound: true,
    sessionKey: buildAcpSessionKey(spec),
    agentId: match.agentId,
    accountId,
    label: match.acp?.label,
    spec,
  };
}

// ─── Session Key Generation ─────────────────────────────────────────

/**
 * Build a deterministic ACP session key matching the OpenClaw convention.
 *
 * Format: `agent:{agentId}:acp:binding:commune:{accountId}:{hash16}`
 * Where hash16 = first 16 hex chars of SHA256(`commune:{accountId}:{conversationId}`).
 */
export function buildAcpSessionKey(spec: ConfiguredAcpBindingSpec): string {
  const hash = createHash("sha256")
    .update(`${spec.channel}:${spec.accountId}:${spec.conversationId}`)
    .digest("hex")
    .slice(0, 16);
  return `agent:${spec.agentId}:acp:binding:${spec.channel}:${spec.accountId}:${hash}`;
}

/**
 * Parse an ACP session key back to its components.
 * Returns null if the key doesn't match the expected format.
 */
export function parseAcpSessionKey(
  key: string,
): { agentId: string; accountId: string; hash: string } | null {
  const m = key.match(
    /^agent:([^:]+):acp:binding:commune:([^:]+):([a-f0-9]{16})$/,
  );
  if (!m) return null;
  return { agentId: m[1], accountId: m[2], hash: m[3] };
}

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * Check whether a conversation is ACP-bound in the given config.
 * Convenience wrapper around parseCommuneAcpBindings + resolveAcpBinding.
 */
export function isAcpBound(
  cfg: OpenClawConfig,
  accountId: string,
  conversationId: string,
  conversationKind: "channel" | "dm" | "thread",
): boolean {
  const bindings = parseCommuneAcpBindings(cfg);
  if (bindings.length === 0) return false;
  const result = resolveAcpBinding(
    bindings,
    accountId,
    conversationId,
    conversationKind,
  );
  return result.bound;
}
