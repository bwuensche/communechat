// Channel permission override service (F005)

import { db, channelPermissionOverrides, channels, roles } from "@commune/db";
import { eq, and } from "drizzle-orm";
import { getLogger } from "@commune/utils/logger";
import { checkManageChannelsPermission } from "../../platform/permissions";
import { recomputePermissionProjectionsForChannel } from "../../platform/permissions-projection";
import { publishChannelEvent } from "../../platform/pubsub";
import { createAuditLog } from "../admin/audit-service";
import { type Result, ok, err } from "../../platform/result";

const log = getLogger(["commune", "gateway", "channels"]);

// Error types
export type OverrideErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "ROLE_NOT_FOUND"
  | "OVERRIDE_NOT_FOUND"
  | "INVALID_INPUT";

export type OverrideResult<T> = Result<T, OverrideErrorCode>;

// Public override type
export interface ChannelOverride {
  channelId: string;
  roleId: string;
  allow: string; // bigint as string for JSON serialization
  deny: string;
  role: {
    id: string;
    name: string;
    color: string | null;
    position: number;
  };
}

async function refreshChannelPermissionProjections(
  serverId: string,
  channelId: string,
): Promise<void> {
  await recomputePermissionProjectionsForChannel(serverId, channelId);
}

/**
 * Get all permission overrides for a channel
 */
export async function getChannelOverrides(
  channelId: string,
  actorUserId: string,
): Promise<OverrideResult<ChannelOverride[]>> {
  // Get channel to find serverId
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  // Check MANAGE_CHANNELS permission
  const permCheck = await checkManageChannelsPermission(
    actorUserId,
    channel.serverId,
  );
  if (!permCheck.ok) return permCheck;

  try {
    // Get all overrides with role info
    const overrides = await db
      .select({
        channelId: channelPermissionOverrides.channelId,
        roleId: channelPermissionOverrides.roleId,
        allow: channelPermissionOverrides.allow,
        deny: channelPermissionOverrides.deny,
        role: {
          id: roles.id,
          name: roles.name,
          color: roles.color,
          position: roles.position,
        },
      })
      .from(channelPermissionOverrides)
      .innerJoin(roles, eq(channelPermissionOverrides.roleId, roles.id))
      .where(eq(channelPermissionOverrides.channelId, channelId));

    return ok(
      overrides.map((o) => ({
        channelId: o.channelId,
        roleId: o.roleId,
        allow: o.allow.toString(),
        deny: o.deny.toString(),
        role: o.role,
      })),
    );
  } catch (error) {
    log.error("Failed to get channel overrides", { error });
    return err("INVALID_INPUT", "Failed to fetch channel overrides");
  }
}

/**
 * Set a permission override for a role in a channel (create or update)
 */
export async function setChannelOverride(
  channelId: string,
  roleId: string,
  allow: bigint,
  deny: bigint,
  actorUserId: string,
): Promise<OverrideResult<ChannelOverride>> {
  // Get channel to find serverId
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  // Check MANAGE_CHANNELS permission
  const permCheck = await checkManageChannelsPermission(
    actorUserId,
    channel.serverId,
  );
  if (!permCheck.ok) return permCheck;

  // Verify role exists and belongs to the same server
  const role = await db.query.roles.findFirst({
    where: and(eq(roles.id, roleId), eq(roles.serverId, channel.serverId)),
  });

  if (!role) {
    return err(
      "ROLE_NOT_FOUND",
      "Role not found or does not belong to this server",
    );
  }

  try {
    // Check if override already exists
    const existing = await db.query.channelPermissionOverrides.findFirst({
      where: and(
        eq(channelPermissionOverrides.channelId, channelId),
        eq(channelPermissionOverrides.roleId, roleId),
      ),
    });

    if (existing) {
      // Update existing override
      await db
        .update(channelPermissionOverrides)
        .set({ allow, deny })
        .where(
          and(
            eq(channelPermissionOverrides.channelId, channelId),
            eq(channelPermissionOverrides.roleId, roleId),
          ),
        );

      // Create audit log entry (F017)
      await createAuditLog(
        channel.serverId,
        actorUserId,
        "PERMISSION_OVERRIDE_UPDATE",
        {
          targetType: "permission_override",
          targetId: `${channelId}:${roleId}`,
          changes: {
            before: {
              allow: existing.allow.toString(),
              deny: existing.deny.toString(),
            },
            after: {
              allow: allow.toString(),
              deny: deny.toString(),
            },
          },
        },
      );
    } else {
      // Create new override
      await db.insert(channelPermissionOverrides).values({
        channelId,
        roleId,
        allow,
        deny,
      });

      // Create audit log entry (F017)
      await createAuditLog(
        channel.serverId,
        actorUserId,
        "PERMISSION_OVERRIDE_CREATE",
        {
          targetType: "permission_override",
          targetId: `${channelId}:${roleId}`,
          changes: {
            after: {
              channelId,
              roleId,
              allow: allow.toString(),
              deny: deny.toString(),
            },
          },
        },
      );
    }

    // Channel overrides affect effective channel permissions for members.
    await refreshChannelPermissionProjections(channel.serverId, channelId);

    const result: ChannelOverride = {
      channelId,
      roleId,
      allow: allow.toString(),
      deny: deny.toString(),
      role: {
        id: role.id,
        name: role.name,
        color: role.color,
        position: role.position,
      },
    };

    // Publish channel override event
    await publishChannelEvent(channel.serverId, {
      type: "channel:override_updated",
      channelId,
      roleId,
      override: result,
    });

    return ok(result);
  } catch (error) {
    log.error("Failed to set channel override", { error });
    return err("INVALID_INPUT", "Failed to set channel override");
  }
}

/**
 * Delete a permission override for a role in a channel
 */
export async function deleteChannelOverride(
  channelId: string,
  roleId: string,
  actorUserId: string,
): Promise<OverrideResult<true>> {
  // Get channel to find serverId
  const channel = await db.query.channels.findFirst({
    where: eq(channels.id, channelId),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found");
  }

  // Check MANAGE_CHANNELS permission
  const permCheck = await checkManageChannelsPermission(
    actorUserId,
    channel.serverId,
  );
  if (!permCheck.ok) return permCheck;

  try {
    // Check if override exists
    const existing = await db.query.channelPermissionOverrides.findFirst({
      where: and(
        eq(channelPermissionOverrides.channelId, channelId),
        eq(channelPermissionOverrides.roleId, roleId),
      ),
    });

    if (!existing) {
      return err("OVERRIDE_NOT_FOUND", "Permission override not found");
    }

    // Delete the override
    await db
      .delete(channelPermissionOverrides)
      .where(
        and(
          eq(channelPermissionOverrides.channelId, channelId),
          eq(channelPermissionOverrides.roleId, roleId),
        ),
      );

    // Create audit log entry (F017)
    await createAuditLog(
      channel.serverId,
      actorUserId,
      "PERMISSION_OVERRIDE_DELETE",
      {
        targetType: "permission_override",
        targetId: `${channelId}:${roleId}`,
        changes: {
          before: {
            channelId,
            roleId,
            allow: existing.allow.toString(),
            deny: existing.deny.toString(),
          },
        },
      },
    );

    // Channel overrides affect effective channel permissions for members.
    await refreshChannelPermissionProjections(channel.serverId, channelId);

    // Publish channel override deleted event
    await publishChannelEvent(channel.serverId, {
      type: "channel:override_deleted",
      channelId,
      roleId,
    });

    return ok(true as const);
  } catch (error) {
    log.error("Failed to delete channel override", { error });
    return err("INVALID_INPUT", "Failed to delete channel override");
  }
}
