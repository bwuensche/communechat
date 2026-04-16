/**
 * Outbound message sending — channel, DM, and thread targets.
 *
 * Every send is paced through a per-account token-bucket queue (see
 * send-queue.ts). The bucket defaults (10/s sustained, burst 20, maxQueue 100)
 * can be overridden via `channels.commune.rateLimit.outbound` in OpenClaw
 * config — see config.ts.
 */
import type { CommuneRuntime } from "./runtime.js";
import { httpError, getDefaultAccountId } from "./runtime.js";
import type { SendOptions, SendResult } from "./types/plugin-sdk.js";
import { getChannelConfig } from "./config.js";
import {
  getBucket,
  DEFAULT_BUCKET_OPTIONS,
  type TokenBucketOptions,
} from "./send-queue.js";
import { sendWithRetry } from "./send-retry.js";

/**
 * Resolve the token-bucket options for an account from the channel config,
 * falling back to DEFAULT_BUCKET_OPTIONS for any field omitted. Validation
 * (integer, positive) lives on the config parse path — this helper assumes
 * the config has already been validated.
 */
function resolveBucketOptions(runtime: CommuneRuntime): TokenBucketOptions {
  const channelCfg = getChannelConfig(runtime.api);
  const cfg = channelCfg.rateLimit?.outbound;
  return {
    sustainedPerSecond:
      cfg?.sustainedPerSecond ?? DEFAULT_BUCKET_OPTIONS.sustainedPerSecond,
    burst: cfg?.burst ?? DEFAULT_BUCKET_OPTIONS.burst,
    maxQueue: cfg?.maxQueue ?? DEFAULT_BUCKET_OPTIONS.maxQueue,
  };
}

/**
 * Ensure an outbound message carries a nonce.
 *
 * As of Commune F062, the gateway provides **server-side nonce dedup** on the
 * channel, DM, and thread-reply POST paths via a `message_nonces` table with a
 * unique index on `(scope_type, scope_id, author_id, nonce)`. A retried POST
 * that carries the same nonce returns the originally stored message row with
 * 201 instead of creating a duplicate. This makes retry on the outbound path
 * **safe** as long as retries reuse the SAME nonce on every attempt.
 *
 * The nonce also powers the web client's optimistic-update reconciliation —
 * the gateway forwards it to the Redis pub/sub broadcast so the browser can
 * match the real row back to its optimistic local copy.
 *
 * Contract for any future retry logic in this plugin:
 *   1. Generate the nonce ONCE at the start of a send (or accept caller-
 *      supplied if present).
 *   2. On transport failure, retry with the SAME nonce — do NOT generate
 *      a new one. The gateway's dedup table relies on stable nonces.
 *   3. Nonces should be UUIDv4 (or any high-entropy ≤64 char string).
 */
function ensureNonce(options: SendOptions): SendOptions {
  if (options.nonce) return options;
  return { ...options, nonce: crypto.randomUUID() };
}

/**
 * Send a text message to a channel, DM, or thread.
 *
 * Enqueues the HTTP work on the account's token bucket. Throws
 * `OutboundQueueOverflowError` synchronously if the queue is full.
 */
export async function sendText(
  runtime: CommuneRuntime,
  options: SendOptions,
): Promise<SendResult> {
  const accountId = getDefaultAccountId(runtime);
  const bucket = getBucket(accountId, () => resolveBucketOptions(runtime));
  // `ensureNonce` runs ONCE here, outside the retry loop, so every retry
  // attempt carries the same nonce. That's the F062 idempotency contract —
  // see the ensureNonce doc comment. Changing this invariant re-opens the
  // double-post window.
  const withNonce = ensureNonce(options);
  // enqueue may throw OutboundQueueOverflowError synchronously — propagate
  // it. The retry wrapper runs INSIDE the bucket's work function so one
  // bucket slot covers all attempts.
  return bucket.enqueue(() =>
    sendWithRetry(() => performSendText(runtime, accountId, withNonce)),
  );
}

async function performSendText(
  runtime: CommuneRuntime,
  accountId: string,
  options: SendOptions,
): Promise<SendResult> {
  const { target, content, nonce, components } = options;
  const log = runtime.api.logger;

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
      throw new Error(
        `Unsupported target type: ${(target as { type: unknown }).type}`,
      );
  }

  log.debug("Sending text message", { path, target: target.type });

  const response = await runtime.http.fetch(accountId, path, {
    method: "POST",
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw httpError(
      "Failed to send message",
      response.status,
      errorBody,
      response,
    );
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
        uploadResponse,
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
      response,
    );
  }

  const result = await response.json();
  const conversation = result.conversation ?? result;
  return conversation.id ?? conversation.conversationId;
}
