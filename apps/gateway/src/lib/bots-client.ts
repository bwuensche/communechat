// HTTP client for calling Bots Service (F024a)
// Gateway uses this to proxy requests to the separate Bots Service

const BOTS_SERVICE_URL =
  process.env.BOTS_SERVICE_URL || "http://localhost:3004";

export type BotsServiceResult<T> =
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
): Promise<BotsServiceResult<T>> {
  console.error("Bots service error:", error);
  return {
    ok: false,
    error: {
      code: "SERVICE_UNAVAILABLE",
      message: "Bots service is temporarily unavailable",
    },
  };
}

export async function createBot(
  serverId: string,
  userId: string,
  data: {
    name: string;
    webhookUrl: string;
    description?: string;
    avatarUrl?: string;
    config?: unknown;
  },
): Promise<BotsServiceResult<unknown>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/servers/${serverId}/bots`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...data }),
      },
    );
    return (await response.json()) as BotsServiceResult<unknown>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function listBots(
  serverId: string,
  userId: string,
): Promise<BotsServiceResult<unknown[]>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/servers/${serverId}/bots?userId=${encodeURIComponent(userId)}`,
      { method: "GET" },
    );
    return (await response.json()) as BotsServiceResult<unknown[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getBot(
  botId: string,
): Promise<BotsServiceResult<unknown>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/bots/${botId}`,
      { method: "GET" },
    );
    return (await response.json()) as BotsServiceResult<unknown>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function updateBot(
  botId: string,
  userId: string,
  data: Record<string, unknown>,
): Promise<BotsServiceResult<unknown>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/bots/${botId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, ...data }),
      },
    );
    return (await response.json()) as BotsServiceResult<unknown>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function deleteBot(
  botId: string,
  userId: string,
): Promise<BotsServiceResult<void>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/bots/${botId}`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as BotsServiceResult<void>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function regenerateSecret(
  botId: string,
  userId: string,
): Promise<BotsServiceResult<{ webhookSecret: string }>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/bots/${botId}/regenerate-secret`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      },
    );
    return (await response.json()) as BotsServiceResult<{
      webhookSecret: string;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function botReply(
  botId: string,
  rawBody: string,
  signature: string,
): Promise<BotsServiceResult<unknown>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/bots/${botId}/reply`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Commune-Signature": signature,
        },
        body: rawBody,
      },
    );
    return (await response.json()) as BotsServiceResult<unknown>;
  } catch (error) {
    return handleFetchError(error);
  }
}

export async function getBotInvocations(
  botId: string,
): Promise<BotsServiceResult<unknown[]>> {
  try {
    const response = await fetchWithTimeout(
      `${BOTS_SERVICE_URL}/bots/${botId}/invocations`,
      { method: "GET" },
    );
    return (await response.json()) as BotsServiceResult<unknown[]>;
  } catch (error) {
    return handleFetchError(error);
  }
}
