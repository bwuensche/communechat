/**
 * Threading — create threads and reply to existing threads.
 */
import type { CommuneRuntime } from "./runtime.js";
import type {
  CreateThreadOptions,
  ReplyToThreadOptions,
  ThreadResult,
  SendResult,
} from "./types/plugin-sdk.js";

/**
 * Return the first connected account ID from the runtime WS map.
 * Throws if no accounts are connected.
 */
export function getDefaultAccountId(runtime: CommuneRuntime): string {
  const first = runtime.ws.keys().next();
  if (first.done) {
    throw new Error("No connected Commune accounts");
  }
  return first.value;
}

/**
 * Create a new thread on a message.
 * POST channels/{channelId}/messages/{messageId}/threads
 */
export async function createThread(
  runtime: CommuneRuntime,
  options: CreateThreadOptions,
): Promise<ThreadResult> {
  const accountId = getDefaultAccountId(runtime);
  const { channelId, messageId, content, name, fileIds } = options;

  const res = await runtime.http.fetch(
    accountId,
    `channels/${channelId}/messages/${messageId}/threads`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, name, fileIds }),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to create thread: ${res.status} ${err}`);
  }

  const data = (await res.json()) as { threadId: string; messageId: string };
  return { threadId: data.threadId, messageId: data.messageId };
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
    `threads/${threadId}/messages`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, fileIds }),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to reply to thread: ${res.status} ${err}`);
  }

  const data = (await res.json()) as SendResult;
  return {
    messageId: data.messageId,
    channelId: data.channelId,
    timestamp: data.timestamp,
  };
}
