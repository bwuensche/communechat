/**
 * Artifacts — create, read, update, and delete rich content artifacts.
 */
import type { CommuneRuntime } from "./runtime.js";
import { httpError } from "./runtime.js";
import type {
  CreateArtifactOptions,
  Artifact,
  ListArtifactsOptions,
  ArtifactSummary,
} from "./types/plugin-sdk.js";
import { getDefaultAccountId } from "./threading.js";

const MAX_CONTENT_SIZE = 5 * 1024 * 1024; // 5 MB
const MAX_TITLE_LENGTH = 255;

function validateArtifactOptions(options: CreateArtifactOptions): void {
  if (!options.title || options.title.length > MAX_TITLE_LENGTH) {
    throw new Error(`Artifact title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  if (!options.content) {
    throw new Error("Artifact content is required");
  }
  if (new TextEncoder().encode(options.content).byteLength > MAX_CONTENT_SIZE) {
    throw new Error(
      `Artifact content exceeds maximum size of ${MAX_CONTENT_SIZE} bytes`,
    );
  }
}

/**
 * Create a new artifact.
 * POST artifacts
 */
export async function createArtifact(
  runtime: CommuneRuntime,
  options: CreateArtifactOptions,
): Promise<Artifact> {
  validateArtifactOptions(options);
  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(accountId, "artifacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      serverId: options.serverId,
      channelId: options.channelId,
      type: options.type,
      title: options.title,
      content: options.content,
      summary: options.summary,
      metadata: options.metadata,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to create artifact", res.status, err);
  }

  return (await res.json()) as Artifact;
}

/**
 * Get an artifact by ID.
 * GET artifacts/{id}
 */
export async function getArtifact(
  runtime: CommuneRuntime,
  id: string,
): Promise<Artifact> {
  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(
    accountId,
    `artifacts/${encodeURIComponent(id)}`,
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to get artifact", res.status, err);
  }

  return (await res.json()) as Artifact;
}

/**
 * Update an existing artifact.
 * PUT artifacts/{id}
 */
export async function updateArtifact(
  runtime: CommuneRuntime,
  id: string,
  updates: Partial<Pick<Artifact, "title" | "content" | "summary">>,
): Promise<Artifact> {
  if (
    updates.title !== undefined &&
    (updates.title.length === 0 || updates.title.length > MAX_TITLE_LENGTH)
  ) {
    throw new Error(`Artifact title must be 1-${MAX_TITLE_LENGTH} characters`);
  }
  if (
    updates.content !== undefined &&
    new TextEncoder().encode(updates.content).byteLength > MAX_CONTENT_SIZE
  ) {
    throw new Error(
      `Artifact content exceeds maximum size of ${MAX_CONTENT_SIZE} bytes`,
    );
  }

  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(
    accountId,
    `artifacts/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to update artifact", res.status, err);
  }

  return (await res.json()) as Artifact;
}

/**
 * List artifacts with optional filters and search.
 * GET artifacts?serverId=...&channelId=...&search=...&type=...&limit=...
 */
export async function listArtifacts(
  runtime: CommuneRuntime,
  options: ListArtifactsOptions,
): Promise<{ artifacts: ArtifactSummary[]; hasMore: boolean }> {
  const accountId = getDefaultAccountId(runtime);

  const params = new URLSearchParams({ serverId: options.serverId });
  if (options.channelId) params.set("channelId", options.channelId);
  if (options.search) params.set("search", options.search);
  if (options.type) params.set("type", options.type);
  if (options.limit) params.set("limit", String(options.limit));

  const res = await runtime.http.fetch(
    accountId,
    `artifacts?${params.toString()}`,
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to list artifacts", res.status, err);
  }

  const data = (await res.json()) as {
    ok: boolean;
    value: { artifacts: ArtifactSummary[]; hasMore: boolean };
  };
  return data.value;
}

/**
 * Delete an artifact.
 * DELETE artifacts/{id}
 */
export async function deleteArtifact(
  runtime: CommuneRuntime,
  id: string,
): Promise<void> {
  const accountId = getDefaultAccountId(runtime);

  const res = await runtime.http.fetch(
    accountId,
    `artifacts/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );

  if (!res.ok) {
    const err = await res.text();
    throw httpError("Failed to delete artifact", res.status, err);
  }
}
