// Reply service - handles HMAC-authenticated bot replies

import * as botService from "./bot-service";
import * as chatClient from "../lib/chat-client";
import { verifySignature } from "../lib/signature";
import type { ChatServiceResult, MessageWithAuthor } from "../lib/chat-client";

export async function handleBotReply(
  botId: string,
  rawBody: string,
  signature: string,
  payload: { channelId: string; content: string },
): Promise<
  | { ok: true; value: MessageWithAuthor }
  | {
      ok: false;
      status: 401 | 403 | 404 | 502;
      error: { code: string; message: string };
    }
> {
  const bot = await botService.getBot(botId);
  if (!bot) {
    return {
      ok: false,
      status: 404,
      error: { code: "NOT_FOUND", message: "Bot not found" },
    };
  }

  if (!bot.enabled) {
    return {
      ok: false,
      status: 403,
      error: { code: "BOT_DISABLED", message: "Bot is disabled" },
    };
  }

  if (!verifySignature(rawBody, signature, bot.webhookSecret)) {
    return {
      ok: false,
      status: 401,
      error: { code: "INVALID_SIGNATURE", message: "Invalid HMAC signature" },
    };
  }

  const result: ChatServiceResult<MessageWithAuthor> =
    await chatClient.createMessage(
      payload.channelId,
      bot.userId,
      payload.content,
    );

  if (!result.ok) {
    return {
      ok: false,
      status: 502,
      error: result.error,
    };
  }

  return { ok: true, value: result.value };
}
