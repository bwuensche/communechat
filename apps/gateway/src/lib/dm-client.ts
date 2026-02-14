// HTTP client for calling Chat Service DM endpoints (F013)

import type {
  DMConversationWithParticipants,
  DMConversationPreview,
  DMMessageWithAuthor,
  ReactionSummary,
} from "@commune/types";

const CHAT_SERVICE_URL =
  process.env.CHAT_SERVICE_URL || "http://localhost:3001";

// Discriminated union for service results
export type DMServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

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
): Promise<DMServiceResult<T>> {
  console.error("DM service error:", error);
  return {
    ok: false,
    error: {
      code: "SERVICE_UNAVAILABLE",
      message: "Chat service is temporarily unavailable",
    },
  };
}

// ============ Conversation Operations ============

export async function createConversation(
  userId: string,
  participantIds: string[],
  name?: string,
): Promise<DMServiceResult<DMConversationWithParticipants>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ creatorId: userId, participantIds, name }),
      },
    );
    return (await response.json()) as DMServiceResult<DMConversationWithParticipants>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function findOrCreateDM(
  userId: string,
  targetUserId: string,
): Promise<DMServiceResult<DMConversationWithParticipants>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/find-or-create`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, targetUserId }),
      },
    );
    return (await response.json()) as DMServiceResult<DMConversationWithParticipants>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getConversation(
  conversationId: string,
  userId: string,
): Promise<DMServiceResult<DMConversationWithParticipants>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/${conversationId}?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as DMServiceResult<DMConversationWithParticipants>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getUserConversations(
  userId: string,
  options: { limit?: number; before?: string } = {},
): Promise<
  DMServiceResult<{ conversations: DMConversationPreview[]; hasMore: boolean }>
> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.before) params.set("before", options.before);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as DMServiceResult<{
      conversations: DMConversationPreview[];
      hasMore: boolean;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function updateGroupName(
  conversationId: string,
  userId: string,
  name: string,
): Promise<DMServiceResult<DMConversationWithParticipants>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/${conversationId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, name }),
      },
    );
    return (await response.json()) as DMServiceResult<DMConversationWithParticipants>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Message Operations ============

export async function sendMessage(
  conversationId: string,
  userId: string,
  content: string,
  nonce?: string,
  fileIds?: string[],
): Promise<
  DMServiceResult<{ message: DMMessageWithAuthor; participantIds: string[] }>
> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/${conversationId}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, content, nonce, fileIds }),
      },
    );
    return (await response.json()) as DMServiceResult<{
      message: DMMessageWithAuthor;
      participantIds: string[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getMessages(
  conversationId: string,
  userId: string,
  options: { limit?: number; before?: string; after?: string } = {},
): Promise<
  DMServiceResult<{ messages: DMMessageWithAuthor[]; hasMore: boolean }>
> {
  const params = new URLSearchParams({ userId });
  if (options.limit) params.set("limit", String(options.limit));
  if (options.before) params.set("before", options.before);
  if (options.after) params.set("after", options.after);

  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/${conversationId}/messages?${params}`,
      { method: "GET" },
    );
    return (await response.json()) as DMServiceResult<{
      messages: DMMessageWithAuthor[];
      hasMore: boolean;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function editMessage(
  messageId: string,
  userId: string,
  content: string,
): Promise<
  DMServiceResult<{ message: DMMessageWithAuthor; participantIds: string[] }>
> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/messages/${messageId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, content }),
      },
    );
    return (await response.json()) as DMServiceResult<{
      message: DMMessageWithAuthor;
      participantIds: string[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function deleteMessage(
  messageId: string,
  userId: string,
): Promise<
  DMServiceResult<{ conversationId: string; participantIds: string[] }>
> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/messages/${messageId}?userId=${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
      },
    );
    return (await response.json()) as DMServiceResult<{
      conversationId: string;
      participantIds: string[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Reaction Operations ============

export async function addReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<
  DMServiceResult<{ conversationId: string; participantIds: string[] }>
> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as DMServiceResult<{
      conversationId: string;
      participantIds: string[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function removeReaction(
  messageId: string,
  userId: string,
  emoji: string,
): Promise<
  DMServiceResult<{ conversationId: string; participantIds: string[] }>
> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/messages/${messageId}/reactions/${encodeURIComponent(emoji)}?userId=${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
      },
    );
    return (await response.json()) as DMServiceResult<{
      conversationId: string;
      participantIds: string[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getReactions(
  messageId: string,
  userId: string,
): Promise<DMServiceResult<ReactionSummary[]>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/messages/${messageId}/reactions?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as DMServiceResult<ReactionSummary[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Participant Operations ============

export async function addParticipant(
  conversationId: string,
  userId: string,
  userIdToAdd: string,
): Promise<DMServiceResult<DMConversationWithParticipants>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/${conversationId}/participants`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adderId: userId, userId: userIdToAdd }),
      },
    );
    return (await response.json()) as DMServiceResult<DMConversationWithParticipants>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function removeParticipant(
  conversationId: string,
  userId: string,
  userIdToRemove: string,
): Promise<DMServiceResult<{ left: boolean }>> {
  try {
    const response = await fetchWithTimeout(
      `${CHAT_SERVICE_URL}/dm/conversations/${conversationId}/participants/${userIdToRemove}?removerId=${encodeURIComponent(userId)}`,
      {
        method: "DELETE",
      },
    );
    return (await response.json()) as DMServiceResult<{ left: boolean }>;
  } catch (error) {
    return handleFetchError(error);
  }
}
