/**
 * Outbound message sending — channel, DM, and thread targets.
 */
import type { CommuneRuntime } from "./runtime.js";
import type { SendOptions, SendResult } from "./types/plugin-sdk.js";

/**
 * Send a text message to a channel, DM, or thread.
 */
export async function sendText(
  runtime: CommuneRuntime,
  options: SendOptions,
): Promise<SendResult> {
  const { target, content, nonce, components } = options;
  const log = runtime.api.logger;

  // Determine the account — for now use the first configured account
  // (channel.ts resolves the right accountId before calling)
  const accountId = target.serverId ?? getDefaultAccountId(runtime);

  const body: Record<string, unknown> = { content };
  if (options.fileIds?.length) body.fileIds = options.fileIds;
  if (nonce) body.nonce = nonce;
  if (components?.length) body.components = components;

  let path: string;

  switch (target.type) {
    case "channel":
      path = `channels/${encodeURIComponent(target.id)}/messages`;
      break;

    case "dm": {
      // Resolve or create conversation first
      const conversationId = await resolveConversation(
        runtime,
        accountId,
        target.userId!,
      );
      path = `dm/conversations/${encodeURIComponent(conversationId)}/messages`;
      break;
    }

    case "thread":
      path = `threads/${encodeURIComponent(target.id)}/messages`;
      break;

    default:
      throw new Error(`Unsupported target type: ${(target as any).type}`);
  }

  log.debug("Sending text message", { path, target: target.type });

  const response = await runtime.http.fetch(accountId, path, {
    method: "POST",
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Failed to send message: ${response.status} ${errorBody}`);
  }

  const result = await response.json();
  return {
    messageId: result.id ?? result.messageId,
    channelId: result.channelId ?? target.id,
    timestamp: result.createdAt ?? result.timestamp ?? new Date().toISOString(),
  };
}

/**
 * Send a message with media attachments.
 * Uploads files first, then sends the message with fileIds.
 */
export async function sendMedia(
  runtime: CommuneRuntime,
  options: SendOptions & { files: File[] },
): Promise<SendResult> {
  const { target, files, content, nonce, components } = options;
  const accountId = target.serverId ?? getDefaultAccountId(runtime);
  const log = runtime.api.logger;

  // Upload each file
  const fileIds: string[] = [];
  for (const file of files) {
    const formData = new FormData();
    formData.append("file", file);

    const uploadPath = `files/channels/${encodeURIComponent(target.id)}`;
    log.debug("Uploading file", { filename: file.name, path: uploadPath });

    const uploadResponse = await runtime.http.upload(
      accountId,
      uploadPath,
      formData,
    );

    if (!uploadResponse.ok) {
      const errorBody = await uploadResponse.text();
      throw new Error(
        `Failed to upload file ${file.name}: ${uploadResponse.status} ${errorBody}`,
      );
    }

    const uploadResult = await uploadResponse.json();
    fileIds.push(uploadResult.id ?? uploadResult.fileId);
  }

  // Send the message with fileIds
  return sendText(runtime, {
    target,
    content,
    nonce,
    components,
    fileIds,
  });
}

// ─── Helpers ────────────────────────────────────────────────────────

/**
 * Resolve or create a DM conversation with a user.
 */
async function resolveConversation(
  runtime: CommuneRuntime,
  accountId: string,
  userId: string,
): Promise<string> {
  const response = await runtime.http.fetch(accountId, "dm/conversations", {
    method: "POST",
    body: JSON.stringify({ participantIds: [userId] }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(
      `Failed to resolve DM conversation: ${response.status} ${errorBody}`,
    );
  }

  const result = await response.json();
  return result.id ?? result.conversationId;
}

/**
 * Get the first available account ID from the runtime cache or WS map.
 */
function getDefaultAccountId(runtime: CommuneRuntime): string {
  // Try the first connected WS
  const firstWs = runtime.ws.keys().next();
  if (!firstWs.done) return firstWs.value;

  // Try the first cached self
  const firstSelf = runtime.cache.selfInfo.keys().next();
  if (!firstSelf.done) return firstSelf.value;

  throw new Error("No Commune account connected");
}
