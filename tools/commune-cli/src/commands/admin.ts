// `commune-cli admin {user,server,audit,settings}` — admin gateway commands.
//
// Admin gateway routes (see apps/admin-gateway/src/modules/admin/routes.ts):
//   GET    /api/v1/admin/users                    list users
//   GET    /api/v1/admin/users/:id                get single user
//   PATCH  /api/v1/admin/users/:id/suspend        suspend user
//   PATCH  /api/v1/admin/users/:id/unsuspend      unsuspend user
//   DELETE /api/v1/admin/users/:id                delete user
//   GET    /api/v1/admin/servers                   list servers
//   GET    /api/v1/admin/audit/servers/:id/logs    list audit logs
//   GET    /api/v1/admin/settings                  get platform settings
//   PATCH  /api/v1/admin/settings                  update platform settings
//
// Auth: API key (`Authorization: Bearer adminkey_<key>`). No JWT login needed.
// CSRF is bypassed for API key auth (gateway-shared csrf.ts line 40).
//
// Note: `admin server get` is blocked — the admin gateway has no GET /servers/:id.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AdminUserListOptions {
  search?: string;
  verified?: string;
  suspended?: string;
  admin?: string;
  limit?: string;
  offset?: string;
}

interface AdminUserSuspendOptions {
  reason?: string;
  expiresAt?: string;
  yes?: boolean;
}

interface AdminUserDeleteOptions {
  yes?: boolean;
}

interface AdminServerListOptions {
  search?: string;
  limit?: string;
  offset?: string;
}

interface AdminAuditListOptions {
  serverId?: string;
  action?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
  limit?: string;
  before?: string;
}

interface AdminSettingsSetOptions {
  maxScreenShareQuality?: string;
  fileUploadMaxSizeMb?: string;
  registrationEnabled?: string;
  yes?: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN_AUTH_HINT =
  "Set COMMUNE_ADMIN_API_KEY env var or pass --admin-key. " +
  "The admin gateway (port 3005) requires an API key for access.";

export function requireAdminAuth(client: CliClient): void {
  if (!client.hasAuth) {
    throw new CliError({
      code: "E_AUTH",
      message: "Admin API key not configured",
      hint: ADMIN_AUTH_HINT,
    });
  }
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function listUsers(
  client: CliClient,
  opts: {
    search?: string;
    verified?: string;
    suspended?: string;
    admin?: string;
    limit: number;
    offset: number;
  },
): Promise<
  WithRequestId<{ items: unknown[]; total: number; hasMore: boolean }>
> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit));
  params.set("offset", String(opts.offset));
  if (opts.search) params.set("search", opts.search);
  if (opts.verified !== undefined) params.set("verified", opts.verified);
  if (opts.suspended !== undefined) params.set("suspended", opts.suspended);
  if (opts.admin !== undefined) params.set("admin", opts.admin);

  const res = await client.raw<{
    users: unknown[];
    total: number;
    hasMore: boolean;
  }>(`/api/v1/admin/users?${params.toString()}`);
  return {
    data: {
      items: res.data.users,
      total: res.data.total,
      hasMore: res.data.hasMore,
    },
    requestId: res.requestId,
  };
}

export async function getUser(
  client: CliClient,
  opts: { id: string },
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/admin/users/${encodeURIComponent(opts.id)}`,
  );
  return { data: res.data, requestId: res.requestId };
}

export async function suspendUser(
  client: CliClient,
  opts: { id: string; reason: string; expiresAt?: string },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = { reason: opts.reason };
  if (opts.expiresAt) body.expiresAt = opts.expiresAt;
  const res = await client.raw<unknown>(
    `/api/v1/admin/users/${encodeURIComponent(opts.id)}/suspend`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function unsuspendUser(
  client: CliClient,
  opts: { id: string },
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/admin/users/${encodeURIComponent(opts.id)}/unsuspend`,
    { method: "PATCH" },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function deleteUser(
  client: CliClient,
  opts: { id: string },
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/admin/users/${encodeURIComponent(opts.id)}`,
    { method: "DELETE" },
  );
  return { data: res.data, requestId: res.requestId };
}

export async function listServers(
  client: CliClient,
  opts: { search?: string; limit: number; offset: number },
): Promise<
  WithRequestId<{ items: unknown[]; total: number; hasMore: boolean }>
> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit));
  params.set("offset", String(opts.offset));
  if (opts.search) params.set("search", opts.search);

  const res = await client.raw<{
    servers: unknown[];
    total: number;
    hasMore: boolean;
  }>(`/api/v1/admin/servers?${params.toString()}`);
  return {
    data: {
      items: res.data.servers,
      total: res.data.total,
      hasMore: res.data.hasMore,
    },
    requestId: res.requestId,
  };
}

export async function listAuditLogs(
  client: CliClient,
  opts: {
    serverId: string;
    action?: string;
    actorId?: string;
    targetType?: string;
    targetId?: string;
    limit: number;
    before?: string;
  },
): Promise<WithRequestId<{ items: unknown[]; hasMore: boolean }>> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit));
  if (opts.action) params.set("actionType", opts.action);
  if (opts.actorId) params.set("actorId", opts.actorId);
  if (opts.targetType) params.set("targetType", opts.targetType);
  if (opts.targetId) params.set("targetId", opts.targetId);
  if (opts.before) params.set("before", opts.before);

  const res = await client.raw<{ entries: unknown[]; hasMore: boolean }>(
    `/api/v1/admin/audit/servers/${encodeURIComponent(opts.serverId)}/logs?${params.toString()}`,
  );
  return {
    data: { items: res.data.entries, hasMore: res.data.hasMore },
    requestId: res.requestId,
  };
}

export async function getSettings(
  client: CliClient,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>("/api/v1/admin/settings");
  return { data: res.data, requestId: res.requestId };
}

export async function updateSettings(
  client: CliClient,
  opts: {
    maxScreenShareQuality?: string;
    fileUploadMaxSizeMb?: number;
    registrationEnabled?: boolean;
  },
): Promise<WithRequestId<unknown>> {
  const body: Record<string, unknown> = {};
  if (opts.maxScreenShareQuality !== undefined)
    body.maxScreenShareQuality = opts.maxScreenShareQuality;
  if (opts.fileUploadMaxSizeMb !== undefined)
    body.fileUploadMaxSizeMb = opts.fileUploadMaxSizeMb;
  if (opts.registrationEnabled !== undefined)
    body.registrationEnabled = opts.registrationEnabled;

  const res = await client.raw<unknown>("/api/v1/admin/settings", {
    method: "PATCH",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  return { data: res.data, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const admin = program
    .command("admin")
    .description(
      "Admin gateway commands (user mgmt, servers, audit, settings). Requires COMMUNE_ADMIN_API_KEY.",
    );

  // =========================================================================
  // admin user
  // =========================================================================

  const user = admin
    .command("user")
    .description(
      "Manage platform users (list, get, suspend, unsuspend, delete)",
    );

  // -- admin user list ------------------------------------------------------
  const userListCmd = user
    .command("list")
    .description("List platform users with optional filters (NDJSON stream)")
    .option("--search <term>", "Filter by username or email")
    .option("--verified <bool>", "Filter by email verification (true|false)")
    .option("--suspended <bool>", "Filter by suspension status (true|false)")
    .option("--admin <bool>", "Filter by global admin status (true|false)")
    .option("--limit <n>", "Max users to return (default: 20)", "20")
    .option("--offset <n>", "Pagination offset (default: 0)", "0")
    .action(
      runHandler<AdminUserListOptions>(async (opts, ctx) => {
        requireAdminAuth(ctx.adminClient);
        const limit = Number.parseInt(opts.limit ?? "20", 10);
        const offset = Number.parseInt(opts.offset ?? "0", 10);
        if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be an integer between 1 and 100",
          });
        }
        if (!Number.isFinite(offset) || offset < 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--offset must be a non-negative integer",
          });
        }
        const result = await listUsers(ctx.adminClient, {
          limit,
          offset,
          ...(opts.search ? { search: opts.search } : {}),
          ...(opts.verified ? { verified: opts.verified } : {}),
          ...(opts.suspended ? { suspended: opts.suspended } : {}),
          ...(opts.admin ? { admin: opts.admin } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(userListCmd, {
    summary: "List platform users with optional filters (NDJSON stream)",
    examples: [
      "commune-cli admin user list --suspended true --limit 10",
      "commune-cli admin user list --search alice",
    ],
    exitCodes: [0, 2, 4, 7, 8, 9],
  });

  // -- admin user get -------------------------------------------------------
  const userGetCmd = user
    .command("get")
    .description("Get a single user with activity and server count")
    .argument("<userId>", "User ID (UUID)")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        requireAdminAuth(ctx.adminClient);
        const userId = cmd.args[0];
        if (!userId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<userId> is required",
          });
        }
        const result = await getUser(ctx.adminClient, { id: userId });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(userGetCmd, {
    summary: "Get a single user with activity and server count",
    examples: [
      "commune-cli admin user get 550e8400-e29b-41d4-a716-446655440000",
    ],
    exitCodes: [0, 2, 4, 5, 7, 8, 9],
  });

  // -- admin user suspend ---------------------------------------------------
  const userSuspendCmd = user
    .command("suspend")
    .description("Suspend a user account")
    .argument("<userId>", "User ID (UUID)")
    .requiredOption("--reason <text>", "Suspension reason (1-1000 chars)")
    .option("--expires-at <datetime>", "ISO 8601 expiration (optional)")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<AdminUserSuspendOptions>(async (opts, ctx, cmd) => {
        requireAdminAuth(ctx.adminClient);
        const userId = cmd.args[0];
        if (!userId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<userId> is required",
          });
        }
        if (!opts.yes) {
          throw new CliError({
            code: "E_USAGE",
            message: "refusing to suspend without --yes",
            hint: "`admin user suspend` is destructive — re-run with --yes to confirm.",
          });
        }
        if (!opts.reason) {
          throw new CliError({
            code: "E_USAGE",
            message: "--reason is required",
          });
        }
        const result = await suspendUser(ctx.adminClient, {
          id: userId,
          reason: opts.reason,
          ...(opts.expiresAt ? { expiresAt: opts.expiresAt } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(userSuspendCmd, {
    summary: "Suspend a user account",
    examples: [
      'commune-cli admin user suspend u_abc --reason "TOS violation" --yes',
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
  });

  // -- admin user unsuspend -------------------------------------------------
  const userUnsuspendCmd = user
    .command("unsuspend")
    .description("Lift a user suspension")
    .argument("<userId>", "User ID (UUID)")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        requireAdminAuth(ctx.adminClient);
        const userId = cmd.args[0];
        if (!userId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<userId> is required",
          });
        }
        const result = await unsuspendUser(ctx.adminClient, { id: userId });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(userUnsuspendCmd, {
    summary: "Lift a user suspension",
    examples: ["commune-cli admin user unsuspend u_abc"],
    exitCodes: [0, 2, 4, 5, 7, 8, 9],
  });

  // -- admin user delete ----------------------------------------------------
  const userDeleteCmd = user
    .command("delete")
    .description("Permanently delete a user account")
    .argument("<userId>", "User ID (UUID)")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<AdminUserDeleteOptions>(async (opts, ctx, cmd) => {
        requireAdminAuth(ctx.adminClient);
        const userId = cmd.args[0];
        if (!userId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<userId> is required",
          });
        }
        if (!opts.yes) {
          throw new CliError({
            code: "E_USAGE",
            message: "refusing to delete without --yes",
            hint: "`admin user delete` is permanent — re-run with --yes to confirm.",
          });
        }
        const result = await deleteUser(ctx.adminClient, { id: userId });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(userDeleteCmd, {
    summary: "Permanently delete a user account",
    examples: ["commune-cli admin user delete u_abc --yes"],
    exitCodes: [0, 2, 4, 5, 7, 8, 9],
  });

  withMeta(user, {
    summary: "Manage platform users (list, get, suspend, unsuspend, delete)",
    examples: [
      "commune-cli admin user list --suspended true",
      "commune-cli admin user get u_abc",
      "commune-cli admin user suspend u_abc --reason 'TOS' --yes",
    ],
    exitCodes: [0, 1],
  });

  // =========================================================================
  // admin server
  // =========================================================================

  const server = admin
    .command("server")
    .description("Manage platform servers (list)");

  // -- admin server list ----------------------------------------------------
  const serverListCmd = server
    .command("list")
    .description(
      "List platform servers with member/channel counts (NDJSON stream)",
    )
    .option("--search <term>", "Filter by server name")
    .option("--limit <n>", "Max servers to return (default: 20)", "20")
    .option("--offset <n>", "Pagination offset (default: 0)", "0")
    .action(
      runHandler<AdminServerListOptions>(async (opts, ctx) => {
        requireAdminAuth(ctx.adminClient);
        const limit = Number.parseInt(opts.limit ?? "20", 10);
        const offset = Number.parseInt(opts.offset ?? "0", 10);
        if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be an integer between 1 and 100",
          });
        }
        if (!Number.isFinite(offset) || offset < 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--offset must be a non-negative integer",
          });
        }
        const result = await listServers(ctx.adminClient, {
          limit,
          offset,
          ...(opts.search ? { search: opts.search } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(serverListCmd, {
    summary: "List platform servers with member/channel counts (NDJSON stream)",
    examples: ["commune-cli admin server list --search test --limit 10"],
    exitCodes: [0, 2, 4, 7, 8, 9],
  });

  withMeta(server, {
    summary: "Manage platform servers (list)",
    examples: ["commune-cli admin server list"],
    exitCodes: [0, 1],
  });

  // =========================================================================
  // admin audit
  // =========================================================================

  const audit = admin
    .command("audit")
    .description("Query audit logs for a server");

  // -- admin audit list -----------------------------------------------------
  const auditListCmd = audit
    .command("list")
    .description("List audit log entries for a server (NDJSON stream)")
    .requiredOption("--server-id <uuid>", "Server ID to query")
    .option("--action <type>", "Filter by action type (e.g. MEMBER_BAN)")
    .option("--actor-id <uuid>", "Filter by actor ID")
    .option("--target-type <type>", "Filter by target type (e.g. member)")
    .option("--target-id <uuid>", "Filter by target ID")
    .option("--limit <n>", "Max entries to return (default: 50)", "50")
    .option("--before <uuid>", "Cursor: return entries before this ID")
    .action(
      runHandler<AdminAuditListOptions>(async (opts, ctx) => {
        requireAdminAuth(ctx.adminClient);
        if (!opts.serverId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--server-id is required",
          });
        }
        const limit = Number.parseInt(opts.limit ?? "50", 10);
        if (!Number.isFinite(limit) || limit < 1 || limit > 100) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be an integer between 1 and 100",
          });
        }
        const result = await listAuditLogs(ctx.adminClient, {
          serverId: opts.serverId,
          limit,
          ...(opts.action ? { action: opts.action } : {}),
          ...(opts.actorId ? { actorId: opts.actorId } : {}),
          ...(opts.targetType ? { targetType: opts.targetType } : {}),
          ...(opts.targetId ? { targetId: opts.targetId } : {}),
          ...(opts.before ? { before: opts.before } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(auditListCmd, {
    summary: "List audit log entries for a server (NDJSON stream)",
    examples: [
      "commune-cli admin audit list --server-id s_abc --action MEMBER_BAN --limit 50",
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
  });

  withMeta(audit, {
    summary: "Query audit logs for a server",
    examples: ["commune-cli admin audit list --server-id s_abc"],
    exitCodes: [0, 1],
  });

  // =========================================================================
  // admin settings
  // =========================================================================

  const settings = admin
    .command("settings")
    .description("View and update platform settings");

  // -- admin settings get ---------------------------------------------------
  const settingsGetCmd = settings
    .command("get")
    .description("Get current platform settings")
    .action(
      runHandler(async (_opts, ctx) => {
        requireAdminAuth(ctx.adminClient);
        const result = await getSettings(ctx.adminClient);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(settingsGetCmd, {
    summary: "Get current platform settings",
    examples: ["commune-cli admin settings get"],
    exitCodes: [0, 4, 7, 8, 9],
  });

  // -- admin settings set ---------------------------------------------------
  const settingsSetCmd = settings
    .command("set")
    .description("Update platform settings")
    .option(
      "--max-screen-share-quality <quality>",
      "Screen share quality (720p30, 1080p30, 1080p60, 1440p30, 1440p60)",
    )
    .option(
      "--file-upload-max-size-mb <n>",
      "Max file upload size in MB (1-100)",
    )
    .option(
      "--registration-enabled <bool>",
      "Enable or disable user registration (true|false)",
    )
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<AdminSettingsSetOptions>(async (opts, ctx) => {
        requireAdminAuth(ctx.adminClient);
        if (!opts.yes) {
          throw new CliError({
            code: "E_USAGE",
            message: "refusing to change settings without --yes",
            hint: "`admin settings set` affects the entire platform — re-run with --yes to confirm.",
          });
        }

        const updateOpts: {
          maxScreenShareQuality?: string;
          fileUploadMaxSizeMb?: number;
          registrationEnabled?: boolean;
        } = {};

        if (opts.maxScreenShareQuality !== undefined) {
          updateOpts.maxScreenShareQuality = opts.maxScreenShareQuality;
        }
        if (opts.fileUploadMaxSizeMb !== undefined) {
          if (!/^\d+$/.test(opts.fileUploadMaxSizeMb)) {
            throw new CliError({
              code: "E_USAGE",
              message:
                "--file-upload-max-size-mb must be a positive integer (e.g. 50)",
            });
          }
          const mb = Number.parseInt(opts.fileUploadMaxSizeMb, 10);
          if (mb < 1 || mb > 100) {
            throw new CliError({
              code: "E_USAGE",
              message: "--file-upload-max-size-mb must be an integer 1-100",
            });
          }
          updateOpts.fileUploadMaxSizeMb = mb;
        }
        if (opts.registrationEnabled !== undefined) {
          if (
            opts.registrationEnabled !== "true" &&
            opts.registrationEnabled !== "false"
          ) {
            throw new CliError({
              code: "E_USAGE",
              message: "--registration-enabled must be true or false",
            });
          }
          updateOpts.registrationEnabled = opts.registrationEnabled === "true";
        }

        if (
          updateOpts.maxScreenShareQuality === undefined &&
          updateOpts.fileUploadMaxSizeMb === undefined &&
          updateOpts.registrationEnabled === undefined
        ) {
          throw new CliError({
            code: "E_USAGE",
            message: "At least one setting must be provided",
            hint: "Use --max-screen-share-quality, --file-upload-max-size-mb, or --registration-enabled.",
          });
        }

        const result = await updateSettings(ctx.adminClient, updateOpts);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(settingsSetCmd, {
    summary: "Update platform settings",
    examples: [
      "commune-cli admin settings set --registration-enabled false --yes",
      "commune-cli admin settings set --file-upload-max-size-mb 50 --yes",
    ],
    exitCodes: [0, 2, 3, 4, 7, 8, 9],
  });

  withMeta(settings, {
    summary: "View and update platform settings",
    examples: [
      "commune-cli admin settings get",
      "commune-cli admin settings set --registration-enabled false --yes",
    ],
    exitCodes: [0, 1],
  });

  // =========================================================================
  // admin (parent) meta
  // =========================================================================

  withMeta(admin, {
    summary:
      "Admin gateway commands (user mgmt, servers, audit, settings). Requires COMMUNE_ADMIN_API_KEY.",
    examples: [
      "commune-cli admin user list --suspended true",
      "commune-cli admin server list",
      "commune-cli admin audit list --server-id s_abc",
      "commune-cli admin settings get",
    ],
    exitCodes: [0, 1],
  });
}
