/**
 * Simple REST action wrappers — reactions, pins, edits, deletes.
 */
import type { CommuneRuntime } from "./runtime.js";
import type {
  ReactionOptions,
  EditMessageOptions,
} from "./types/plugin-sdk.js";

/**
 * Add a reaction to a message.
 */
export async function addReaction(
  runtime: CommuneRuntime,
  options: ReactionOptions,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);
  const { messageId, emoji } = options;

  const response = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}/reactions`,
    {
      method: "POST",
      body: JSON.stringify({ emoji }),
    },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to add reaction: ${response.status} ${body}`);
  }
}

/**
 * Remove a reaction from a message.
 */
export async function removeReaction(
  runtime: CommuneRuntime,
  options: ReactionOptions,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);
  const { messageId, emoji } = options;

  const response = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}/reactions/${encodeURIComponent(emoji)}`,
    { method: "DELETE" },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to remove reaction: ${response.status} ${body}`);
  }
}

/**
 * Pin a message.
 */
export async function pinMessage(
  runtime: CommuneRuntime,
  messageId: string,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}/pin`,
    { method: "POST" },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to pin message: ${response.status} ${body}`);
  }
}

/**
 * Unpin a message.
 */
export async function unpinMessage(
  runtime: CommuneRuntime,
  messageId: string,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}/pin`,
    { method: "DELETE" },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to unpin message: ${response.status} ${body}`);
  }
}

/**
 * Edit a message.
 */
export async function editMessage(
  runtime: CommuneRuntime,
  options: EditMessageOptions,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);
  const { messageId, content, components } = options;

  const body: Record<string, unknown> = { content };
  if (components?.length) body.components = components;

  const response = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
  );

  if (!response.ok) {
    const responseBody = await response.text();
    throw new Error(
      `Failed to edit message: ${response.status} ${responseBody}`,
    );
  }
}

/**
 * Delete a message.
 */
export async function deleteMessage(
  runtime: CommuneRuntime,
  messageId: string,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);

  const response = await runtime.http.fetch(
    accountId,
    `messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Failed to delete message: ${response.status} ${body}`);
  }
}

// ─── Helpers ────────────────────────────────────────────────────────

function getDefaultAccountId(runtime: CommuneRuntime): string {
  const firstWs = runtime.ws.keys().next();
  if (!firstWs.done) return firstWs.value;

  const firstSelf = runtime.cache.selfInfo.keys().next();
  if (!firstSelf.done) return firstSelf.value;

  throw new Error("No Commune account connected");
}
