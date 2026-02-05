// HTTP client for calling Chat Service from Bots Service
// Simplified version - only needs to create messages as the bot

const CHAT_SERVICE_URL =
  process.env.CHAT_SERVICE_URL || "http://localhost:3001";

export type ChatServiceResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

export interface MessageWithAuthor {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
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

export async function createMessage(
  channelId: string,
  authorId: string,
  content: string,
): Promise<ChatServiceResult<MessageWithAuthor>> {
  try {
    const response = await fetchWithTimeout(`${CHAT_SERVICE_URL}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channelId, authorId, content }),
    });
    return (await response.json()) as ChatServiceResult<MessageWithAuthor>;
  } catch (error) {
    console.error("Chat service error:", error);
    return {
      ok: false,
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Chat service is temporarily unavailable",
      },
    };
  }
}
