// F057: Webhook CRUD service
// Manages inbound webhook lifecycle — create, list, update, delete, regenerate tokens

import { db, webhooks, actors, members, channels } from "@commune/db";
import { eq, and, isNull } from "drizzle-orm";
import { randomBytes, createHash } from "crypto";
import { nanoid } from "nanoid";
import { Permissions } from "@commune/types";
import type {
  Webhook,
  WebhookWithChannel,
  WebhookCreateInput,
  WebhookCreateResponse,
  WebhookUpdateInput,
  WebhookRegenerateResponse,
  WebhookType,
} from "@commune/types";
import { type Result, ok, err } from "../../platform/result";
import { checkPermission } from "../../platform/permissions";
import { createAuditLog } from "../admin/audit-service";
import { createMessage } from "../messages/service";
import { getChannelWithServer } from "../../platform/data-helpers";
import { publishMessageEvent } from "../../platform/pubsub";
import { log } from "../../platform/logger";

// Error types
export type WebhookErrorCode =
  | "NOT_FOUND"
  | "PERMISSION_DENIED"
  | "NOT_MEMBER"
  | "INVALID_INPUT"
  | "CHANNEL_NOT_FOUND";

export type WebhookResult<T> = Result<T, WebhookErrorCode>;

const TOKEN_PREFIX = "cwh_";

function generateWebhookToken(): {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const rawBytes = randomBytes(48);
  const rawToken = `${TOKEN_PREFIX}${Buffer.from(rawBytes).toString("base64url")}`;
  const tokenHash = createHash("sha256").update(rawToken).digest("hex");
  const tokenPrefix = rawToken.slice(0, 12);
  return { rawToken, tokenHash, tokenPrefix };
}

function buildIngestUrl(webhookId: string, rawToken: string): string {
  const baseUrl = process.env.PUBLIC_URL || "http://localhost:3000";
  return `${baseUrl}/api/v1/webhooks/ingest/${webhookId}/${rawToken}`;
}

function webhookToPublic(record: typeof webhooks.$inferSelect): Webhook {
  return {
    id: record.id,
    channelId: record.channelId,
    serverId: record.serverId,
    actorId: record.actorId,
    name: record.name,
    tokenPrefix: record.tokenPrefix,
    webhookType: record.webhookType as WebhookType,
    createdById: record.createdById,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * Verify the channel belongs to the specified server
 */
async function verifyChannelInServer(
  channelId: string,
  serverId: string,
): Promise<WebhookResult<true>> {
  const channel = await db.query.channels.findFirst({
    where: and(eq(channels.id, channelId), eq(channels.serverId, serverId)),
  });

  if (!channel) {
    return err("CHANNEL_NOT_FOUND", "Channel not found in this server");
  }

  return ok(true);
}

/**
 * Check MANAGE_SERVER permission, mapping error codes to webhook error codes
 */
async function checkManageServerPerm(
  userId: string,
  serverId: string,
): Promise<WebhookResult<true>> {
  const permResult = await checkPermission(
    userId,
    serverId,
    Permissions.MANAGE_SERVER,
    "You do not have permission to manage webhooks",
  );
  if (!permResult.ok) {
    return err(
      permResult.error.code as WebhookErrorCode,
      permResult.error.message,
    );
  }
  return ok(true);
}

/**
 * Create a new inbound webhook
 */
export async function createWebhook(
  serverId: string,
  channelId: string,
  createdById: string,
  data: WebhookCreateInput,
): Promise<WebhookResult<WebhookCreateResponse>> {
  try {
    // 1. Check permission
    const permCheck = await checkManageServerPerm(createdById, serverId);
    if (!permCheck.ok) return permCheck;

    // 2. Verify channel belongs to server
    const channelCheck = await verifyChannelInServer(channelId, serverId);
    if (!channelCheck.ok) return channelCheck;

    // 3. Generate token
    const { rawToken, tokenHash, tokenPrefix } = generateWebhookToken();

    // 4. Create actor + member + webhook in a transaction
    const result = await db.transaction(async (tx) => {
      // Create actor with webhook type
      const username = `webhook-${nanoid(8)}`;
      const [newActor] = await tx
        .insert(actors)
        .values({
          username,
          displayName: data.name,
          actorType: "webhook",
          avatarUrl: data.avatarUrl ?? null,
        })
        .returning();

      if (!newActor) {
        throw new Error("Failed to create webhook actor");
      }

      // Add actor as server member
      await tx.insert(members).values({
        userId: newActor.id,
        serverId,
      });

      // Insert webhook
      const [newWebhook] = await tx
        .insert(webhooks)
        .values({
          channelId,
          serverId,
          actorId: newActor.id,
          name: data.name,
          tokenHash,
          tokenPrefix,
          webhookType: data.webhookType || "generic",
          createdById,
        })
        .returning();

      if (!newWebhook) {
        throw new Error("Failed to create webhook");
      }

      return newWebhook;
    });

    // 5. Audit log (fire-and-forget)
    createAuditLog(serverId, createdById, "WEBHOOK_CREATE", {
      targetType: "channel",
      targetId: channelId,
      changes: {
        after: { name: data.name, webhookType: data.webhookType || "generic" },
      },
    }).catch((error) =>
      log.error({ error }, "Failed to create webhook audit log"),
    );

    // 6. Return response with raw token
    const webhook = webhookToPublic(result);
    const url = buildIngestUrl(result.id, rawToken);

    return ok({ webhook, token: rawToken, url });
  } catch (error) {
    log.error({ error }, "Failed to create webhook");
    return err("INVALID_INPUT", "Failed to create webhook");
  }
}

/**
 * List non-deleted webhooks for a server with channel names
 */
export async function listWebhooks(
  serverId: string,
  userId: string,
): Promise<WebhookResult<WebhookWithChannel[]>> {
  try {
    // Check permission
    const permCheck = await checkManageServerPerm(userId, serverId);
    if (!permCheck.ok) return permCheck;

    const rows = await db
      .select({
        webhook: webhooks,
        channelName: channels.name,
      })
      .from(webhooks)
      .innerJoin(channels, eq(webhooks.channelId, channels.id))
      .where(and(eq(webhooks.serverId, serverId), isNull(webhooks.deletedAt)));

    const result: WebhookWithChannel[] = rows.map((row) => ({
      ...webhookToPublic(row.webhook),
      channelName: row.channelName,
    }));

    return ok(result);
  } catch (error) {
    log.error({ error }, "Failed to list webhooks");
    return err("INVALID_INPUT", "Failed to list webhooks");
  }
}

/**
 * Get a single webhook
 */
export async function getWebhook(
  webhookId: string,
  serverId: string,
  userId: string,
): Promise<WebhookResult<Webhook>> {
  try {
    // Check permission
    const permCheck = await checkManageServerPerm(userId, serverId);
    if (!permCheck.ok) return permCheck;

    const webhook = await db.query.webhooks.findFirst({
      where: and(
        eq(webhooks.id, webhookId),
        eq(webhooks.serverId, serverId),
        isNull(webhooks.deletedAt),
      ),
    });

    if (!webhook) {
      return err("NOT_FOUND", "Webhook not found");
    }

    return ok(webhookToPublic(webhook));
  } catch (error) {
    log.error({ error }, "Failed to get webhook");
    return err("INVALID_INPUT", "Failed to get webhook");
  }
}

/**
 * Update a webhook's name, channelId, or webhookType
 */
export async function updateWebhook(
  webhookId: string,
  serverId: string,
  userId: string,
  data: WebhookUpdateInput,
): Promise<WebhookResult<Webhook>> {
  try {
    // Check permission
    const permCheck = await checkManageServerPerm(userId, serverId);
    if (!permCheck.ok) return permCheck;

    // Get existing webhook
    const existing = await db.query.webhooks.findFirst({
      where: and(
        eq(webhooks.id, webhookId),
        eq(webhooks.serverId, serverId),
        isNull(webhooks.deletedAt),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Webhook not found");
    }

    // If changing channel, verify it belongs to the server
    if (data.channelId && data.channelId !== existing.channelId) {
      const channelCheck = await verifyChannelInServer(
        data.channelId,
        serverId,
      );
      if (!channelCheck.ok) return channelCheck;
    }

    // Build update
    const updateFields: Record<string, unknown> = {};
    if (data.name !== undefined) updateFields.name = data.name;
    if (data.channelId !== undefined) updateFields.channelId = data.channelId;
    if (data.webhookType !== undefined)
      updateFields.webhookType = data.webhookType;

    if (Object.keys(updateFields).length === 0) {
      return ok(webhookToPublic(existing));
    }

    const [updated] = await db
      .update(webhooks)
      .set(updateFields)
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.serverId, serverId)))
      .returning();

    if (!updated) {
      return err("INVALID_INPUT", "Failed to update webhook");
    }

    // Update the actor displayName if name changed
    if (data.name !== undefined) {
      await db
        .update(actors)
        .set({ displayName: data.name })
        .where(eq(actors.id, existing.actorId))
        .catch((error) =>
          log.error({ error }, "Failed to update webhook actor displayName"),
        );
    }

    // Audit log (fire-and-forget)
    createAuditLog(serverId, userId, "WEBHOOK_UPDATE", {
      targetType: "channel",
      targetId: updated.channelId,
      changes: {
        before: {
          name: existing.name,
          channelId: existing.channelId,
          webhookType: existing.webhookType,
        },
        after: {
          name: updated.name,
          channelId: updated.channelId,
          webhookType: updated.webhookType,
        },
      },
    }).catch((error) =>
      log.error({ error }, "Failed to create webhook update audit log"),
    );

    return ok(webhookToPublic(updated));
  } catch (error) {
    log.error({ error }, "Failed to update webhook");
    return err("INVALID_INPUT", "Failed to update webhook");
  }
}

/**
 * Soft delete a webhook
 */
export async function deleteWebhook(
  webhookId: string,
  serverId: string,
  requesterId: string,
): Promise<WebhookResult<{ deleted: true }>> {
  try {
    // Check permission
    const permCheck = await checkManageServerPerm(requesterId, serverId);
    if (!permCheck.ok) return permCheck;

    const existing = await db.query.webhooks.findFirst({
      where: and(
        eq(webhooks.id, webhookId),
        eq(webhooks.serverId, serverId),
        isNull(webhooks.deletedAt),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Webhook not found");
    }

    await db
      .update(webhooks)
      .set({ deletedAt: new Date() })
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.serverId, serverId)));

    // Audit log (fire-and-forget)
    createAuditLog(serverId, requesterId, "WEBHOOK_DELETE", {
      targetType: "channel",
      targetId: existing.channelId,
      changes: {
        before: { name: existing.name, webhookType: existing.webhookType },
      },
    }).catch((error) =>
      log.error({ error }, "Failed to create webhook delete audit log"),
    );

    return ok({ deleted: true });
  } catch (error) {
    log.error({ error }, "Failed to delete webhook");
    return err("INVALID_INPUT", "Failed to delete webhook");
  }
}

/**
 * Regenerate a webhook token
 */
export async function regenerateToken(
  webhookId: string,
  serverId: string,
  userId: string,
): Promise<WebhookResult<WebhookRegenerateResponse>> {
  try {
    // Check permission
    const permCheck = await checkManageServerPerm(userId, serverId);
    if (!permCheck.ok) return permCheck;

    const existing = await db.query.webhooks.findFirst({
      where: and(
        eq(webhooks.id, webhookId),
        eq(webhooks.serverId, serverId),
        isNull(webhooks.deletedAt),
      ),
    });

    if (!existing) {
      return err("NOT_FOUND", "Webhook not found");
    }

    // Generate new token
    const { rawToken, tokenHash, tokenPrefix } = generateWebhookToken();

    await db
      .update(webhooks)
      .set({ tokenHash, tokenPrefix })
      .where(and(eq(webhooks.id, webhookId), eq(webhooks.serverId, serverId)));

    // Audit log (fire-and-forget)
    createAuditLog(serverId, userId, "WEBHOOK_TOKEN_REGENERATE", {
      targetType: "channel",
      targetId: existing.channelId,
      changes: {
        after: { name: existing.name },
      },
    }).catch((error) =>
      log.error({ error }, "Failed to create token regenerate audit log"),
    );

    const url = buildIngestUrl(webhookId, rawToken);

    return ok({ token: rawToken, url });
  } catch (error) {
    log.error({ error }, "Failed to regenerate webhook token");
    return err("INVALID_INPUT", "Failed to regenerate token");
  }
}

/**
 * Send a test message through the webhook
 */
export async function testWebhook(
  webhookId: string,
  serverId: string,
  userId: string,
): Promise<WebhookResult<{ messageId: string }>> {
  try {
    // Check permission
    const permCheck = await checkManageServerPerm(userId, serverId);
    if (!permCheck.ok) return permCheck;

    const webhook = await db.query.webhooks.findFirst({
      where: and(
        eq(webhooks.id, webhookId),
        eq(webhooks.serverId, serverId),
        isNull(webhooks.deletedAt),
      ),
    });

    if (!webhook) {
      return err("NOT_FOUND", "Webhook not found");
    }

    // Send a test message as the webhook actor
    const testContent = `This is a test message from webhook **${webhook.name}**. If you see this, the webhook is working correctly.`;

    const messageResult = await createMessage(
      webhook.channelId,
      webhook.actorId,
      testContent,
    );

    if (!messageResult.ok) {
      return err(
        "INVALID_INPUT",
        `Failed to send test message: ${messageResult.error.message}`,
      );
    }

    // Publish message event
    const channelInfo = await getChannelWithServer(webhook.channelId);
    if (channelInfo.ok) {
      publishMessageEvent(channelInfo.value.serverId, {
        type: "message:new",
        channelId: webhook.channelId,
        message: messageResult.value,
      }).catch((error) =>
        log.error({ error }, "Failed to publish test webhook message event"),
      );
    }

    return ok({ messageId: messageResult.value.id });
  } catch (error) {
    log.error({ error }, "Failed to test webhook");
    return err("INVALID_INPUT", "Failed to test webhook");
  }
}
