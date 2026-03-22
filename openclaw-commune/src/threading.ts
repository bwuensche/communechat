/**
 * Threading — create threads and reply to existing threads.
 */
import type { CommuneRuntime } from "./runtime.js";
import { httpError, getDefaultAccountId } from "./runtime.js";
import type {
  CreateThreadOptions,
  ReplyToThreadOptions,
  ListThreadsOptions,
  ThreadResult,
  ThreadSummary,
  SendResult,
} from "./types/plugin-sdk.js";

// Re-export for backward compatibility (voice.ts and effects.ts import from here)
export { getDefaultAccountId } from "./runtime.js";

/**
 * Create a new thread on a message.
 * POST messages/{messageId}/thread
 */
export async function createThread(
  runtime: CommuneRuntime,
  options: CreateThreadOptions,
): Promise<ThreadResult> {
  const accountId = getDefaultAccountId(runtime);
  const { messageId, content, name, fileIds } = options;

  const res = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}/thread`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, name, fileIds }),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to create thread", res.status, err);
  }

  const data = (await res.json()) as {
    thread: { id: string };
    firstReply: { id: string };
  };
  return { threadId: data.thread.id, messageId: data.firstReply.id };
}

/**
 * Reply to an existing thread.
 * POST threads/{threadId}/messages
 */
export async function replyToThread(
  runtime: CommuneRuntime,
  options: ReplyToThreadOptions,
): Promise<SendResult> {
  const accountId = getDefaultAccountId(runtime);
  const { threadId, content, fileIds } = options;

  const res = await runtime.http.fetch(
    accountId,
    `threads/${encodeURIComponent(threadId)}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, fileIds }),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to reply to thread", res.status, err);
  }

  const data = (await res.json()) as SendResult;
  return {
    messageId: data.messageId,
    channelId: data.channelId,
    timestamp: data.timestamp,
  };
}

/**
 * List threads in a channel.
 * GET channels/{channelId}/threads
 */
export async function listThreads(
  runtime: CommuneRuntime,
  options: ListThreadsOptions,
): Promise<ThreadSummary[]> {
  const accountId = getDefaultAccountId(runtime);
  const { channelId, limit, includeArchived } = options;

  const params = new URLSearchParams();
  if (limit != null) params.set("limit", String(limit));
  if (includeArchived) params.set("includeArchived", "true");

  const query = params.toString();
  const path = `channels/${encodeURIComponent(channelId)}/threads${query ? `?${query}` : ""}`;

  const res = await runtime.http.fetch(accountId, path, { method: "GET" });

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to list threads", res.status, err);
  }

  const data = (await res.json()) as { threads: ThreadSummary[] };
  return data.threads;
}
