// F057: Webhook ingest service
// Handles incoming webhook payloads — token verification, formatting, message creation, delivery logging

import { db, webhooks, webhookDeliveries } from "@commune/db";
import { eq, and, isNull, lt, desc } from "drizzle-orm";
import { createHash, timingSafeEqual } from "crypto";
import type { WebhookDelivery, WebhookFormatterResult } from "@commune/types";
import { type Result, ok, err } from "../../platform/result";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import { getFormatter } from "./formatters/index";
import { createMessage } from "../messages/service";
import { getChannelWithServer } from "../../platform/data-helpers";
import { publishMessageEvent } from "../../platform/pubsub";
import { log } from "../../platform/logger";
import type { ComponentMessage } from "@commune/types";

// Error types
export type IngestErrorCode =
  | "NOT_FOUND"
  | "TOKEN_INVALID"
  | "RATE_LIMITED"
  | "INVALID_INPUT";

export type IngestResult<T> = Result<T, IngestErrorCode>;

const webhookLog = log.getChild("webhooks");

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/**
 * Handle an incoming webhook ingest request
 */
export async function handleIngest(
  webhookId: string,
  rawToken: string,
  body: unknown,
  rawBody?: string,
  headers?: Record<string, string>,
): Promise<IngestResult<{ messageId: string }>> {
  const startTime = Date.now();

  try {
    // 1. Look up webhook
    const webhook = await db.query.webhooks.findFirst({
      where: and(eq(webhooks.id, webhookId), isNull(webhooks.deletedAt)),
    });

    if (!webhook) {
      // Return TOKEN_INVALID instead of NOT_FOUND to prevent webhook ID enumeration
      await logDelivery(
        webhookId,
        "error",
        null,
        "Webhook not found",
        null,
        rawBody,
        Date.now() - startTime,
      );
      return err("TOKEN_INVALID", "Invalid webhook token");
    }

    // 2. Verify token via timing-safe comparison
    const providedHash = hashToken(rawToken);
    const storedHashBuf = Buffer.from(webhook.tokenHash, "hex");
    const providedHashBuf = Buffer.from(providedHash, "hex");

    if (
      storedHashBuf.length !== providedHashBuf.length ||
      !timingSafeEqual(storedHashBuf, providedHashBuf)
    ) {
      await logDelivery(
        webhookId,
        "error",
        null,
        "Invalid token",
        null,
        rawBody,
        Date.now() - startTime,
      );
      return err("TOKEN_INVALID", "Invalid webhook token");
    }

    // 3. Rate limit
    const rateLimit = await checkRateLimitGeneric(
      webhookId,
      "webhookIngest",
      RATE_LIMITS.webhookIngest,
    );
    if (!rateLimit.allowed) {
      await logDelivery(
        webhookId,
        "error",
        null,
        "Rate limited",
        null,
        rawBody,
        Date.now() - startTime,
      );
      return err(
        "RATE_LIMITED",
        "Webhook rate limit exceeded. Please try again later.",
      );
    }

    // 4. Get formatter and format payload
    const formatter = getFormatter(webhook.webhookType);
    if (!formatter) {
      await logDelivery(
        webhookId,
        "error",
        null,
        `Unknown webhook type: ${webhook.webhookType}`,
        null,
        rawBody,
        Date.now() - startTime,
      );
      return err(
        "INVALID_INPUT",
        `Unknown webhook type: ${webhook.webhookType}`,
      );
    }

    let formatted: WebhookFormatterResult;
    try {
      formatted = formatter(body, { headers });
    } catch (formatError) {
      const message =
        formatError instanceof Error
          ? formatError.message
          : "Failed to format payload";
      await logDelivery(
        webhookId,
        "error",
        null,
        message,
        null,
        rawBody,
        Date.now() - startTime,
      );
      return err("INVALID_INPUT", message);
    }

    // 5. Create message
    const messageResult = await createMessage(
      webhook.channelId,
      webhook.actorId,
      formatted.content,
      undefined,
      formatted.components as ComponentMessage | undefined,
    );

    if (!messageResult.ok) {
      await logDelivery(
        webhookId,
        "error",
        null,
        messageResult.error.message,
        null,
        rawBody,
        Date.now() - startTime,
      );
      return err(
        "INVALID_INPUT",
        `Failed to create message: ${messageResult.error.message}`,
      );
    }

    // 6. Publish message event
    const channelInfo = await getChannelWithServer(webhook.channelId);
    if (channelInfo.ok) {
      publishMessageEvent(channelInfo.value.serverId, {
        type: "message:new",
        channelId: webhook.channelId,
        message: messageResult.value,
      }).catch((error) =>
        webhookLog.error("Failed to publish webhook message event", { error }),
      );
    }

    // 7. Log successful delivery
    const durationMs = Date.now() - startTime;
    await logDelivery(
      webhookId,
      "success",
      200,
      null,
      messageResult.value.id,
      rawBody,
      durationMs,
    );

    return ok({ messageId: messageResult.value.id });
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const message = error instanceof Error ? error.message : "Internal error";
    webhookLog.error("Webhook ingest failed", { error, webhookId });

    // Best-effort delivery log
    await logDelivery(
      webhookId,
      "error",
      null,
      message,
      null,
      rawBody,
      durationMs,
    ).catch(() => {});

    return err("INVALID_INPUT", "Failed to process webhook");
  }
}

/**
 * Log a delivery attempt to the webhook_deliveries table
 */
const MAX_LOG_BODY_BYTES = 4096; // 4KB max stored per delivery (WHOOK-002)

async function logDelivery(
  webhookId: string,
  status: "success" | "error",
  statusCode: number | null,
  errorMessage: string | null,
  messageId: string | null,
  requestBody: string | null | undefined,
  durationMs: number,
): Promise<void> {
  try {
    const truncatedBody = requestBody
      ? requestBody.length > MAX_LOG_BODY_BYTES
        ? requestBody.slice(0, MAX_LOG_BODY_BYTES) + "...[truncated]"
        : requestBody
      : null;

    await db.insert(webhookDeliveries).values({
      webhookId,
      status,
      statusCode,
      errorMessage,
      messageId,
      requestBody: truncatedBody,
      durationMs,
    });
  } catch (error) {
    webhookLog.error("Failed to log webhook delivery", { error, webhookId });
  }
}

/**
 * Get paginated delivery log for a webhook
 */
export async function getDeliveries(
  webhookId: string,
  limit: number = 50,
  offset: number = 0,
): Promise<IngestResult<WebhookDelivery[]>> {
  try {
    const rows = await db
      .select({
        id: webhookDeliveries.id,
        webhookId: webhookDeliveries.webhookId,
        status: webhookDeliveries.status,
        statusCode: webhookDeliveries.statusCode,
        errorMessage: webhookDeliveries.errorMessage,
        messageId: webhookDeliveries.messageId,
        durationMs: webhookDeliveries.durationMs,
        createdAt: webhookDeliveries.createdAt,
      })
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.webhookId, webhookId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(limit)
      .offset(offset);

    const deliveries: WebhookDelivery[] = rows.map((row) => ({
      id: row.id,
      webhookId: row.webhookId,
      status: row.status as "success" | "error",
      statusCode: row.statusCode,
      errorMessage: row.errorMessage,
      messageId: row.messageId,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
    }));

    return ok(deliveries);
  } catch (error) {
    webhookLog.error("Failed to get webhook deliveries", { error });
    return err("INVALID_INPUT", "Failed to fetch deliveries");
  }
}

/**
 * Cleanup old webhook deliveries
 * Deletes deliveries older than the specified retention period
 * Exported for use by the scheduled cleanup job in index.ts
 */
export async function cleanupOldDeliveries(
  retentionDays: number = 7,
): Promise<number> {
  if (retentionDays < 1) {
    webhookLog.error(
      "cleanupOldDeliveries: retentionDays must be >= 1, refusing to run",
    );
    return 0;
  }

  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);

    const result = await db
      .delete(webhookDeliveries)
      .where(lt(webhookDeliveries.createdAt, cutoffDate))
      .returning({ id: webhookDeliveries.id });

    return result.length;
  } catch (error) {
    webhookLog.error("Failed to cleanup old webhook deliveries", { error });
    return 0;
  }
}
