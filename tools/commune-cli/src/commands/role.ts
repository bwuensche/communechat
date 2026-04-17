// `commune-cli role {list,create,patch,assign,add,permissions}` — manage
// server roles and member assignments.
//
// Gateway routes (see apps/gateway/src/modules/roles/routes.ts):
//   GET    /api/v1/servers/:serverId/roles                                   list
//   POST   /api/v1/servers/:serverId/roles                                   create  (roles:manage)
//   GET    /api/v1/roles/:roleId                                             single
//   PATCH  /api/v1/roles/:roleId                                             patch   (roles:manage)
//   GET    /api/v1/servers/:serverId/members/:targetUserId                   member
//   PATCH  /api/v1/servers/:serverId/members/:targetUserId/roles             assign  (members:manage)
//
// Permission bits are stored as `bigint` and travel over the wire as decimal
// strings (see apps/gateway/src/platform/serializers.ts::serializeRole). The
// CLI parses them into `bigint` for local bitwise ops via `lib/permissions.ts`
// and reformats to decimal string before handing anything to `JSON.stringify`.
//
// Race note: `role patch --add/--remove` and `role add` both do GET-then-PATCH
// without an optimistic concurrency token — acceptable for single-operator
// CLI usage, but for bulk scripted assignments prefer the atomic `role assign`
// (which exposes the endpoint's native SET semantics).

import type { Command } from "commander";

import {
  emitSuccess,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  splitCsv,
  withMeta,
} from "./_helpers";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";
import {
  parsePermissionBits,
  formatPermissionBits,
  decodePermissions,
  resolvePermissionNames,
} from "../lib/permissions";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RoleListOptions {
  serverId?: string;
}

interface RoleCreateOptions {
  serverId?: string;
  name?: string;
  color?: string;
  permissions?: string;
}

interface RolePatchOptions {
  roleId?: string;
  name?: string;
  color?: string;
  permissions?: string;
  add?: string;
  remove?: string;
}

interface RoleAssignOptions {
  serverId?: string;
  userId?: string;
  roleIds?: string;
}

interface RoleAddOptions {
  serverId?: string;
  userId?: string;
  roleId?: string;
}

interface RolePermissionsOptions {
  describe?: string;
}

// Minimal wire shapes — the CLI is a pass-through envelope, we don't need
// the full types from @commune/types for these handlers.
interface RoleLike {
  id: string;
  name: string;
  color: string | null;
  permissions: string; // decimal string from gateway serialization
  position: number;
  isDefault: boolean;
  serverId: string;
}

interface MemberWithRoles {
  userId: string;
  roleIds: string[];
  [key: string]: unknown;
}

export interface DescribePermissionsResult {
  bits: string;
  count: number;
  entries: Array<{
    key: string;
    label: string;
    bit: string;
    group: string;
  }>;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests; `register()` wires them to commander)
// ---------------------------------------------------------------------------

/**
 * List every role in a server. Ordered by position descending per the
 * gateway's default (`@everyone` has `position === 0` and `isDefault === true`,
 * so it's always last in the returned list).
 */
export async function listRoles(
  client: CliClient,
  serverId: string,
): Promise<WithRequestId<{ roles: RoleLike[] }>> {
  const res = await client.raw<{ roles: RoleLike[] }>(
    `/api/v1/servers/${encodeURIComponent(serverId)}/roles`,
  );
  return {
    data: { roles: res.data.roles ?? [] },
    requestId: res.requestId,
  };
}

export async function createRole(
  client: CliClient,
  opts: {
    serverId: string;
    name: string;
    color?: string;
    permissions?: string;
  },
): Promise<WithRequestId<{ role: RoleLike }>> {
  const body: Record<string, unknown> = { name: opts.name };
  if (opts.color) body.color = opts.color;
  if (opts.permissions !== undefined) {
    // Fail loudly on garbage before shipping to the gateway. We don't
    // normalize — the gateway's own `permissionBitmapSchema` owns the canonical
    // form. We just enforce "is parsable as an unsigned 64-bit decimal".
    parsePermissionBits(opts.permissions);
    body.permissions = opts.permissions;
  }
  const res = await client.raw<{ role: RoleLike }>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/roles`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: { role: res.data.role }, requestId: res.requestId };
}

/**
 * Patch a role. `--permissions <decimal>` sets the bitmap outright.
 * `--add NAMES,...` / `--remove NAMES,...` perform a read-modify-write using
 * `lib/permissions.ts::resolvePermissionNames` to resolve catalog keys.
 * The two modes are mutually exclusive.
 */
export async function patchRole(
  client: CliClient,
  opts: {
    roleId: string;
    name?: string;
    color?: string;
    permissions?: string;
    add?: readonly string[];
    remove?: readonly string[];
  },
): Promise<WithRequestId<{ role: RoleLike }>> {
  const body: Record<string, unknown> = {};
  if (opts.name !== undefined) body.name = opts.name;
  if (opts.color !== undefined) body.color = opts.color;

  const hasPermissions = opts.permissions !== undefined;
  const hasAdd = Array.isArray(opts.add) && opts.add.length > 0;
  const hasRemove = Array.isArray(opts.remove) && opts.remove.length > 0;

  if (hasPermissions && (hasAdd || hasRemove)) {
    throw new CliError({
      code: "E_USAGE",
      message: "--permissions cannot be combined with --add or --remove",
      hint: "Pick one: set the bitmap directly with --permissions, or patch symbolically with --add/--remove.",
    });
  }

  if (hasPermissions) {
    parsePermissionBits(opts.permissions as string);
    body.permissions = opts.permissions;
  } else if (hasAdd || hasRemove) {
    // Read-modify-write: fetch current role, compute new bitmap locally.
    const current = await client.raw<{ role: RoleLike }>(
      `/api/v1/roles/${encodeURIComponent(opts.roleId)}`,
    );
    let bits = parsePermissionBits(current.data.role.permissions);
    if (hasAdd) bits |= resolvePermissionNames(opts.add as readonly string[]);
    if (hasRemove)
      bits &= ~resolvePermissionNames(opts.remove as readonly string[]);
    body.permissions = formatPermissionBits(bits);
  }

  if (Object.keys(body).length === 0) {
    throw new CliError({
      code: "E_USAGE",
      message: "role patch requires at least one field to change",
      hint: "Pass --name, --color, --permissions, --add, or --remove.",
    });
  }

  const res = await client.raw<{ role: RoleLike }>(
    `/api/v1/roles/${encodeURIComponent(opts.roleId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: { role: res.data.role }, requestId: res.requestId };
}

/**
 * Primary assignment verb: replace a member's role set atomically. This
 * matches the gateway's SET semantics (the endpoint takes the full
 * `roleIds` array). Prefer this over `role add` for scripted / parallel
 * workflows — `role add` does GET-then-PATCH which races against itself.
 */
export async function assignRoles(
  client: CliClient,
  opts: { serverId: string; userId: string; roleIds: readonly string[] },
): Promise<WithRequestId<{ member: MemberWithRoles }>> {
  const res = await client.raw<{ member: MemberWithRoles }>(
    `/api/v1/servers/${encodeURIComponent(
      opts.serverId,
    )}/members/${encodeURIComponent(opts.userId)}/roles`,
    {
      method: "PATCH",
      body: JSON.stringify({ roleIds: opts.roleIds }),
      headers: { "content-type": "application/json" },
    },
  );
  return { data: { member: res.data.member }, requestId: res.requestId };
}

/**
 * Convenience: add ONE role to a member without clobbering their existing
 * roles. Does a GET + merge + PATCH. Emits a `warnings` entry when the
 * member already has other roles, because the read-modify-write step has a
 * race window that could drop a concurrent edit — honest about the hazard
 * rather than silently racing.
 *
 * Idempotent: if the member already has the role, returns `alreadyAssigned`
 * without re-issuing the PATCH.
 */
export async function addRoleToMember(
  client: CliClient,
  opts: { serverId: string; userId: string; roleId: string },
): Promise<
  WithRequestId<{
    member: MemberWithRoles;
    alreadyAssigned: boolean;
    warnings: string[];
  }>
> {
  const currentRes = await client.raw<{ member: MemberWithRoles }>(
    `/api/v1/servers/${encodeURIComponent(
      opts.serverId,
    )}/members/${encodeURIComponent(opts.userId)}`,
  );
  const currentRoleIds = currentRes.data.member.roleIds ?? [];

  if (currentRoleIds.includes(opts.roleId)) {
    return {
      data: {
        member: currentRes.data.member,
        alreadyAssigned: true,
        warnings: [],
      },
      requestId: currentRes.requestId,
    };
  }

  const warnings: string[] = [];
  if (currentRoleIds.length >= 1) {
    // The member already had roles. Our PATCH is now a read-modify-write;
    // if another client assigns a role between the GET and the PATCH, we
    // clobber it. For atomic SET semantics prefer `role assign --role-ids`.
    warnings.push(
      `member had ${currentRoleIds.length} existing role(s); used read-modify-write with race risk. Use 'role assign --role-ids' for atomic set semantics.`,
    );
  }

  const nextRoleIds = [...currentRoleIds, opts.roleId];
  const patchRes = await client.raw<{ member: MemberWithRoles }>(
    `/api/v1/servers/${encodeURIComponent(
      opts.serverId,
    )}/members/${encodeURIComponent(opts.userId)}/roles`,
    {
      method: "PATCH",
      body: JSON.stringify({ roleIds: nextRoleIds }),
      headers: { "content-type": "application/json" },
    },
  );

  return {
    data: {
      member: patchRes.data.member,
      alreadyAssigned: false,
      warnings,
    },
    requestId: patchRes.requestId,
  };
}

/**
 * Decode a permission bitmap into its constituent catalog entries. Purely
 * local — no HTTP. The returned envelope has every field as a primitive
 * so `JSON.stringify` never sees a raw BigInt.
 */
export function describePermissions(
  decimal: string,
): DescribePermissionsResult {
  const bits = parsePermissionBits(decimal);
  const entries = decodePermissions(bits).map((entry) => ({
    key: entry.key,
    label: entry.label,
    bit: entry.bit.toString(),
    group: entry.group,
  }));
  return { bits: decimal, count: entries.length, entries };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const role = program
    .command("role")
    .description("Create, inspect, and assign server roles");

  // -- list ---------------------------------------------------------------
  const listCmd = role
    .command("list")
    .description("List every role in a server (ordered by position desc)")
    .option(
      "--server-id <id>",
      "Server to list roles for (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .action(
      runHandler<RoleListOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await listRoles(ctx.client, serverId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(listCmd, {
    summary: "List every role in a server",
    examples: ["commune-cli role list --server-id srv_abc"],
    exitCodes: [0, 2, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- create -------------------------------------------------------------
  const createCmd = role
    .command("create")
    .description("Create a new role in a server")
    .option(
      "--server-id <id>",
      "Server to create the role in (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--name <name>", "Role name (1-64 chars)")
    .option("--color <hex>", "Hex color code (e.g. #FF5733)")
    .option(
      "--permissions <decimal>",
      "Permission bitmap as an unsigned decimal string",
    )
    .action(
      runHandler<RoleCreateOptions>(async (opts, ctx) => {
        if (!opts.name) {
          throw new CliError({
            code: "E_USAGE",
            message: "--name is required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await createRole(ctx.client, {
          serverId,
          name: opts.name,
          ...(opts.color ? { color: opts.color } : {}),
          ...(opts.permissions !== undefined
            ? { permissions: opts.permissions }
            : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createCmd, {
    summary: "Create a new role in a server",
    examples: [
      "commune-cli role create --server-id srv_abc --name moderators",
      "commune-cli role create --server-id srv_abc --name viewers --permissions 1024",
    ],
    exitCodes: [0, 2, 3, 4, 5, 6, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- patch --------------------------------------------------------------
  const patchCmd = role
    .command("patch")
    .description("Update a role's name, color, or permissions")
    .requiredOption("--role-id <id>", "Role to update")
    .option("--name <name>", "New name")
    .option("--color <hex>", "New hex color")
    .option(
      "--permissions <decimal>",
      "Replace the full permission bitmap (mutually exclusive with --add/--remove)",
    )
    .option(
      "--add <NAMES>",
      "Comma-separated permission catalog keys to enable (e.g. UPLOAD_ARTIFACTS,VIEW_ARTIFACTS)",
    )
    .option(
      "--remove <NAMES>",
      "Comma-separated permission catalog keys to disable",
    )
    .action(
      runHandler<RolePatchOptions>(async (opts, ctx) => {
        if (!opts.roleId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--role-id is required",
          });
        }
        const add = splitCsv(opts.add);
        const remove = splitCsv(opts.remove);
        const result = await patchRole(ctx.client, {
          roleId: opts.roleId,
          ...(opts.name !== undefined ? { name: opts.name } : {}),
          ...(opts.color !== undefined ? { color: opts.color } : {}),
          ...(opts.permissions !== undefined
            ? { permissions: opts.permissions }
            : {}),
          ...(add.length > 0 ? { add } : {}),
          ...(remove.length > 0 ? { remove } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(patchCmd, {
    summary: "Update a role's name, color, or permissions",
    examples: [
      "commune-cli role patch --role-id r_abc --name leads",
      "commune-cli role patch --role-id r_abc --add UPLOAD_ARTIFACTS,VIEW_ARTIFACTS",
      "commune-cli role patch --role-id r_abc --permissions 0",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  // -- assign (SET) -------------------------------------------------------
  const assignCmd = role
    .command("assign")
    .description(
      "Atomically replace a member's role set (SET semantics — prefer this for scripted workflows)",
    )
    .option(
      "--server-id <id>",
      "Server containing the member (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--user-id <uid>", "Member to update")
    .requiredOption(
      "--role-ids <ids>",
      "Comma-separated role ids to set (replaces the full list; use 'role add' to merge without clobbering)",
    )
    .action(
      runHandler<RoleAssignOptions>(async (opts, ctx) => {
        if (!opts.userId || !opts.roleIds) {
          throw new CliError({
            code: "E_USAGE",
            message: "--user-id and --role-ids are required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const roleIds = splitCsv(opts.roleIds);
        if (roleIds.length === 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--role-ids must contain at least one id",
            hint: "Pass at least one role id. Use 'role list' to find ids.",
          });
        }
        const result = await assignRoles(ctx.client, {
          serverId,
          userId: opts.userId,
          roleIds,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(assignCmd, {
    summary: "Atomically replace a member's role set",
    examples: [
      "commune-cli role assign --server-id srv_abc --user-id u_x --role-ids r_mod,r_writer",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- add (convenience, read-modify-write) ------------------------------
  const addCmd = role
    .command("add")
    .description(
      "Add ONE role to a member without clobbering existing roles (convenience — emits a warning when the race window is non-trivial)",
    )
    .option(
      "--server-id <id>",
      "Server containing the member (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--user-id <uid>", "Member to update")
    .requiredOption("--role-id <rid>", "Role to add")
    .action(
      runHandler<RoleAddOptions>(async (opts, ctx) => {
        if (!opts.userId || !opts.roleId) {
          throw new CliError({
            code: "E_USAGE",
            message: "--user-id and --role-id are required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await addRoleToMember(ctx.client, {
          serverId,
          userId: opts.userId,
          roleId: opts.roleId,
        });
        emitSuccess(result.data, {
          requestId: result.requestId,
          ...(result.data.warnings.length > 0
            ? { warnings: result.data.warnings }
            : {}),
        });
      }),
    );
  withMeta(addCmd, {
    summary: "Add one role to a member (read-modify-write convenience)",
    examples: [
      "commune-cli role add --server-id srv_abc --user-id u_x --role-id r_writer",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- permissions --describe (local) ------------------------------------
  const permissionsCmd = role
    .command("permissions")
    .description("Decode a permission bitmap into its catalog entries (local)")
    .requiredOption(
      "--describe <decimal>",
      "Permission bitmap as an unsigned decimal string",
    )
    .action(
      runHandler<RolePermissionsOptions>(async (opts) => {
        if (opts.describe === undefined) {
          throw new CliError({
            code: "E_USAGE",
            message: "--describe <decimal> is required",
          });
        }
        const result = describePermissions(opts.describe);
        emitSuccess(result);
      }),
    );
  withMeta(permissionsCmd, {
    summary:
      "Decode a permission bitmap into catalog entries (local, no network)",
    examples: [
      "commune-cli role permissions --describe 4398046511104",
      "commune-cli role permissions --describe 0",
    ],
    exitCodes: [0, 2, 3],
  });

  withMeta(role, {
    summary: "Create, inspect, and assign server roles",
    examples: [
      "commune-cli role list --server-id srv_abc",
      "commune-cli role create --server-id srv_abc --name viewers",
      "commune-cli role assign --server-id srv_abc --user-id u_x --role-ids r_a,r_b",
    ],
    exitCodes: [0, 1],
  });
}
