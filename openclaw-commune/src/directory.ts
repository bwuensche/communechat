/**
 * Directory — self, peers, and groups lookups.
 */
import type { CommuneRuntime } from "./runtime.js";
import type {
  PluginAPI,
  Peer,
  Group,
  DirectoryParams,
} from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";

/**
 * Get the current user's info for a given account.
 * Caches the result in runtime.cache.selfInfo.
 */
export async function self(
  runtime: CommuneRuntime,
  accountId: string,
): Promise<Peer> {
  // Check cache first
  const cached = runtime.cache.selfInfo.get(accountId);
  if (cached) return cached;

  const response = await runtime.http.fetch(accountId, "users/@me", {
    method: "GET",
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to get self: ${response.status} ${body}`);
  }

  const data = await response.json();
  const peer: Peer = {
    id: data.id,
    username: data.username,
    displayName: data.displayName ?? data.username,
    avatarUrl: data.avatarUrl ?? undefined,
    status: data.status ?? "online",
  };

  runtime.cache.selfInfo.set(accountId, peer);
  return peer;
}

/**
 * List peers — uses config-based user lists or live API.
 */
export async function listPeers(
  runtime: CommuneRuntime,
  api: PluginAPI,
  params: DirectoryParams,
): Promise<Peer[]> {
  const config = getChannelConfig(api);

  // If a serverId is specified and we have config for it, use config-based listing
  if (params.serverId && config.servers[params.serverId]) {
    const serverEntry = config.servers[params.serverId];
    if (serverEntry.users.length > 0) {
      return serverEntry.users.map((userId) => ({
        id: userId,
        username: userId,
      }));
    }
  }

  // Fall back to live API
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
  api: PluginAPI,
  params: DirectoryParams,
): Promise<Group[]> {
  const config = getChannelConfig(api);

  // Config-based: return configured servers as groups
  if (!params.serverId) {
    const groups: Group[] = Object.entries(config.servers).map(
      ([serverId, _entry]) => ({
        id: serverId,
        name: serverId,
        type: "server" as const,
      }),
    );

    if (groups.length > 0) return groups;

    // Fall back to live API
    return listServersLive(runtime);
  }

  // If serverId given, list channels for that server
  if (config.servers[params.serverId]) {
    const serverEntry = config.servers[params.serverId];
    const groups: Group[] = Object.entries(serverEntry.channels).map(
      ([channelId, channelEntry]) => ({
        id: channelId,
        name: channelId,
        type: "channel" as const,
        parentId: params.serverId,
      }),
    );

    if (groups.length > 0) return groups;
  }

  // Fall back to live API for channels
  return listChannelsLive(runtime, params.serverId!);
}

// ─── Live API Calls ─────────────────────────────────────────────────

async function listPeersLive(
  runtime: CommuneRuntime,
  params: DirectoryParams,
): Promise<Peer[]> {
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
    throw new Error(`Failed to list peers: ${response.status} ${body}`);
  }

  const data = await response.json();
  const members = Array.isArray(data) ? data : (data.members ?? []);

  return members.map((m: Record<string, unknown>) => ({
    id: (m.id ?? m.userId) as string,
    username: (m.username ?? m.displayName ?? "unknown") as string,
    displayName: (m.displayName as string) ?? undefined,
    avatarUrl: (m.avatarUrl as string) ?? undefined,
    status: (m.status as Peer["status"]) ?? undefined,
  }));
}

async function listServersLive(runtime: CommuneRuntime): Promise<Group[]> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(accountId, "servers", {
    method: "GET",
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to list servers: ${response.status} ${body}`);
  }

  const data = await response.json();
  const servers = Array.isArray(data) ? data : (data.servers ?? []);

  return servers.map((s: Record<string, unknown>) => ({
    id: s.id as string,
    name: (s.name ?? s.id) as string,
    type: "server" as const,
    memberCount: (s.memberCount as number) ?? undefined,
  }));
}

async function listChannelsLive(
  runtime: CommuneRuntime,
  serverId: string,
): Promise<Group[]> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(
    accountId,
    `servers/${encodeURIComponent(serverId)}/channels`,
    { method: "GET" },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to list channels: ${response.status} ${body}`);
  }

  const data = await response.json();
  const channels = Array.isArray(data) ? data : (data.channels ?? []);

  return channels.map((ch: Record<string, unknown>) => ({
    id: ch.id as string,
    name: (ch.name ?? ch.id) as string,
    type: "channel" as const,
    parentId: serverId,
  }));
}

// ─── Helpers ────────────────────────────────────────────────────────

function getDefaultAccountId(runtime: CommuneRuntime): string {
  const firstWs = runtime.ws.keys().next();
  if (!firstWs.done) return firstWs.value;

  const firstSelf = runtime.cache.selfInfo.keys().next();
  if (!firstSelf.done) return firstSelf.value;

  throw new Error("No Commune account connected");
}
