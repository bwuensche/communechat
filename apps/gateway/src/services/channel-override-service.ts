// Channel permission override service (F005)

import { db, channelPermissionOverrides, channels, roles } from "@commune/db";
import { eq, and } from "drizzle-orm";
import { checkManageChannelsPermission } from "../lib/permissions";
import { recomputePermissionProjectionsForChannel } from "../lib/permissions-projection";
import { publishChannelEvent } from "../lib/pubsub";

// Error types
export type OverrideErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CHANNEL_NOT_FOUND"
  | "ROLE_NOT_FOUND"
  | "OVERRIDE_NOT_FOUND"
  | "INVALID_INPUT";

export interface OverrideError {
  code: OverrideErrorCode;
  message: string;
}

export type OverrideResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: OverrideError };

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
  try {
    await recomputePermissionProjectionsForChannel(serverId, channelId);
  } catch (error) {
    console.error("Failed to refresh channel permission projections:", {
      serverId,
      channelId,
      error,
    });
  }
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
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  // Check MANAGE_CHANNELS permission
  const permCheck = await checkManageChannelsPermission(
    actorUserId,
    channel.serverId,
  );
  if (!permCheck.ok) {
    return {
      ok: false,
      error: { code: permCheck.error.code, message: permCheck.error.message },
    };
  }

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

    return {
      ok: true,
      value: overrides.map((o) => ({
        channelId: o.channelId,
        roleId: o.roleId,
        allow: o.allow.toString(),
        deny: o.deny.toString(),
        role: o.role,
      })),
    };
  } catch (error) {
    console.error("Failed to get channel overrides:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to fetch channel overrides",
      },
    };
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
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  // Check MANAGE_CHANNELS permission
  const permCheck = await checkManageChannelsPermission(
    actorUserId,
    channel.serverId,
  );
  if (!permCheck.ok) {
    return {
      ok: false,
      error: { code: permCheck.error.code, message: permCheck.error.message },
    };
  }

  // Verify role exists and belongs to the same server
  const role = await db.query.roles.findFirst({
    where: and(eq(roles.id, roleId), eq(roles.serverId, channel.serverId)),
  });

  if (!role) {
    return {
      ok: false,
      error: {
        code: "ROLE_NOT_FOUND",
        message: "Role not found or does not belong to this server",
      },
    };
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
    } else {
      // Create new override
      await db.insert(channelPermissionOverrides).values({
        channelId,
        roleId,
        allow,
        deny,
      });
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

    return { ok: true, value: result };
  } catch (error) {
    console.error("Failed to set channel override:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to set channel override",
      },
    };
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
    return {
      ok: false,
      error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
    };
  }

  // Check MANAGE_CHANNELS permission
  const permCheck = await checkManageChannelsPermission(
    actorUserId,
    channel.serverId,
  );
  if (!permCheck.ok) {
    return {
      ok: false,
      error: { code: permCheck.error.code, message: permCheck.error.message },
    };
  }

  try {
    // Check if override exists
    const existing = await db.query.channelPermissionOverrides.findFirst({
      where: and(
        eq(channelPermissionOverrides.channelId, channelId),
        eq(channelPermissionOverrides.roleId, roleId),
      ),
    });

    if (!existing) {
      return {
        ok: false,
        error: {
          code: "OVERRIDE_NOT_FOUND",
          message: "Permission override not found",
        },
      };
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

    // Channel overrides affect effective channel permissions for members.
    await refreshChannelPermissionProjections(channel.serverId, channelId);

    // Publish channel override deleted event
    await publishChannelEvent(channel.serverId, {
      type: "channel:override_deleted",
      channelId,
      roleId,
    });

    return { ok: true, value: true };
  } catch (error) {
    console.error("Failed to delete channel override:", error);
    return {
      ok: false,
      error: {
        code: "INVALID_INPUT",
        message: "Failed to delete channel override",
      },
    };
  }
}
