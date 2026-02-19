// Bot CRUD service - manages bot lifecycle

import {
  db,
  eq,
  and,
  desc,
  bots,
  users,
  members,
  memberRoles,
  roles,
  botInvocations,
  type BotRecord,
  type NewBot,
} from "@commune/db";
import { Permissions, type BotConfig } from "@commune/types";
import { computePermissions, hasPermission } from "@commune/permissions";

// Generate a random hex string for webhook secrets
function generateSecret(length = 64): string {
  const bytes = new Uint8Array(length / 2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Generate a random password hash (bot doesn't log in, just needs a placeholder)
function generatePlaceholderHash(): string {
  return `$bot$${crypto.randomUUID()}`;
}

/**
 * Check that the user is a server member with MANAGE_SERVER permission.
 */
async function checkManageServerPermission(
  userId: string,
  serverId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const membership = await db.query.members.findFirst({
    where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
  });
  if (!membership) {
    return { ok: false, error: "You are not a member of this server" };
  }

  const userRoles = await db
    .select({ permissions: roles.permissions })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
    );

  const everyoneRole = await db.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });

  const allPermissions = [
    everyoneRole?.permissions ?? 0n,
    ...userRoles.map((r) => r.permissions),
  ];
  const combined = computePermissions(allPermissions);

  if (!hasPermission(combined, Permissions.MANAGE_SERVER)) {
    return {
      ok: false,
      error: "You need MANAGE_SERVER permission to manage bots",
    };
  }

  return { ok: true };
}

export interface CreateBotInput {
  name: string;
  webhookUrl: string;
  description?: string;
  avatarUrl?: string;
  config?: BotConfig;
}

export interface UpdateBotInput {
  name?: string;
  webhookUrl?: string;
  description?: string;
  avatarUrl?: string;
  enabled?: boolean;
  config?: BotConfig;
}

/**
 * Create a new bot for a server.
 * Creates: user row (userType='bot'), member row, member role assignment, bot row.
 */
export async function createBot(
  serverId: string,
  ownerId: string,
  input: CreateBotInput,
): Promise<{ ok: true; value: BotRecord } | { ok: false; error: string }> {
  // Require MANAGE_SERVER permission
  const permCheck = await checkManageServerPermission(ownerId, serverId);
  if (!permCheck.ok) {
    return permCheck;
  }

  const config: BotConfig = input.config || {
    triggers: { onMention: true },
  };

  try {
    // Create bot user
    const [botUser] = await db
      .insert(users)
      .values({
        username: input.name,
        email: `bot+${crypto.randomUUID()}@commune.internal`,
        passwordHash: generatePlaceholderHash(),
        displayName: input.name,
        avatarUrl: input.avatarUrl || null,
        userType: "bot",
        emailVerified: true,
        status: "online",
      })
      .returning();
    if (!botUser) {
      return { ok: false, error: "Failed to create bot user" };
    }

    // Add bot user as a member of the server
    await db.insert(members).values({
      userId: botUser.id,
      serverId,
    });

    // Assign default role so the bot gets SEND_MESSAGES permission
    const defaultRole = await db.query.roles.findFirst({
      where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
    });

    if (defaultRole) {
      await db.insert(memberRoles).values({
        userId: botUser.id,
        serverId,
        roleId: defaultRole.id,
      });
    }

    // Create the bot record
    const webhookSecret = generateSecret();
    const [bot] = await db
      .insert(bots)
      .values({
        serverId,
        userId: botUser.id,
        ownerId,
        name: input.name,
        avatarUrl: input.avatarUrl || null,
        webhookUrl: input.webhookUrl,
        webhookSecret,
        description: input.description || null,
        config,
      })
      .returning();
    if (!bot) {
      return { ok: false, error: "Failed to create bot" };
    }

    return { ok: true, value: bot };
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to create bot";
    // Check for unique constraint violation on username
    if (message.includes("idx_users_username") || message.includes("unique")) {
      return { ok: false, error: `Username "${input.name}" is already taken` };
    }
    if (message.includes("idx_bots_server_name")) {
      return {
        ok: false,
        error: `A bot named "${input.name}" already exists in this server`,
      };
    }
    console.error("Failed to create bot:", error);
    return { ok: false, error: message };
  }
}

/**
 * List all bots for a server. Requires server membership.
 */
export async function listBots(
  serverId: string,
  userId: string,
): Promise<{ ok: true; value: BotRecord[] } | { ok: false; error: string }> {
  const membership = await db.query.members.findFirst({
    where: and(eq(members.serverId, serverId), eq(members.userId, userId)),
  });
  if (!membership) {
    return { ok: false, error: "You are not a member of this server" };
  }

  const result = await db.query.bots.findMany({
    where: eq(bots.serverId, serverId),
    orderBy: [bots.createdAt],
  });
  return { ok: true, value: result };
}

/**
 * Get a single bot by ID.
 */
export async function getBot(botId: string): Promise<BotRecord | undefined> {
  return db.query.bots.findFirst({
    where: eq(bots.id, botId),
  });
}

/**
 * Get all enabled bots, grouped by serverId.
 */
export async function getAllEnabledBots(): Promise<BotRecord[]> {
  return db.query.bots.findMany({
    where: eq(bots.enabled, true),
  });
}

/**
 * Update a bot. Only the owner can update.
 */
export async function updateBot(
  botId: string,
  ownerId: string,
  input: UpdateBotInput,
): Promise<{ ok: true; value: BotRecord } | { ok: false; error: string }> {
  const existing = await getBot(botId);
  if (!existing) {
    return { ok: false, error: "Bot not found" };
  }
  if (existing.ownerId !== ownerId) {
    return { ok: false, error: "Only the bot owner can update it" };
  }

  const updates: Partial<NewBot> = { updatedAt: new Date() };
  if (input.name !== undefined) updates.name = input.name;
  if (input.webhookUrl !== undefined) updates.webhookUrl = input.webhookUrl;
  if (input.description !== undefined) updates.description = input.description;
  if (input.avatarUrl !== undefined) updates.avatarUrl = input.avatarUrl;
  if (input.enabled !== undefined) updates.enabled = input.enabled;
  if (input.config !== undefined) updates.config = input.config;

  try {
    const [updated] = await db
      .update(bots)
      .set(updates)
      .where(eq(bots.id, botId))
      .returning();
    if (!updated) {
      return { ok: false, error: "Bot not found" };
    }

    // If name changed, also update the user display name
    if (input.name !== undefined) {
      await db
        .update(users)
        .set({ displayName: input.name, updatedAt: new Date() })
        .where(eq(users.id, existing.userId));
    }

    return { ok: true, value: updated };
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to update bot";
    console.error("Failed to update bot:", error);
    return { ok: false, error: message };
  }
}

/**
 * Delete a bot and its associated user + member records.
 */
export async function deleteBot(
  botId: string,
  ownerId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = await getBot(botId);
  if (!existing) {
    return { ok: false, error: "Bot not found" };
  }
  if (existing.ownerId !== ownerId) {
    return { ok: false, error: "Only the bot owner can delete it" };
  }

  // Delete bot record (cascades to invocations)
  await db.delete(bots).where(eq(bots.id, botId));

  // Delete member record
  await db
    .delete(members)
    .where(
      and(
        eq(members.userId, existing.userId),
        eq(members.serverId, existing.serverId),
      ),
    );

  // Delete user record
  await db.delete(users).where(eq(users.id, existing.userId));

  return { ok: true };
}

/**
 * Regenerate a bot's webhook secret. Only the owner can regenerate.
 */
export async function regenerateSecret(
  botId: string,
  ownerId: string,
): Promise<
  { ok: true; value: { webhookSecret: string } } | { ok: false; error: string }
> {
  const existing = await getBot(botId);
  if (!existing) {
    return { ok: false, error: "Bot not found" };
  }
  if (existing.ownerId !== ownerId) {
    return { ok: false, error: "Only the bot owner can regenerate the secret" };
  }

  const newSecret = generateSecret();

  await db
    .update(bots)
    .set({ webhookSecret: newSecret, updatedAt: new Date() })
    .where(eq(bots.id, botId));

  return { ok: true, value: { webhookSecret: newSecret } };
}

/**
 * Get recent invocations for a bot.
 */
export async function getInvocations(botId: string, limit = 50) {
  return db.query.botInvocations.findMany({
    where: eq(botInvocations.botId, botId),
    orderBy: [desc(botInvocations.createdAt)],
    limit,
  });
}
