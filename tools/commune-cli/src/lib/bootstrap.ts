// `dev bootstrap` state machine.
//
// The goal: take a fresh gateway from "nothing" to a fully provisioned e2e
// environment with ONE command. The machine is idempotent — re-running
// against an already-bootstrapped gateway exits 0 with every step reporting
// "skipped".
//
// Steps (see the plan for the exact reasoning):
//   1. verify gateway reachable (GET /health)
//   2. verify DEV_BOOTSTRAP_TOKEN is available to the CLI
//   3. ensure e2e-agent user + mint its API token atomically (POST /dev/users
//      with createApiToken) — bypasses the login → tokens.create dance, which
//      is blocked by CSRF for JWT bearers. The cmc_* token is CSRF-exempt.
//   4. ensure e2e-human user (no token needed; humans log into the web UI)
//   5. ensure bootstrap server (`commune-cli dev`) via the cmc_* token
//   6. ensure #general channel via the cmc_* token
//   7. final profile.json write (incremental writes happen throughout)
//   8. smoke test: GET /users/@me with the API token
//
// Each step emits an NDJSON progress event on stderr via writeProgress().
// On failure the caller returns an envelope that includes the list of
// completed step numbers so the next invocation can resume.

import { getClientPasswordHash } from "@commune/utils/password";

import { CliClient } from "./client";
import { CliError } from "./errors";
import { writeProgress } from "./output";
import {
  checkGitignore,
  getProfileLocation,
  saveProfile,
  type ProfileLocation,
} from "./profile";

export interface BootstrapOptions {
  devBootstrapToken: string;
  apiUrl: string;
  profileName?: string;
  fresh?: boolean;
  location?: ProfileLocation;
}

export interface BootstrapResult {
  ok: true;
  profile: string;
  userId: string;
  email: string;
  token: string;
  serverId: string;
  channelId: string;
  completedSteps: number[];
  skippedSteps: number[];
}

// Deterministic identities — if you change these, update the SKILL.md too.
export const E2E_AGENT_EMAIL = "e2e-agent@test.local";
export const E2E_AGENT_USERNAME = "e2e_agent";
export const E2E_AGENT_PASSWORD = "E2eTestPassword123!";
export const E2E_HUMAN_EMAIL = "e2e-human@test.local";
export const E2E_HUMAN_USERNAME = "e2e_human";
export const E2E_HUMAN_PASSWORD = "E2eTestPassword123!";
export const BOOTSTRAP_SERVER_NAME = "commune-cli dev";
export const BOOTSTRAP_CHANNEL_NAME = "general";
export const BOOTSTRAP_TOKEN_NAME = "commune-cli-bootstrap";
// Bootstrap token scopes — must include `server:manage` and `channels:manage`
// so steps 5/6 can create a server and channel via the cmc_* token (which is
// CSRF-exempt, unlike the JWT bearer that /auth/login would return).
export const BOOTSTRAP_TOKEN_SCOPES = [
  "messages:send",
  "messages:read",
  "channels:read",
  "channels:manage",
  "server:manage",
  "members:manage",
  "ws:connect",
];

export async function runBootstrap(
  opts: BootstrapOptions,
): Promise<BootstrapResult> {
  const location = opts.location ?? getProfileLocation();
  const profileName = opts.profileName ?? "dev";
  const completed: number[] = [];
  const skipped: number[] = [];

  // Non-fatal: warn if .commune-cli/ is not gitignored.
  const gitignoreWarning = await checkGitignore(location);
  if (gitignoreWarning) {
    writeProgress({
      step: "self-test: .gitignore",
      status: "ok",
      details: { warning: gitignoreWarning },
    });
  }

  // Client #1: no user token — used for unauth health check, dev/users create,
  // and /auth/login. The devBootstrapToken is injected for `useDevBootstrapToken`.
  const anonClient = new CliClient({
    apiUrl: opts.apiUrl,
    devBootstrapToken: opts.devBootstrapToken,
  });

  // Step 1 — health check.
  writeProgress({ step: "1/health", status: "started" });
  try {
    const health = await anonClient.raw<unknown>("/health");
    if (!health.ok) throw new Error("health check returned non-ok");
    writeProgress({ step: "1/health", status: "ok" });
    completed.push(1);
  } catch (err) {
    writeProgress({ step: "1/health", status: "failed" });
    throw new CliError({
      code: "E_BOOTSTRAP",
      message: `Gateway health check failed: ${(err as Error).message}`,
      hint: `Is the gateway running at ${opts.apiUrl}?`,
    });
  }

  // Step 2 — dev bootstrap token present.
  writeProgress({ step: "2/dev-token", status: "started" });
  if (!opts.devBootstrapToken) {
    writeProgress({ step: "2/dev-token", status: "failed" });
    throw new CliError({
      code: "E_AUTH",
      message: "DEV_BOOTSTRAP_TOKEN is not set",
      hint: "Export DEV_BOOTSTRAP_TOKEN on the gateway process AND pass --dev-token or set COMMUNE_DEV_BOOTSTRAP_TOKEN for the CLI.",
    });
  }
  writeProgress({ step: "2/dev-token", status: "ok" });
  completed.push(2);

  // Step 3 — ensure e2e-agent user AND mint its API token in one call.
  // Uses the find-or-create + createApiToken branch of POST /dev/users which
  // always succeeds (201 on create, 200 on existing-user) and always returns
  // a fresh cmc_* token. This bypasses the login → tokens.create flow which
  // would otherwise hit CSRF middleware (JWT bearers are not exempted).
  writeProgress({ step: "3/agent-user+token", status: "started" });
  const agentBootstrap = await ensureDevUserWithToken(anonClient, {
    email: E2E_AGENT_EMAIL,
    username: E2E_AGENT_USERNAME,
    password: E2E_AGENT_PASSWORD,
    tokenName: BOOTSTRAP_TOKEN_NAME,
    tokenScopes: BOOTSTRAP_TOKEN_SCOPES,
  });
  writeProgress({
    step: "3/agent-user+token",
    status: agentBootstrap.created ? "ok" : "skipped",
    details: {
      userId: agentBootstrap.userId,
      tokenId: agentBootstrap.tokenId,
    },
  });
  if (agentBootstrap.created) completed.push(3);
  else skipped.push(3);

  // Step 4 — ensure e2e-human user. No token needed — humans log in via the
  // web app after bootstrap; the CLI just needs their user id on file.
  writeProgress({ step: "4/human-user", status: "started" });
  const humanUser = await ensureDevUser(anonClient, {
    email: E2E_HUMAN_EMAIL,
    username: E2E_HUMAN_USERNAME,
    password: E2E_HUMAN_PASSWORD,
  });
  writeProgress({
    step: "4/human-user",
    status: humanUser.created ? "ok" : "skipped",
    details: { userId: humanUser.id },
  });
  if (humanUser.created) completed.push(4);
  else skipped.push(4);

  // Incremental profile write: agent user + fresh token are now usable.
  await saveProfile(
    profileName,
    {
      apiUrl: opts.apiUrl,
      userId: agentBootstrap.userId,
      email: E2E_AGENT_EMAIL,
      token: agentBootstrap.apiToken,
    },
    location,
  );

  // Client authenticated with the cmc_* API token (CSRF-exempt, scoped).
  const tokenClient = new CliClient({
    apiUrl: opts.apiUrl,
    token: agentBootstrap.apiToken,
    devBootstrapToken: opts.devBootstrapToken,
  });

  // Step 5 — ensure bootstrap server (via cmc_* token).
  writeProgress({ step: "5/server", status: "started" });
  const server = await ensureBootstrapServer(tokenClient);
  writeProgress({
    step: "5/server",
    status: server.created ? "ok" : "skipped",
    details: { serverId: server.id },
  });
  if (server.created) completed.push(5);
  else skipped.push(5);

  // Step 6 — ensure #general channel.
  writeProgress({ step: "6/channel", status: "started" });
  const channel = await ensureBootstrapChannel(tokenClient, server.id);
  writeProgress({
    step: "6/channel",
    status: channel.created ? "ok" : "skipped",
    details: { channelId: channel.id },
  });
  if (channel.created) completed.push(6);
  else skipped.push(6);

  // Step 7 — final profile write.
  writeProgress({ step: "7/profile", status: "started" });
  await saveProfile(
    profileName,
    {
      apiUrl: opts.apiUrl,
      userId: agentBootstrap.userId,
      email: E2E_AGENT_EMAIL,
      token: agentBootstrap.apiToken,
      bootstrapServerId: server.id,
      bootstrapChannelId: channel.id,
    },
    location,
  );
  writeProgress({ step: "7/profile", status: "ok" });
  completed.push(7);

  // Step 8 — smoke test using the API token.
  writeProgress({ step: "8/smoke", status: "started" });
  try {
    await tokenClient.raw<unknown>("/api/v1/users/@me");
    writeProgress({ step: "8/smoke", status: "ok" });
    completed.push(8);
  } catch (err) {
    writeProgress({ step: "8/smoke", status: "failed" });
    throw new CliError({
      code: "E_BOOTSTRAP",
      message: `Smoke test failed: ${(err as Error).message}`,
    });
  }

  return {
    ok: true,
    profile: profileName,
    userId: agentBootstrap.userId,
    email: E2E_AGENT_EMAIL,
    token: agentBootstrap.apiToken,
    serverId: server.id,
    channelId: channel.id,
    completedSteps: completed,
    skippedSteps: skipped,
  };
}

// ---------------------------------------------------------------------------
// Step helpers. Each returns `{ created: bool, ...resource }` so the outer
// machine can report ok vs skipped.
// ---------------------------------------------------------------------------

interface EnsuredUser {
  created: boolean;
  id: string;
}

interface EnsuredUserWithToken {
  created: boolean;
  userId: string;
  apiToken: string;
  tokenId: string;
}

/**
 * Plain "create pre-verified user" helper without a token. Used for the
 * e2e-human user which doesn't need CLI credentials. Uses the legacy 409
 * fallback path to resolve the user id on idempotent re-runs.
 */
async function ensureDevUser(
  client: CliClient,
  input: { email: string; username: string; password: string },
): Promise<EnsuredUser> {
  const res = await client.rawResponse("/api/v1/dev/users", {
    method: "POST",
    useDevBootstrapToken: true,
    body: JSON.stringify({
      email: input.email,
      username: input.username,
      password: getClientPasswordHash(input.password),
    }),
    headers: { "content-type": "application/json" },
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // fall through
  }

  if (res.status === 201 || res.status === 200) {
    const user = (parsed as { user?: { id?: string } }).user;
    if (!user?.id) {
      throw new CliError({
        code: "E_BOOTSTRAP",
        message: `dev/users returned no user id (status ${res.status})`,
      });
    }
    return { created: res.status === 201, id: user.id };
  }
  if (res.status === 409) {
    const existing = (parsed as { existing?: { id?: string } }).existing;
    if (existing?.id) return { created: false, id: existing.id };
  }
  throw new CliError({
    code: "E_BOOTSTRAP",
    message:
      `dev/users ${input.email}: HTTP ${res.status} ${text || ""}`.trim(),
  });
}

/**
 * Find-or-create a dev user AND mint a fresh API token for them in one call.
 * This is the workhorse of the bootstrap path: the token returned is CSRF-
 * exempt (because it's `cmc_*`-prefixed), so the rest of the bootstrap can
 * freely call state-changing endpoints without the login → tokens-create
 * dance (which is blocked by CSRF for JWT bearers).
 */
async function ensureDevUserWithToken(
  client: CliClient,
  input: {
    email: string;
    username: string;
    password: string;
    tokenName: string;
    tokenScopes: string[];
  },
): Promise<EnsuredUserWithToken> {
  const res = await client.rawResponse("/api/v1/dev/users", {
    method: "POST",
    useDevBootstrapToken: true,
    body: JSON.stringify({
      email: input.email,
      username: input.username,
      password: getClientPasswordHash(input.password),
      createApiToken: {
        name: input.tokenName,
        scopes: input.tokenScopes,
      },
    }),
    headers: { "content-type": "application/json" },
  });
  const text = await res.text();
  if (res.status !== 200 && res.status !== 201) {
    throw new CliError({
      code: "E_BOOTSTRAP",
      message:
        `dev/users+token ${input.email}: HTTP ${res.status} ${text || ""}`.trim(),
    });
  }
  let parsed: {
    user?: { id?: string };
    created?: boolean;
    apiToken?: { id?: string; token?: string };
  } = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    // fall through — caught below
  }
  const userId = parsed.user?.id;
  const apiToken = parsed.apiToken?.token;
  const tokenId = parsed.apiToken?.id;
  if (!userId || !apiToken || !tokenId) {
    throw new CliError({
      code: "E_BOOTSTRAP",
      message:
        "dev/users+token response missing expected fields (user.id, apiToken.id, apiToken.token)",
    });
  }
  return {
    created: res.status === 201 || parsed.created === true,
    userId,
    apiToken,
    tokenId,
  };
}

interface EnsuredServer {
  created: boolean;
  id: string;
}

async function ensureBootstrapServer(
  client: CliClient,
): Promise<EnsuredServer> {
  // 1. List the caller's servers to check for an existing bootstrap server.
  const list = await client.raw<unknown>("/api/v1/servers");
  const servers = extractServerList(list.data);
  const existing = servers.find((s) => s.name === BOOTSTRAP_SERVER_NAME);
  if (existing) return { created: false, id: existing.id };

  // 2. Create via multipart (the route takes form-data for icon support).
  const form = new FormData();
  form.set("name", BOOTSTRAP_SERVER_NAME);
  form.set(
    "description",
    "Auto-created by commune-cli dev bootstrap. Safe to delete.",
  );
  const response = await client.rawResponse("/api/v1/servers", {
    method: "POST",
    body: form,
  });
  const text = await response.text();
  if (!response.ok) {
    throw new CliError({
      code: "E_BOOTSTRAP",
      message: `Failed to create bootstrap server: HTTP ${response.status} ${text}`,
    });
  }
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // fall through
  }
  const id = extractServerId(parsed);
  if (!id) {
    throw new CliError({
      code: "E_BOOTSTRAP",
      message: "Bootstrap server create returned no id",
    });
  }
  return { created: true, id };
}

function extractServerList(data: unknown): Array<{ id: string; name: string }> {
  if (Array.isArray(data)) return data as Array<{ id: string; name: string }>;
  if (data && typeof data === "object") {
    const obj = data as { servers?: unknown; value?: unknown };
    if (Array.isArray(obj.servers))
      return obj.servers as Array<{ id: string; name: string }>;
    if (Array.isArray(obj.value))
      return obj.value as Array<{ id: string; name: string }>;
  }
  return [];
}

function extractServerId(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const obj = data as Record<string, unknown>;
  if (typeof obj.id === "string") return obj.id;
  const nested = obj.server as Record<string, unknown> | undefined;
  if (nested && typeof nested.id === "string") return nested.id;
  const valued = obj.value as Record<string, unknown> | undefined;
  if (valued && typeof valued.id === "string") return valued.id;
  return undefined;
}

interface EnsuredChannel {
  created: boolean;
  id: string;
}

async function ensureBootstrapChannel(
  client: CliClient,
  serverId: string,
): Promise<EnsuredChannel> {
  // 1. List channels, check for #general.
  const list = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(serverId)}/channels`,
  );
  const found = findChannelByName(list.data, BOOTSTRAP_CHANNEL_NAME);
  if (found) return { created: false, id: found };

  // 2. Create it.
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(serverId)}/channels`,
    {
      method: "POST",
      body: JSON.stringify({ name: BOOTSTRAP_CHANNEL_NAME, type: "text" }),
      headers: { "content-type": "application/json" },
    },
  );
  const id = extractChannelId(res.data);
  if (!id) {
    throw new CliError({
      code: "E_BOOTSTRAP",
      message: "Bootstrap channel create returned no id",
    });
  }
  return { created: true, id };
}

function findChannelByName(data: unknown, name: string): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const obj = data as {
    categories?: Array<{ channels?: Array<{ id: string; name: string }> }>;
    uncategorized?: Array<{ id: string; name: string }>;
    channels?: Array<{ id: string; name: string }>;
  };
  const flat: Array<{ id: string; name: string }> = [];
  if (Array.isArray(obj.uncategorized)) flat.push(...obj.uncategorized);
  if (Array.isArray(obj.channels)) flat.push(...obj.channels);
  if (Array.isArray(obj.categories)) {
    for (const cat of obj.categories) {
      if (Array.isArray(cat.channels)) flat.push(...cat.channels);
    }
  }
  const found = flat.find((c) => c.name === name);
  return found?.id;
}

function extractChannelId(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return undefined;
  const obj = data as Record<string, unknown>;
  if (typeof obj.id === "string") return obj.id;
  const nested = obj.channel as Record<string, unknown> | undefined;
  if (nested && typeof nested.id === "string") return nested.id;
  return undefined;
}
