// Webhook dispatch service - sends events to bot webhook URLs and posts responses

import { db, botInvocations, type BotRecord } from "@commune/db";
import type { BotWebhookPayload, BotWebhookResponse } from "@commune/types";
import * as chatClient from "../lib/chat-client";
import { computeSignature } from "../lib/signature";
import { validateWebhookUrlBeforeFetch } from "../lib/url-validator";
import type { MessageNewEvent } from "../lib/pubsub";

const WEBHOOK_TIMEOUT_MS = 10_000;

/**
 * Dispatch a message event to a bot's webhook and handle the response.
 */
export async function dispatchToBot(
  bot: BotRecord,
  event: MessageNewEvent,
  serverId: string,
  triggerType: "mention" | "keyword",
): Promise<void> {
  const startTime = Date.now();
  let webhookStatus: number | null = null;
  let responseMessageId: string | null = null;
  let error: string | null = null;

  try {
    const payload: BotWebhookPayload = {
      type: "message",
      bot: {
        id: bot.id,
        userId: bot.userId,
        username: bot.name,
      },
      message: {
        id: event.message.id,
        channelId: event.message.channelId,
        serverId,
        content: event.message.content,
        author: {
          id: event.message.author.id,
          username: event.message.author.username,
          displayName: event.message.author.displayName,
        },
        mentionsUserIds: event.message.mentionsUserIds,
        attachments: event.message.attachments,
        createdAt:
          typeof event.message.createdAt === "string"
            ? event.message.createdAt
            : new Date(event.message.createdAt).toISOString(),
      },
      trigger: triggerType,
    };

    // Defense-in-depth: validate webhook URL with DNS resolution before fetch
    const urlCheck = await validateWebhookUrlBeforeFetch(bot.webhookUrl);
    if (!urlCheck.ok) {
      error = `Webhook URL blocked (SSRF protection): ${urlCheck.error}`;
      console.warn(
        `[bots] Blocked webhook dispatch for bot ${bot.id}: ${urlCheck.error}`,
      );
      return;
    }

    const bodyStr = JSON.stringify(payload);
    const signature = computeSignature(bodyStr, bot.webhookSecret);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

    let response: Response;
    try {
      response = await fetch(bot.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Commune-Bot-Id": bot.id,
          "X-Commune-Signature": signature,
        },
        body: bodyStr,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    webhookStatus = response.status;

    // 204 or null content = no response
    if (response.status === 204) {
      return;
    }

    if (!response.ok) {
      error = `Webhook returned HTTP ${response.status}`;
      return;
    }

    const result = (await response.json()) as BotWebhookResponse;

    if (result.content) {
      // Post the bot's response as a message
      const msgResult = await chatClient.createMessage(
        event.message.channelId,
        bot.userId,
        result.content,
      );
      if (msgResult.ok) {
        responseMessageId = msgResult.value.id;
      } else {
        error = `Failed to post bot response: ${msgResult.error.message}`;
      }
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "AbortError") {
      error = "Webhook request timed out";
    } else {
      error = err instanceof Error ? err.message : "Unknown webhook error";
    }
    console.error(`[bots] Webhook dispatch failed for bot ${bot.id}:`, error);
  } finally {
    const durationMs = Date.now() - startTime;

    // Log the invocation (fire and forget)
    db.insert(botInvocations)
      .values({
        botId: bot.id,
        channelId: event.message.channelId,
        triggerMessageId: event.message.id,
        responseMessageId,
        triggerType,
        webhookStatus,
        webhookDurationMs: durationMs,
        error,
      })
      .catch((logErr) => {
        console.error("[bots] Failed to log invocation:", logErr);
      });
  }
}
