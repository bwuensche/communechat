import { db } from "@commune/db";
import { sql, type SQL } from "drizzle-orm";

type DbOrTx = {
  execute: (query: SQL) => Promise<unknown>;
};

function assertExecutor(
  dbOrTx: Partial<DbOrTx>,
  label: string,
): asserts dbOrTx is DbOrTx {
  if (typeof dbOrTx.execute !== "function") {
    throw new Error(`Projection recompute requires execute() for ${label}`);
  }
}

async function recomputeMemberServerPermissionProjection(
  serverId: string,
  options: { userId?: string } = {},
  dbOrTx: DbOrTx = db,
): Promise<void> {
  assertExecutor(dbOrTx, "member_server_permissions");
  const userFilterMembers = options.userId
    ? sql`AND m.user_id = ${options.userId}`
    : sql``;
  const userFilterMemberRoles = options.userId
    ? sql`AND mr.user_id = ${options.userId}`
    : sql``;

  await dbOrTx.execute(sql`
    WITH everyone_roles AS (
      SELECT r.server_id, r.permissions
      FROM roles r
      WHERE r.server_id = ${serverId}
        AND r.is_default = TRUE
    ),
    assigned_role_permissions AS (
      SELECT
        mr.user_id,
        mr.server_id,
        bit_or(r.permissions) AS permissions
      FROM member_roles mr
      INNER JOIN roles r
        ON r.id = mr.role_id
      WHERE mr.server_id = ${serverId}
      ${userFilterMemberRoles}
      GROUP BY mr.user_id, mr.server_id
    )
    INSERT INTO member_server_permissions (
      user_id,
      server_id,
      permissions,
      computed_at
    )
    SELECT
      m.user_id,
      m.server_id,
      (
        COALESCE(er.permissions, 0::BIGINT)
        | COALESCE(arp.permissions, 0::BIGINT)
        | COALESCE(ugp.permissions, 0::BIGINT)
      ) AS permissions,
      NOW()
    FROM members m
    LEFT JOIN everyone_roles er
      ON er.server_id = m.server_id
    LEFT JOIN assigned_role_permissions arp
      ON arp.user_id = m.user_id
      AND arp.server_id = m.server_id
    LEFT JOIN user_global_permissions ugp
      ON ugp.user_id = m.user_id
    WHERE m.server_id = ${serverId}
    ${userFilterMembers}
    ON CONFLICT (user_id, server_id) DO UPDATE
    SET
      permissions = EXCLUDED.permissions,
      computed_at = EXCLUDED.computed_at
  `);
}

async function recomputeMemberChannelPermissionProjection(
  serverId: string,
  options: { userId?: string; channelId?: string } = {},
  dbOrTx: DbOrTx = db,
): Promise<void> {
  assertExecutor(dbOrTx, "member_channel_permissions");
  const userFilterDelete = options.userId
    ? sql`AND mcp.user_id = ${options.userId}`
    : sql``;
  const channelFilterDelete = options.channelId
    ? sql`AND mcp.channel_id = ${options.channelId}`
    : sql``;
  const userFilterMembers = options.userId
    ? sql`AND m.user_id = ${options.userId}`
    : sql``;
  const userFilterMemberRoles = options.userId
    ? sql`AND mr.user_id = ${options.userId}`
    : sql``;
  const channelFilterOverrides = options.channelId
    ? sql`AND c.id = ${options.channelId}`
    : sql``;

  // DELETE + INSERT must be atomic to avoid a window where reads see no row
  // and hit the fail-closed path. When the caller has not already provided a
  // transaction we wrap the two statements in one ourselves.
  const runInTx = async (tx: DbOrTx) => {
    await tx.execute(sql`
      DELETE FROM member_channel_permissions mcp
      WHERE mcp.server_id = ${serverId}
      ${userFilterDelete}
      ${channelFilterDelete}
    `);

    await tx.execute(sql`
    WITH member_role_scope AS (
      SELECT
        m.user_id,
        m.server_id,
        r.id AS role_id
      FROM members m
      INNER JOIN roles r
        ON r.server_id = m.server_id
        AND r.is_default = TRUE
      WHERE m.server_id = ${serverId}
      ${userFilterMembers}

      UNION ALL

      SELECT
        mr.user_id,
        mr.server_id,
        mr.role_id
      FROM member_roles mr
      WHERE mr.server_id = ${serverId}
      ${userFilterMemberRoles}
    ),
    override_masks AS (
      SELECT
        mrs.user_id,
        mrs.server_id,
        cpo.channel_id,
        bit_or(cpo.allow) AS allow_mask,
        bit_or(cpo.deny) AS deny_mask
      FROM member_role_scope mrs
      INNER JOIN channel_permission_overrides cpo
        ON cpo.role_id = mrs.role_id
      INNER JOIN channels c
        ON c.id = cpo.channel_id
        AND c.server_id = mrs.server_id
      WHERE TRUE
      ${channelFilterOverrides}
      GROUP BY mrs.user_id, mrs.server_id, cpo.channel_id
    )
    INSERT INTO member_channel_permissions (
      user_id,
      server_id,
      channel_id,
      permissions,
      computed_at
    )
    SELECT
      om.user_id,
      om.server_id,
      om.channel_id,
      ((msp.permissions & ~om.deny_mask) | om.allow_mask) AS permissions,
      NOW()
    FROM override_masks om
    INNER JOIN member_server_permissions msp
      ON msp.user_id = om.user_id
      AND msp.server_id = om.server_id
    ON CONFLICT (user_id, channel_id) DO UPDATE
    SET
      permissions = EXCLUDED.permissions,
      computed_at = EXCLUDED.computed_at
  `);
  };

  // If we already have a transaction from the caller, run inside it directly.
  // Otherwise wrap in a new transaction for atomicity.
  if (dbOrTx === db) {
    await db.transaction(async (tx) => {
      await runInTx(tx as unknown as DbOrTx);
    });
  } else {
    await runInTx(dbOrTx);
  }
}

export async function recomputePermissionProjectionsForMember(
  serverId: string,
  userId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await recomputeMemberServerPermissionProjection(serverId, { userId }, dbOrTx);
  await recomputeMemberChannelPermissionProjection(
    serverId,
    { userId },
    dbOrTx,
  );
}

export async function recomputePermissionProjectionsForServer(
  serverId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await recomputeMemberServerPermissionProjection(serverId, {}, dbOrTx);
  await recomputeMemberChannelPermissionProjection(serverId, {}, dbOrTx);
}

export async function recomputePermissionProjectionsForChannel(
  serverId: string,
  channelId: string,
  dbOrTx: DbOrTx = db,
): Promise<void> {
  await recomputeMemberChannelPermissionProjection(
    serverId,
    { channelId },
    dbOrTx,
  );
}
