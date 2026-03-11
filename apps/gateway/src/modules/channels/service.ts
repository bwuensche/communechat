// Channel and category business logic

import { db, channels, categories } from "@commune/db";
import type { CategoryRecord, ChannelRecord } from "@commune/db";
import { eq, and, isNull, sql, asc } from "drizzle-orm";
import type { Category, Channel } from "@commune/types";
import {
  checkManageChannelsPermission as checkManageChannelsPerm,
  checkMembership as checkMembershipPerm,
  getViewableChannelIds,
} from "../../platform/permissions";

// Limits
const MAX_CATEGORIES_PER_SERVER = 50;
const MAX_CHANNELS_PER_SERVER = 500;

// Error types
export type ChannelErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "CATEGORY_NOT_FOUND"
  | "CHANNEL_NOT_FOUND"
  | "DUPLICATE_CHANNEL_NAME"
  | "DUPLICATE_CATEGORY_NAME"
  | "CATEGORY_LIMIT_EXCEEDED"
  | "CHANNEL_LIMIT_EXCEEDED"
  | "INVALID_INPUT";

export interface ChannelError {
  code: ChannelErrorCode;
  message: string;
}

export type ChannelResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ChannelError };

// Transform database records to public types
function categoryToPublic(record: CategoryRecord): Category {
  return {
    id: record.id,
    serverId: record.serverId,
    name: record.name,
    position: record.position,
    createdAt: record.createdAt,
  };
}

function channelToPublic(record: ChannelRecord): Channel {
  return {
    id: record.id,
    serverId: record.serverId,
    categoryId: record.categoryId,
    name: record.name,
    type: record.type as "text" | "voice",
    topic: record.topic,
    position: record.position,
    createdAt: record.createdAt,
  };
}

/**
 * Wrapper for permission check that converts to ChannelResult type
 */
async function checkManageChannelsPermission(
  userId: string,
  serverId: string,
): Promise<ChannelResult<true>> {
  const result = await checkManageChannelsPerm(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

/**
 * Wrapper for membership check that converts to ChannelResult type
 */
async function checkMembership(
  userId: string,
  serverId: string,
): Promise<ChannelResult<true>> {
  const result = await checkMembershipPerm(userId, serverId);
  if (!result.ok) {
    return {
      ok: false,
      error: { code: result.error.code, message: result.error.message },
    };
  }
  return { ok: true, value: true };
}

// ============ Category Operations ============

/**
 * Create a new category in a server
 */
export async function createCategory(
  serverId: string,
  userId: string,
  name: string,
  position?: number,
): Promise<ChannelResult<Category>> {
  // Check permission
  const permCheck = await checkManageChannelsPermission(userId, serverId);
  if (!permCheck.ok) return permCheck;

  try {
    // Check category limit
    const categoryCount = await db
      .select({ count: sql<number>`count(*)` })
      .from(categories)
      .where(eq(categories.serverId, serverId));

    if (Number(categoryCount[0]?.count ?? 0) >= MAX_CATEGORIES_PER_SERVER) {
      return {
        ok: false,
        error: {
          code: "CATEGORY_LIMIT_EXCEEDED",
          message: `Maximum of ${MAX_CATEGORIES_PER_SERVER} categories per server`,
        },
      };
    }

    // Check for duplicate name
    const existing = await db.query.categories.findFirst({
      where: and(
        eq(categories.serverId, serverId),
        eq(categories.name, name.trim()),
      ),
    });

    if (existing) {
      return {
        ok: false,
        error: {
          code: "DUPLICATE_CATEGORY_NAME",
          message: "A category with this name already exists",
        },
      };
    }

    // Get max position if not provided
    let finalPosition = position;
    if (finalPosition === undefined) {
      const maxPosResult = await db
        .select({ maxPos: sql<number>`COALESCE(MAX(position), -1)` })
        .from(categories)
        .where(eq(categories.serverId, serverId));
      finalPosition = Number(maxPosResult[0]?.maxPos ?? -1) + 1;
    }

    // Create category
    const [newCategory] = await db
      .insert(categories)
      .values({
        serverId,
        name: name.trim(),
        position: finalPosition,
      })
      .returning();

    if (!newCategory) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create category" },
      };
    }

    return { ok: true, value: categoryToPublic(newCategory) };
  } catch (error) {
    console.error("Failed to create category:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create category" },
    };
  }
}

/**
 * Update a category
 */
export async function updateCategory(
  categoryId: string,
  userId: string,
  updates: { name?: string; position?: number },
): Promise<ChannelResult<Category>> {
  try {
    // Find category
    const category = await db.query.categories.findFirst({
      where: eq(categories.id, categoryId),
    });

    if (!category) {
      return {
        ok: false,
        error: { code: "CATEGORY_NOT_FOUND", message: "Category not found" },
      };
    }

    // Check permission
    const permCheck = await checkManageChannelsPermission(
      userId,
      category.serverId,
    );
    if (!permCheck.ok) return permCheck;

    // Check for duplicate name if updating name
    if (updates.name && updates.name.trim() !== category.name) {
      const existing = await db.query.categories.findFirst({
        where: and(
          eq(categories.serverId, category.serverId),
          eq(categories.name, updates.name.trim()),
        ),
      });

      if (existing) {
        return {
          ok: false,
          error: {
            code: "DUPLICATE_CATEGORY_NAME",
            message: "A category with this name already exists",
          },
        };
      }
    }

    // Update category
    const [updated] = await db
      .update(categories)
      .set({
        ...(updates.name && { name: updates.name.trim() }),
        ...(updates.position !== undefined && { position: updates.position }),
      })
      .where(eq(categories.id, categoryId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "CATEGORY_NOT_FOUND", message: "Category not found" },
      };
    }

    return { ok: true, value: categoryToPublic(updated) };
  } catch (error) {
    console.error("Failed to update category:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update category" },
    };
  }
}

/**
 * Delete a category (channels become uncategorized)
 */
export async function deleteCategory(
  categoryId: string,
  userId: string,
): Promise<ChannelResult<{ serverId: string }>> {
  try {
    // Find category
    const category = await db.query.categories.findFirst({
      where: eq(categories.id, categoryId),
    });

    if (!category) {
      return {
        ok: false,
        error: { code: "CATEGORY_NOT_FOUND", message: "Category not found" },
      };
    }

    // Check permission
    const permCheck = await checkManageChannelsPermission(
      userId,
      category.serverId,
    );
    if (!permCheck.ok) return permCheck;

    // Delete category (channels will have categoryId set to NULL due to ON DELETE SET NULL)
    await db.delete(categories).where(eq(categories.id, categoryId));

    return { ok: true, value: { serverId: category.serverId } };
  } catch (error) {
    console.error("Failed to delete category:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to delete category" },
    };
  }
}

// ============ Channel Operations ============

/**
 * Create a new channel in a server
 */
export async function createChannel(
  serverId: string,
  userId: string,
  data: {
    name: string;
    type: "text" | "voice";
    categoryId?: string | null;
    topic?: string;
    position?: number;
  },
): Promise<ChannelResult<Channel>> {
  // Check permission
  const permCheck = await checkManageChannelsPermission(userId, serverId);
  if (!permCheck.ok) return permCheck;

  try {
    // Check channel limit
    const channelCount = await db
      .select({ count: sql<number>`count(*)` })
      .from(channels)
      .where(eq(channels.serverId, serverId));

    if (Number(channelCount[0]?.count ?? 0) >= MAX_CHANNELS_PER_SERVER) {
      return {
        ok: false,
        error: {
          code: "CHANNEL_LIMIT_EXCEEDED",
          message: `Maximum of ${MAX_CHANNELS_PER_SERVER} channels per server`,
        },
      };
    }

    // Verify category exists if provided
    if (data.categoryId) {
      const category = await db.query.categories.findFirst({
        where: and(
          eq(categories.id, data.categoryId),
          eq(categories.serverId, serverId),
        ),
      });

      if (!category) {
        return {
          ok: false,
          error: { code: "CATEGORY_NOT_FOUND", message: "Category not found" },
        };
      }
    }

    // Check for duplicate name within the same category (or uncategorized)
    const existingChannel = await db.query.channels.findFirst({
      where: and(
        eq(channels.serverId, serverId),
        data.categoryId
          ? eq(channels.categoryId, data.categoryId)
          : isNull(channels.categoryId),
        eq(channels.name, data.name),
      ),
    });

    if (existingChannel) {
      return {
        ok: false,
        error: {
          code: "DUPLICATE_CHANNEL_NAME",
          message: "A channel with this name already exists in this category",
        },
      };
    }

    // Get max position if not provided
    let finalPosition = data.position;
    if (finalPosition === undefined) {
      const maxPosResult = await db
        .select({ maxPos: sql<number>`COALESCE(MAX(position), -1)` })
        .from(channels)
        .where(
          and(
            eq(channels.serverId, serverId),
            data.categoryId
              ? eq(channels.categoryId, data.categoryId)
              : isNull(channels.categoryId),
          ),
        );
      finalPosition = Number(maxPosResult[0]?.maxPos ?? -1) + 1;
    }

    // Create channel
    const [newChannel] = await db
      .insert(channels)
      .values({
        serverId,
        categoryId: data.categoryId || null,
        name: data.name,
        type: data.type,
        topic: data.topic || null,
        position: finalPosition,
      })
      .returning();

    if (!newChannel) {
      return {
        ok: false,
        error: { code: "INVALID_INPUT", message: "Failed to create channel" },
      };
    }

    return { ok: true, value: channelToPublic(newChannel) };
  } catch (error) {
    console.error("Failed to create channel:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to create channel" },
    };
  }
}

/**
 * Update a channel
 */
export async function updateChannel(
  channelId: string,
  userId: string,
  updates: {
    name?: string;
    topic?: string | null;
    categoryId?: string | null;
    position?: number;
  },
): Promise<ChannelResult<Channel>> {
  try {
    // Find channel
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    // Check permission
    const permCheck = await checkManageChannelsPermission(
      userId,
      channel.serverId,
    );
    if (!permCheck.ok) return permCheck;

    // Determine target category (for duplicate name check)
    const targetCategoryId =
      updates.categoryId !== undefined
        ? updates.categoryId
        : channel.categoryId;

    // Verify target category exists if provided
    if (targetCategoryId) {
      const category = await db.query.categories.findFirst({
        where: and(
          eq(categories.id, targetCategoryId),
          eq(categories.serverId, channel.serverId),
        ),
      });

      if (!category) {
        return {
          ok: false,
          error: { code: "CATEGORY_NOT_FOUND", message: "Category not found" },
        };
      }
    }

    // Check for duplicate name if updating name or changing category
    const targetName = updates.name || channel.name;
    if (updates.name || updates.categoryId !== undefined) {
      const existingChannel = await db.query.channels.findFirst({
        where: and(
          eq(channels.serverId, channel.serverId),
          targetCategoryId
            ? eq(channels.categoryId, targetCategoryId)
            : isNull(channels.categoryId),
          eq(channels.name, targetName),
        ),
      });

      if (existingChannel && existingChannel.id !== channelId) {
        return {
          ok: false,
          error: {
            code: "DUPLICATE_CHANNEL_NAME",
            message: "A channel with this name already exists in this category",
          },
        };
      }
    }

    // Build update object
    const updateObj: Partial<ChannelRecord> = {};
    if (updates.name !== undefined) updateObj.name = updates.name;
    if (updates.topic !== undefined) updateObj.topic = updates.topic;
    if (updates.categoryId !== undefined)
      updateObj.categoryId = updates.categoryId;
    if (updates.position !== undefined) updateObj.position = updates.position;

    // Update channel
    const [updated] = await db
      .update(channels)
      .set(updateObj)
      .where(eq(channels.id, channelId))
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    return { ok: true, value: channelToPublic(updated) };
  } catch (error) {
    console.error("Failed to update channel:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to update channel" },
    };
  }
}

/**
 * Delete a channel
 */
export async function deleteChannel(
  channelId: string,
  userId: string,
): Promise<ChannelResult<{ serverId: string }>> {
  try {
    // Find channel
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    // Check permission
    const permCheck = await checkManageChannelsPermission(
      userId,
      channel.serverId,
    );
    if (!permCheck.ok) return permCheck;

    // Delete channel (messages will need to be handled when F004 is implemented)
    await db.delete(channels).where(eq(channels.id, channelId));

    return { ok: true, value: { serverId: channel.serverId } };
  } catch (error) {
    console.error("Failed to delete channel:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to delete channel" },
    };
  }
}

/**
 * Bulk reorder channels
 */
export async function reorderChannels(
  serverId: string,
  userId: string,
  positions: Array<{
    id: string;
    position: number;
    categoryId?: string | null;
  }>,
): Promise<ChannelResult<void>> {
  // Check permission
  const permCheck = await checkManageChannelsPermission(userId, serverId);
  if (!permCheck.ok) return permCheck;

  try {
    // Update each channel in a transaction
    await db.transaction(async (tx) => {
      for (const pos of positions) {
        const updateObj: { position: number; categoryId?: string | null } = {
          position: pos.position,
        };
        if (pos.categoryId !== undefined) {
          updateObj.categoryId = pos.categoryId;
        }

        await tx
          .update(channels)
          .set(updateObj)
          .where(and(eq(channels.id, pos.id), eq(channels.serverId, serverId)));
      }
    });

    return { ok: true, value: undefined };
  } catch (error) {
    console.error("Failed to reorder channels:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to reorder channels" },
    };
  }
}

// ============ Query Operations ============

/**
 * Get all channels and categories for a server, grouped
 */
export async function getServerChannels(
  serverId: string,
  userId: string,
): Promise<
  ChannelResult<{
    categories: Array<Category & { channels: Channel[] }>;
    uncategorized: Channel[];
  }>
> {
  // Check membership
  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) return memberCheck;

  try {
    // Get all categories for the server
    const serverCategories = await db.query.categories.findMany({
      where: eq(categories.serverId, serverId),
      orderBy: [asc(categories.position)],
    });

    // Get all channels for the server
    const serverChannels = await db.query.channels.findMany({
      where: eq(channels.serverId, serverId),
      orderBy: [asc(channels.position)],
    });

    // Filter channels by VIEW_CHANNELS permission (respects channel overrides)
    const viewableResult = await getViewableChannelIds(userId, serverId);
    const viewableIds = viewableResult.ok
      ? new Set(viewableResult.value)
      : new Set<string>();
    const filteredChannels = serverChannels.filter((ch) =>
      viewableIds.has(ch.id),
    );

    // Group channels by category
    const channelsByCategory = new Map<string | null, Channel[]>();
    for (const channel of filteredChannels) {
      const key = channel.categoryId;
      if (!channelsByCategory.has(key)) {
        channelsByCategory.set(key, []);
      }
      channelsByCategory.get(key)!.push(channelToPublic(channel));
    }

    // Build response
    const categoriesWithChannels = serverCategories.map((cat) => ({
      ...categoryToPublic(cat),
      channels: channelsByCategory.get(cat.id) || [],
    }));

    const uncategorized = channelsByCategory.get(null) || [];

    return {
      ok: true,
      value: {
        categories: categoriesWithChannels,
        uncategorized,
      },
    };
  } catch (error) {
    console.error("Failed to get server channels:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch channels" },
    };
  }
}

/**
 * Get a single channel by ID
 */
export async function getChannel(
  channelId: string,
  userId: string,
): Promise<ChannelResult<Channel>> {
  try {
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    // Check membership
    const memberCheck = await checkMembership(userId, channel.serverId);
    if (!memberCheck.ok) return memberCheck;

    return { ok: true, value: channelToPublic(channel) };
  } catch (error) {
    console.error("Failed to get channel:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch channel" },
    };
  }
}

/**
 * Get basic channel info (for pub/sub and internal use)
 * No permission checks - this is for internal service communication
 */
export async function getChannelInfo(
  channelId: string,
): Promise<ChannelResult<{ channelId: string; serverId: string }>> {
  try {
    const channel = await db.query.channels.findFirst({
      where: eq(channels.id, channelId),
    });

    if (!channel) {
      return {
        ok: false,
        error: { code: "CHANNEL_NOT_FOUND", message: "Channel not found" },
      };
    }

    return {
      ok: true,
      value: { channelId: channel.id, serverId: channel.serverId },
    };
  } catch (error) {
    console.error("Failed to get channel info:", error);
    return {
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to fetch channel info" },
    };
  }
}
