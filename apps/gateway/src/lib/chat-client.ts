// HTTP client for calling Chat Service
// Gateway uses this to proxy requests to the separate Chat Service

const CHAT_SERVICE_URL =
  process.env.CHAT_SERVICE_URL || "http://localhost:3001";

// Discriminated union for service results
export type ChatServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

// Message types
export interface MessageAuthor {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
  thumbnailUrl?: string | null;
}

export interface MessageWithAuthor {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
  author: MessageAuthor;
  attachments?: Attachment[];
}

// Channel types
export interface Channel {
  id: string;
  serverId: string;
  categoryId: string | null;
  name: string;
  type: "text" | "voice";
  topic: string | null;
  position: number;
  createdAt: Date;
}

export interface Category {
  id: string;
  serverId: string;
  name: string;
  position: number;
  createdAt: Date;
}

export interface ChannelInfo {
  channelId: string;
  serverId: string;
}

export interface ServerChannels {
  categories: Array<Category & { channels: Channel[] }>;
  uncategorized: Channel[];
}

// Delete result type
export interface DeleteMessageResult {
  channelId: string;
  serverId: string;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeout = 5000,
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
}

async function handleFetchError<T>(
  error: unknown,
): Promise<ChatServiceResult<T>> {
  console.error("Chat service error:", error);
  return {
    ok: false,
    error: {
      code: "SERVICE_UNAVAILABLE",
      message: "Chat service is temporarily unavailable",
    },
  };
}

// ============ Message Operations ============

export async function createMessage(
  channelId: string,
  authorId: string,
  content: string,
  fileIds?: string[],
  nonce?: string,
  components?: unknown,
): Promise<ChatServiceResult<MessageWithAuthor>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channelId,
        authorId,
        content,
        fileIds,
        nonce,
        ...(components ? { components } : {}),
      }),
    });
    return (await response.json()) as ChatServiceResult<MessageWithAuthor>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getMessage(
  messageId: string,
  userId: string,
): Promise<ChatServiceResult<MessageWithAuthor>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/${messageId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<MessageWithAuthor>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getMessages(
  channelId: string,
  userId: string,
  options: {
    limit?: number;
    before?: string;
    after?: string;
    authorId?: string;
    around?: string;
  } = {},
): Promise<ChatServiceResult<MessageWithAuthor[]>> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.before) params.set("before", options.before);
  if (options.after) params.set("after", options.after);
  if (options.authorId) params.set("authorId", options.authorId);
  if (options.around) params.set("around", options.around);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/channel/${channelId}?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<MessageWithAuthor[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function updateMessage(
  messageId: string,
  userId: string,
  content: string,
  components?: unknown,
): Promise<ChatServiceResult<MessageWithAuthor>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/${messageId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          content,
          ...(components !== undefined ? { components } : {}),
        }),
      },
    );
    return (await response.json()) as ChatServiceResult<MessageWithAuthor>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function deleteMessage(
  messageId: string,
  userId: string,
): Promise<ChatServiceResult<DeleteMessageResult>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/${messageId}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as ChatServiceResult<DeleteMessageResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Channel Operations ============

export async function getChannelsForServer(
  serverId: string,
  userId: string,
): Promise<ChatServiceResult<ServerChannels>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/server/${serverId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ServerChannels>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getChannel(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<Channel>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/${channelId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<Channel>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function createChannel(
  serverId: string,
  userId: string,
  data: {
    name: string;
    type?: "text" | "voice";
    categoryId?: string | null;
    topic?: string;
    position?: number;
  },
): Promise<ChatServiceResult<Channel>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/channels`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serverId, userId, ...data }),
    });
    return (await response.json()) as ChatServiceResult<Channel>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function updateChannel(
  channelId: string,
  userId: string,
  data: {
    name?: string;
    topic?: string | null;
    categoryId?: string | null;
    position?: number;
  },
): Promise<ChatServiceResult<Channel>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/${channelId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...data }),
      },
    );
    return (await response.json()) as ChatServiceResult<Channel>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function deleteChannel(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<{ serverId: string }>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/${channelId}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as ChatServiceResult<{ serverId: string }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Category Operations ============

export async function createCategory(
  serverId: string,
  userId: string,
  data: { name: string; position?: number },
): Promise<ChatServiceResult<Category>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/categories`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serverId, userId, ...data }),
      },
    );
    return (await response.json()) as ChatServiceResult<Category>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function updateCategory(
  categoryId: string,
  userId: string,
  data: { name?: string; position?: number },
): Promise<ChatServiceResult<Category>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/categories/${categoryId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...data }),
      },
    );
    return (await response.json()) as ChatServiceResult<Category>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function deleteCategory(
  categoryId: string,
  userId: string,
): Promise<ChatServiceResult<{ serverId: string }>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/categories/${categoryId}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as ChatServiceResult<{ serverId: string }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function reorderChannels(
  serverId: string,
  userId: string,
  positions: Array<{
    id: string;
    position: number;
    categoryId?: string | null;
  }>,
): Promise<ChatServiceResult<void>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/reorder`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serverId, userId, positions }),
      },
    );
    return (await response.json()) as ChatServiceResult<void>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Search Operations ============

export interface SearchResult {
  messages: MessageWithAuthor[];
  total: number;
  hasMore: boolean;
}

export async function searchMessages(
  userId: string,
  serverId: string,
  options: {
    q: string;
    channelId?: string;
    authorId?: string;
    before?: string;
    after?: string;
    hasFile?: boolean;
    hasLink?: boolean;
    limit?: number;
    offset?: number;
  },
): Promise<ChatServiceResult<SearchResult>> {
  const params = new URLSearchParams({
    userId,
    serverId,
    q: options.q,
  });

  if (options.channelId) params.set("channelId", options.channelId);
  if (options.authorId) params.set("authorId", options.authorId);
  if (options.before) params.set("before", options.before);
  if (options.after) params.set("after", options.after);
  if (options.hasFile) params.set("hasFile", "true");
  if (options.hasLink) params.set("hasLink", "true");
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/search?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<SearchResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Reaction Operations (F012) ============

export interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
  hasReacted: boolean;
}

export interface ReactionResult {
  id: string;
  messageId: string;
  emoji: string;
  userId: string;
  username: string;
  createdAt: Date;
  serverId: string;
  channelId: string;
}

export interface ReactionRemoveResult {
  messageId: string;
  channelId: string;
  serverId: string;
  emoji: string;
  userId: string;
}

export async function addReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<ChatServiceResult<ReactionResult>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/reactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, userId, emoji }),
    });
    return (await response.json()) as ChatServiceResult<ReactionResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function removeReaction(
  messageId: string,
  userId: string,
  emoji: string,
  targetUserId?: string,
): Promise<ChatServiceResult<ReactionRemoveResult>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/reactions`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, userId, emoji, targetUserId }),
    });
    return (await response.json()) as ChatServiceResult<ReactionRemoveResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getMessageReactions(
  messageId: string,
  userId: string,
): Promise<ChatServiceResult<ReactionSummary[]>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/reactions/message/${messageId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ReactionSummary[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Thread Operations (F011) ============

export interface ThreadAuthor {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface ThreadWithPreview {
  id: string;
  channelId: string;
  parentMessageId: string;
  name: string | null;
  creatorId: string;
  replyCount: number;
  lastReplyAt: Date | null;
  lastReplyAuthorId: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  parentMessage: {
    id: string;
    content: string;
    author: ThreadAuthor;
  };
  lastReplyAuthor?: ThreadAuthor;
}

export interface ThreadSummary {
  id: string;
  replyCount: number;
  lastReplyAt: Date | null;
  lastReplyAuthor?: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
}

export interface ThreadMessageWithAuthor {
  id: string;
  threadId: string;
  channelId: string;
  content: string;
  editedAt: Date | null;
  createdAt: Date;
  author: MessageAuthor;
  attachments: Attachment[];
  reactions: ReactionSummary[];
}

export interface CreateThreadResult {
  thread: ThreadWithPreview;
  firstReply: ThreadMessageWithAuthor;
  serverId: string;
  nonce?: string;
}

export interface ReplyToThreadResult {
  message: ThreadMessageWithAuthor;
  replyCount: number;
  serverId: string;
  channelId: string;
  parentMessageId: string;
  nonce?: string;
}

export interface ArchiveThreadResult {
  threadId: string;
  channelId: string;
  parentMessageId: string;
  serverId: string;
}

export async function createThread(
  messageId: string,
  userId: string,
  content: string,
  name?: string,
  fileIds?: string[],
  nonce?: string,
): Promise<ChatServiceResult<CreateThreadResult>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/threads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messageId,
        userId,
        content,
        name,
        fileIds,
        nonce,
      }),
    });
    return (await response.json()) as ChatServiceResult<CreateThreadResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getThread(
  threadId: string,
  userId: string,
): Promise<ChatServiceResult<ThreadWithPreview>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/threads/${threadId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ThreadWithPreview>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getThreadReplies(
  threadId: string,
  userId: string,
  options: { limit?: number; before?: string; after?: string } = {},
): Promise<
  ChatServiceResult<{ messages: ThreadMessageWithAuthor[]; hasMore: boolean }>
> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.before) params.set("before", options.before);
  if (options.after) params.set("after", options.after);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/threads/${threadId}/messages?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<{
      messages: ThreadMessageWithAuthor[];
      hasMore: boolean;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function replyToThread(
  threadId: string,
  userId: string,
  content: string,
  fileIds?: string[],
  nonce?: string,
): Promise<ChatServiceResult<ReplyToThreadResult>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/threads/${threadId}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, content, fileIds, nonce }),
      },
    );
    return (await response.json()) as ChatServiceResult<ReplyToThreadResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getChannelThreads(
  channelId: string,
  userId: string,
  options: { limit?: number; includeArchived?: boolean } = {},
): Promise<ChatServiceResult<ThreadWithPreview[]>> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.includeArchived) params.set("includeArchived", "true");

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/threads/channel/${channelId}?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ThreadWithPreview[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function archiveThread(
  threadId: string,
  userId: string,
): Promise<ChatServiceResult<ArchiveThreadResult>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/threads/${threadId}/archive`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as ChatServiceResult<ArchiveThreadResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getThreadSummaries(
  messageIds: string[],
  userId: string,
): Promise<ChatServiceResult<Record<string, ThreadSummary>>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/threads/summaries`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageIds, userId }),
      },
    );
    return (await response.json()) as ChatServiceResult<
      Record<string, ThreadSummary>
    >;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Pin Operations (F016) ============

export interface PinnedMessageWithAuthor {
  id: string;
  channelId: string;
  content: string;
  pinnedAt: Date;
  pinnedBy: {
    id: string;
    username: string;
  };
  author: MessageAuthor;
  createdAt: Date;
}

export interface PinMessageResult {
  messageId: string;
  channelId: string;
  serverId: string;
  pinnedAt: Date;
}

export interface UnpinMessageResult {
  messageId: string;
  channelId: string;
  serverId: string;
}

export async function pinMessage(
  messageId: string,
  userId: string,
): Promise<ChatServiceResult<PinMessageResult>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/pins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, userId }),
    });
    return (await response.json()) as ChatServiceResult<PinMessageResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function unpinMessage(
  messageId: string,
  userId: string,
): Promise<ChatServiceResult<UnpinMessageResult>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/pins`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, userId }),
    });
    return (await response.json()) as ChatServiceResult<UnpinMessageResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getPinnedMessages(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<PinnedMessageWithAuthor[]>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/pins/channel/${channelId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<
      PinnedMessageWithAuthor[]
    >;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Message Streaming Operations ============

export interface StartStreamResult {
  streamId: string;
  messageId: string;
}

export interface AppendStreamResult {
  totalLength: number;
}

export interface EndStreamResult {
  messageId: string;
}

export async function startMessageStream(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<StartStreamResult>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/stream`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId, userId }),
      },
    );
    return (await response.json()) as ChatServiceResult<StartStreamResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function appendMessageStream(
  streamId: string,
  userId: string,
  content: string,
): Promise<ChatServiceResult<AppendStreamResult>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/stream/${streamId}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, content }),
      },
    );
    return (await response.json()) as ChatServiceResult<AppendStreamResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function endMessageStream(
  streamId: string,
  userId: string,
  components?: unknown,
): Promise<ChatServiceResult<EndStreamResult>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/stream/${streamId}/end`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...(components ? { components } : {}) }),
      },
    );
    return (await response.json()) as ChatServiceResult<EndStreamResult>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Component Interaction (GenUI) ============

export async function sendComponentInteraction(
  messageId: string,
  channelId: string,
  userId: string,
  username: string,
  action: string,
  kind: string,
  values?: string[],
  fields?: Record<string, string>,
): Promise<ChatServiceResult<{ published: boolean }>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/messages/component-interaction`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messageId,
          channelId,
          userId,
          username,
          action,
          kind,
          ...(values ? { values } : {}),
          ...(fields ? { fields } : {}),
        }),
      },
    );
    return (await response.json()) as ChatServiceResult<{ published: boolean }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Utility ============

export async function getChannelInfo(
  channelId: string,
): Promise<ChatServiceResult<ChannelInfo>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/channels/${channelId}/info`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ChannelInfo>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Read State Operations (F035) ============

export interface ChannelReadStateInfo {
  channelId: string;
  userId: string;
  lastReadAt: Date;
  lastReadMessageId: string | null;
}

export interface UnreadCount {
  channelId: string;
  unreadCount: number;
  hasUnread: boolean;
  // F036: Mention counts
  mentionCount: number;
  hasMention: boolean;
}

export async function getChannelReadState(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<ChannelReadStateInfo | null>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/read-state/channel/${channelId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ChannelReadStateInfo | null>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function markChannelAsRead(
  channelId: string,
  userId: string,
  upToMessageId?: string,
): Promise<ChatServiceResult<ChannelReadStateInfo>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/read-state/channel/${channelId}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, upToMessageId }),
      },
    );
    return (await response.json()) as ChatServiceResult<ChannelReadStateInfo>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getFirstUnreadMessageId(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<string | null>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/read-state/channel/${channelId}/first-unread?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<string | null>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getUnreadCountsForServer(
  serverId: string,
  userId: string,
): Promise<ChatServiceResult<UnreadCount[]>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/read-state/server/${serverId}/unread-counts?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<UnreadCount[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Agent API Operations (F038) ============

import type {
  AgentContextResponse,
  AgentSearchOptions,
  AgentSearchResponse,
  ChannelActivityResponse,
  AgentMemoryEntry,
  AgentThreadListResponse,
  AgentThreadListOptions,
  AgentThreadContext,
  AgentThreadContextOptions,
  AgentThreadActivityResponse,
  AgentThreadActivityOptions,
  BatchMessageResponse,
} from "@commune/types";

export async function getChannelContext(
  channelId: string,
  userId: string,
  options: { limit?: number; include?: string; since?: string } = {},
): Promise<ChatServiceResult<AgentContextResponse>> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.include) params.set("include", options.include);
  if (options.since) params.set("since", options.since);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/channels/${channelId}/context?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<AgentContextResponse>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getChannelActivity(
  channelId: string,
  userId: string,
  since: string,
): Promise<ChatServiceResult<ChannelActivityResponse>> {
  const params = new URLSearchParams({ userId, since });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/channels/${channelId}/activity?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<ChannelActivityResponse>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function searchMessagesForAgent(
  userId: string,
  serverId: string,
  options: AgentSearchOptions,
): Promise<ChatServiceResult<AgentSearchResponse>> {
  const params = new URLSearchParams({ userId, serverId, q: options.q });
  if (options.channelIds)
    params.set("channelIds", options.channelIds.join(","));
  if (options.channelNames)
    params.set("channelNames", options.channelNames.join(","));
  if (options.from) params.set("from", options.from);
  if (options.before) params.set("before", options.before);
  if (options.after) params.set("after", options.after);
  if (options.hasFile) params.set("hasFile", "true");
  if (options.hasLink) params.set("hasLink", "true");
  if (options.limit) params.set("limit", String(options.limit));
  if (options.offset) params.set("offset", String(options.offset));
  if (options.includeFacets) params.set("includeFacets", "true");
  if (options.inThread) params.set("inThread", options.inThread);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/search?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<AgentSearchResponse>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getAgentMemoryKeys(
  userId: string,
  prefix?: string,
): Promise<ChatServiceResult<{ keys: string[] }>> {
  const params = new URLSearchParams({ userId });
  if (prefix) params.set("prefix", prefix);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/memory/keys?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<{ keys: string[] }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getAgentMemoryValue(
  userId: string,
  key: string,
): Promise<ChatServiceResult<AgentMemoryEntry>> {
  const params = new URLSearchParams({ userId });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/memory/entries/${encodeURIComponent(key)}?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<AgentMemoryEntry>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function setAgentMemoryValue(
  userId: string,
  key: string,
  value: unknown,
): Promise<ChatServiceResult<AgentMemoryEntry>> {
  const params = new URLSearchParams({ userId });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/memory/entries/${encodeURIComponent(key)}?${params}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      },
    );
    return (await response.json()) as ChatServiceResult<AgentMemoryEntry>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function deleteAgentMemoryValue(
  userId: string,
  key: string,
): Promise<ChatServiceResult<boolean>> {
  const params = new URLSearchParams({ userId });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/memory/entries/${encodeURIComponent(key)}?${params}`,
      { method: "DELETE" },
    );
    return (await response.json()) as ChatServiceResult<boolean>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Agent Status Operations ============

export async function setAgentStatus(
  channelId: string,
  userId: string,
  text: string,
  color: string,
): Promise<ChatServiceResult<void>> {
  const params = new URLSearchParams({ userId });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/channels/${channelId}/status?${params}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, color }),
      },
    );
    return (await response.json()) as ChatServiceResult<void>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function clearAgentStatus(
  channelId: string,
  userId: string,
): Promise<ChatServiceResult<void>> {
  const params = new URLSearchParams({ userId });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent/channels/${channelId}/status?${params}`,
      { method: "DELETE" },
    );
    return (await response.json()) as ChatServiceResult<void>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Agent Thread Operations (F043) ============

export async function getAgentThreads(
  userId: string,
  options: AgentThreadListOptions = {},
): Promise<ChatServiceResult<AgentThreadListResponse>> {
  const params = new URLSearchParams({ userId });
  if (options.since) params.set("since", options.since);
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.limit) params.set("limit", String(options.limit));
  if (options.status) params.set("status", options.status);
  if (options.channelId) params.set("channelId", options.channelId);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent-threads/threads?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<AgentThreadListResponse>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getAgentThreadContext(
  threadId: string,
  userId: string,
  options: AgentThreadContextOptions = {},
): Promise<ChatServiceResult<AgentThreadContext>> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.since) params.set("since", options.since);
  if (options.include && options.include.length > 0) {
    params.set("include", options.include.join(","));
  }

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent-threads/threads/${threadId}/context?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<AgentThreadContext>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getAgentThreadActivity(
  userId: string,
  options: AgentThreadActivityOptions,
): Promise<ChatServiceResult<AgentThreadActivityResponse>> {
  const params = new URLSearchParams({ userId, since: options.since });
  if (options.channelId) params.set("channelId", options.channelId);
  if (options.limit) params.set("limit", String(options.limit));

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent-threads/threads/activity?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as ChatServiceResult<AgentThreadActivityResponse>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function batchGetMessages(
  userId: string,
  messageIds: string[],
): Promise<ChatServiceResult<BatchMessageResponse>> {
  const params = new URLSearchParams({ userId });

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/agent-threads/messages/batch?${params}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageIds }),
      },
    );
    return (await response.json()) as ChatServiceResult<BatchMessageResponse>;
  } catch (error) {
    return handleFetchError(error);
  }
}
