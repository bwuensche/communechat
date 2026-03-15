// Ollama embedding client for vector search

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "nomic-embed-text";
const TIMEOUT_MS = 5000;
const MAX_RETRIES = 2;

interface OllamaEmbedResponse {
  embeddings: number[][];
}

/**
 * Generate embeddings for one or more texts via Ollama API.
 * Supports batching up to 10 texts per call.
 */
export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

      const response = await fetch(`${OLLAMA_URL}/api/embed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: EMBEDDING_MODEL,
          input: texts,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(
          `Ollama embed failed: ${response.status} ${response.statusText}`,
        );
      }

      const data = (await response.json()) as OllamaEmbedResponse;
      return data.embeddings;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
      }
    }
  }

  throw lastError ?? new Error("Embedding failed");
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
 * Check if Ollama is available and the model is loaded.
 */
export async function isOllamaAvailable(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2000);
    const response = await fetch(`${OLLAMA_URL}/api/tags`, {
      signal: controller.signal,
    });
    clearTimeout(timeout);
    return response.ok;
  } catch {
    return false;
  }
}
