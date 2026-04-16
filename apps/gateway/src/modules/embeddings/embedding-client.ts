// Embedding client — supports Ollama and Hugging Face TEI providers

export const EMBEDDING_PROVIDER = process.env.EMBEDDING_PROVIDER || "ollama"; // "ollama" | "tei"
const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const TEI_URL = process.env.TEI_URL || "http://localhost:8080";
export const EMBEDDING_MODEL =
  process.env.EMBEDDING_MODEL ||
  (EMBEDDING_PROVIDER === "tei" ? "tei-model" : "nomic-embed-text");
const TIMEOUT_MS = 5000;
const MAX_RETRIES = 2;

interface OllamaEmbedResponse {
  embeddings: number[][];
}

/**
 * Returns the task-specific prefix required by nomic-embed-text (Ollama).
 * TEI models handle instruction-following internally — no prefix needed.
 */
export function getEmbeddingPrefix(task: "query" | "document"): string {
  if (EMBEDDING_PROVIDER !== "ollama") return "";
  return task === "query" ? "search_query: " : "search_document: ";
}

async function fetchEmbed(
  url: string,
  body: unknown,
  parseResponse: (res: Response) => Promise<number[][]>,
  errorLabel: string,
): Promise<number[][]> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(
          `${errorLabel} failed: ${response.status} ${response.statusText}`,
        );
      }
      return await parseResponse(response);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => {
          setTimeout(r, 100 * (attempt + 1));
        });
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError ?? new Error(`${errorLabel} failed`);
}

async function embedViaOllama(texts: string[]): Promise<number[][]> {
  return fetchEmbed(
    `${OLLAMA_URL}/api/embed`,
    { model: EMBEDDING_MODEL, input: texts },
    async (res) => ((await res.json()) as OllamaEmbedResponse).embeddings,
    "Ollama embed",
  );
}

async function embedViaTEI(texts: string[]): Promise<number[][]> {
  return fetchEmbed(
    `${TEI_URL}/embed`,
    { inputs: texts },
    async (res) => (await res.json()) as number[][],
    "TEI embed",
  );
}

/**
 * Generate embeddings for one or more texts via the configured provider.
 * Supports batching up to 10 texts per call.
 */
export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  return EMBEDDING_PROVIDER === "tei"
    ? embedViaTEI(texts)
    : embedViaOllama(texts);
}

/**
 * Embed a single text (convenience wrapper).
 */
export async function embedOne(text: string): Promise<number[]> {
  const results = await embed([text]);
  if (!results[0]) throw new Error("No embedding returned");
  return results[0];
}

/**
 * Check if the configured embedding service is available.
 */
export async function isEmbeddingServiceAvailable(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const url =
      EMBEDDING_PROVIDER === "tei"
        ? `${TEI_URL}/health`
        : `${OLLAMA_URL}/api/tags`;
    const response = await fetch(url, { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
