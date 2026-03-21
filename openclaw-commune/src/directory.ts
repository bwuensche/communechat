/**
 * Directory — self, peers, and groups lookups.
 * Returns ChannelDirectoryEntry[] matching the OpenClaw SDK directory adapter.
 */
import type { CommuneRuntime } from "./runtime.js";
import { httpError, getDefaultAccountId } from "./runtime.js";
import type {
  PluginAPI,
  ChannelDirectoryEntry,
  DirectoryParams,
  OpenClawConfig,
} from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";

/**
 * Get the current user's info for a given account.
 * Caches the result in runtime.cache.selfInfo.
 */
export async function self(
  runtime: CommuneRuntime,
  accountId: string,
): Promise<ChannelDirectoryEntry> {
  const cached = runtime.cache.selfInfo.get(accountId);
  if (cached) return cached;

  const response = await runtime.http.fetch(accountId, "users/@me", {
    method: "GET",
  });

  if (!response.ok) {
    const body = await response.text();
    throw httpError("Failed to get self", response.status, body);
  }

  const raw = await response.json();
  const data = raw.data ?? raw;
  const entry: ChannelDirectoryEntry = {
    kind: "user",
    id: data.id,
    name: data.displayName ?? data.username,
    handle: data.username,
    avatarUrl: data.avatarUrl ?? undefined,
  };

  runtime.cache.selfInfo.set(accountId, entry);
  return entry;
}

/**
 * List peers — uses config-based user lists or live API.
 */
export async function listPeers(
  runtime: CommuneRuntime,
  cfg: OpenClawConfig,
  params: DirectoryParams,
): Promise<ChannelDirectoryEntry[]> {
  const config = getChannelConfig(cfg);

  if (params.serverId && config.servers[params.serverId]) {
    const serverEntry = config.servers[params.serverId];
    if (serverEntry.users.length > 0) {
      return serverEntry.users.map((userId) => ({
        kind: "user" as const,
        id: userId,
        name: userId,
      }));
    }
  }

  if (params.serverId) {
    return listPeersLive(runtime, params);
  }

  return [];
}

/**
 * List groups — uses config-based server/channel lists or live API.
 */
export async function listGroups(
  runtime: CommuneRuntime,
  cfg: OpenClawConfig,
  params: DirectoryParams,
): Promise<ChannelDirectoryEntry[]> {
  const config = getChannelConfig(cfg);

  if (!params.serverId) {
    const groups: ChannelDirectoryEntry[] = Object.entries(config.servers).map(
      ([serverId]) => ({
        kind: "group" as const,
        id: serverId,
        name: serverId,
      }),
    );

    if (groups.length > 0) return groups;
    return listServersLive(runtime);
  }

  if (config.servers[params.serverId]) {
    const serverEntry = config.servers[params.serverId];
    const groups: ChannelDirectoryEntry[] = Object.entries(
      serverEntry.channels,
    ).map(([channelId]) => ({
      kind: "channel" as const,
      id: channelId,
      name: channelId,
    }));

    if (groups.length > 0) return groups;
  }

  return listChannelsLive(runtime, params.serverId);
}

// ─── Live API Calls ─────────────────────────────────────────────────

async function listPeersLive(
  runtime: CommuneRuntime,
  params: DirectoryParams,
): Promise<ChannelDirectoryEntry[]> {
  const accountId = getDefaultAccountId(runtime);
  const queryParams = new URLSearchParams();
  if (params.limit) queryParams.set("limit", String(params.limit));
  if (params.cursor) queryParams.set("cursor", params.cursor);

  const query = queryParams.toString();
  const path = `servers/${encodeURIComponent(params.serverId!)}/members${query ? `?${query}` : ""}`;

  const response = await runtime.http.fetch(accountId, path, {
    method: "GET",
  });

  if (!response.ok) {
    const body = await response.text();
    throw httpError("Failed to list peers", response.status, body);
  }

  const data = await response.json();
  const members = Array.isArray(data) ? data : (data.members ?? []);

  return members.map((m: Record<string, unknown>) => ({
    kind: "user" as const,
    id: String(m.id ?? m.userId ?? ""),
    name: String(m.displayName ?? m.username ?? "unknown"),
    handle: typeof m.username === "string" ? m.username : undefined,
    avatarUrl: typeof m.avatarUrl === "string" ? m.avatarUrl : undefined,
  }));
}

async function listServersLive(
  runtime: CommuneRuntime,
): Promise<ChannelDirectoryEntry[]> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(accountId, "servers", {
    method: "GET",
  });

  if (!response.ok) {
    const body = await response.text();
    throw httpError("Failed to list servers", response.status, body);
  }

  const data = await response.json();
  const servers = Array.isArray(data) ? data : (data.servers ?? []);

  return servers.map((s: Record<string, unknown>) => ({
    kind: "group" as const,
    id: String(s.id ?? ""),
    name: String(s.name ?? s.id ?? ""),
  }));
}

async function listChannelsLive(
  runtime: CommuneRuntime,
  serverId: string,
): Promise<ChannelDirectoryEntry[]> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(
    accountId,
    `servers/${encodeURIComponent(serverId)}/channels`,
    { method: "GET" },
  );

  if (!response.ok) {
    const body = await response.text();
    throw httpError("Failed to list channels", response.status, body);
  }

  const data = await response.json();
  const channels = Array.isArray(data) ? data : (data.channels ?? []);

  return channels.map((ch: Record<string, unknown>) => ({
    kind: "channel" as const,
    id: String(ch.id ?? ""),
    name: String(ch.name ?? ch.id ?? ""),
  }));
}
