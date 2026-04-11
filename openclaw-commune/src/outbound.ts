/**
 * Outbound message sending — channel, DM, and thread targets.
 */
import type { CommuneRuntime } from "./runtime.js";
import { httpError, getDefaultAccountId } from "./runtime.js";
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

  const accountId = getDefaultAccountId(runtime);

  const body: Record<string, unknown> = { content };
  if (options.fileIds?.length) body.fileIds = options.fileIds;
  if (options.artifactIds?.length) body.artifactIds = options.artifactIds;
  if (nonce) body.nonce = nonce;
  if (components) body.components = components;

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
    throw httpError("Failed to send message", response.status, errorBody);
  }

  const result = await response.json();
  const msg = result.message ?? result;
  return {
    messageId: msg.id ?? msg.messageId,
    channelId: msg.channelId ?? target.id,
    timestamp: msg.createdAt ?? msg.timestamp ?? new Date().toISOString(),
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
  const accountId = getDefaultAccountId(runtime);
  const log = runtime.api.logger;

  // Upload each file
  const fileIds: string[] = [];
  for (const file of files) {
    const formData = new FormData();
    formData.append("file", file);

    const uploadPath = `channels/${encodeURIComponent(target.id)}/files`;
    log.debug("Uploading file", { filename: file.name, path: uploadPath });

    const uploadResponse = await runtime.http.upload(
      accountId,
      uploadPath,
      formData,
    );

    if (!uploadResponse.ok) {
      const errorBody = await uploadResponse.text();
      throw httpError(
        `Failed to upload file ${file.name}`,
        uploadResponse.status,
        errorBody,
      );
    }

    const uploadResult = await uploadResponse.json();
    const fileObj = uploadResult.file ?? uploadResult;
    fileIds.push(fileObj.id ?? fileObj.fileId);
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
  const response = await runtime.http.fetch(
    accountId,
    "dm/conversations/find-or-create",
    {
      method: "POST",
      body: JSON.stringify({ targetUserId: userId }),
    },
  );

  if (!response.ok) {
    const errorBody = await response.text();
    throw httpError(
      "Failed to resolve DM conversation",
      response.status,
      errorBody,
    );
  }

  const result = await response.json();
  const conversation = result.conversation ?? result;
  return conversation.id ?? conversation.conversationId;
}
