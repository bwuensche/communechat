// `commune-cli artifact {create,upload,list,get,save,versions,version-get,restore,lock,unlock,delete,render}`
//
// Gateway routes (see apps/gateway/src/modules/agents/artifact-routes.ts):
//   POST   /api/v1/artifacts                                 create
//   POST   /api/v1/artifacts/upload                          create via file upload (F064, multipart)
//   GET    /api/v1/artifacts?serverId=…                      list
//   GET    /api/v1/artifacts/:id                             get (metadata + content)
//   PUT    /api/v1/artifacts/:id                             save (optimistic concurrency)
//   GET    /api/v1/artifacts/:id/versions                    list versions (metadata only)
//   GET    /api/v1/artifacts/:id/versions/:versionId         get version content
//   POST   /api/v1/artifacts/:id/versions/:versionId/restore restore a version
//   POST   /api/v1/artifacts/:id/lock                        acquire edit lock
//   DELETE /api/v1/artifacts/:id/lock                        release edit lock
//   DELETE /api/v1/artifacts/:id                             delete
//   GET    /api/v1/artifacts/:id/render                      render (HTML served as text/html)
//
// Auth: JWT with the appropriate permission (VIEW_ARTIFACTS /
// EDIT_ARTIFACTS / UPLOAD_ARTIFACTS / MANAGE_ARTIFACTS) on the artifact's
// server or channel. Artifact content up to 5 MB on create/save. The JSON
// create route uses a string `content`; `upload` uses multipart (field
// "file"). Response envelope is `{ok: true, value: T}`.

import { promises as fs } from "node:fs";
import path from "node:path";
import { Option, type Command } from "commander";

import type { ArtifactType } from "@commune/types";

import {
  assertYesOrThrow,
  emitSuccess,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  unwrapResult,
  withMeta,
  type ResultEnvelope,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";
import {
  cliErrorFromResponse,
  parseResponseBody,
  requestIdFromResponse,
} from "../lib/client";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Mirror of `ArtifactType` from `@commune/types` — kept as a runtime tuple
// so commander's `.choices(...)` on `--type` sees the values. The `type`
// itself is imported from the shared package to stay in sync.
const ARTIFACT_TYPES: readonly ArtifactType[] = [
  "html",
  "markdown",
  "json",
  "image",
  "text",
];

interface ArtifactCreateOptions {
  serverId?: string;
  channelId?: string;
  categoryId?: string;
  type?: string;
  title?: string;
  summary?: string;
  content?: string;
  contentFile?: string;
  metadata?: string;
}

interface ArtifactUploadOptions {
  serverId?: string;
  channelId?: string;
  categoryId?: string;
  title?: string;
  summary?: string;
}

interface ArtifactListOptions {
  serverId?: string;
  authorId?: string;
  channelId?: string;
  categoryId?: string;
  type?: string;
  search?: string;
  limit?: string;
  before?: string;
}

interface ArtifactSaveOptions {
  title?: string;
  summary?: string;
  content?: string;
  contentFile?: string;
  metadata?: string;
  pinned?: boolean;
  saveNonce?: string;
  baseVersion?: string;
}

interface ArtifactRenderOptions {
  output?: string;
  metadataOnly?: boolean;
}

interface ArtifactDeleteOptions {
  yes?: boolean;
}

interface ArtifactUnlockOptions {
  yes?: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Resolve artifact content from --content or --content-file, where exactly
 * one is required for create, and at most one is required for save (save
 * permits content to be omitted entirely if only metadata changes).
 */
async function resolveContent(
  opts: { content?: string; contentFile?: string },
  requireContent: boolean,
  readFileFn: (p: string) => Promise<string> = (p) =>
    fs.readFile(p, { encoding: "utf-8" }),
): Promise<string | undefined> {
  const hasInline = typeof opts.content === "string";
  const hasFile =
    typeof opts.contentFile === "string" && opts.contentFile.length > 0;
  if (hasInline && hasFile) {
    throw new CliError({
      code: "E_USAGE",
      message: "--content and --content-file are mutually exclusive",
      hint: "Pick exactly one of --content <str> or --content-file <path>.",
    });
  }
  if (!hasInline && !hasFile) {
    if (requireContent) {
      throw new CliError({
        code: "E_USAGE",
        message: "--content or --content-file is required",
      });
    }
    return undefined;
  }
  return hasInline ? opts.content! : await readFileFn(opts.contentFile!);
}

/**
 * F065: CLI-layer mutual-exclusion guard for artifact scope. The gateway
 * enforces the same rule (Zod refine + DB CHECK), but failing fast at the
 * CLI avoids a round-trip and keeps error messages local to the flags.
 * Mirrors the `server create --icon` precommit-validation idiom.
 */
export function assertScopeExclusive(opts: {
  channelId?: string;
  categoryId?: string;
}): void {
  if (opts.channelId && opts.categoryId) {
    throw new CliError({
      code: "E_USAGE",
      message: "--channel-id and --category-id are mutually exclusive",
      hint: "An artifact is scoped to at most one of channel or category. Pick one.",
    });
  }
}

function parseJsonOrThrow<T>(
  raw: string | undefined,
  flag: string,
): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new CliError({
      code: "E_VALIDATION",
      message: `${flag} is not valid JSON`,
      cause: err,
    });
  }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function createArtifact(
  client: CliClient,
  opts: {
    serverId: string;
    channelId?: string;
    categoryId?: string;
    type: ArtifactType;
    title: string;
    summary?: string;
    content: string;
    metadata?: Record<string, unknown>;
  },
): Promise<WithRequestId<{ artifact: unknown }>> {
  assertScopeExclusive(opts);
  const body: Record<string, unknown> = {
    serverId: opts.serverId,
    type: opts.type,
    title: opts.title,
    content: opts.content,
  };
  if (opts.channelId) body.channelId = opts.channelId;
  if (opts.categoryId) body.categoryId = opts.categoryId;
  if (opts.summary) body.summary = opts.summary;
  if (opts.metadata) body.metadata = opts.metadata;
  const res = await client.raw<ResultEnvelope<unknown>>("/api/v1/artifacts", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
  return {
    data: { artifact: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

/**
 * F064: Upload a local file as a new artifact via multipart POST. The
 * gateway infers the artifact type from the file's MIME / extension and
 * defaults the title to the filename (minus extension) when not provided.
 */
export async function uploadArtifactFile(
  client: CliClient,
  opts: {
    serverId: string;
    channelId?: string;
    categoryId?: string;
    path: string;
    title?: string;
    summary?: string;
  },
): Promise<WithRequestId<{ artifact: unknown }>> {
  assertScopeExclusive(opts);
  let bytes: Buffer;
  try {
    bytes = await fs.readFile(opts.path);
  } catch (err) {
    throw new CliError({
      code: "E_USAGE",
      message: `Could not read file: ${opts.path}`,
      hint: "Check the path exists and is readable.",
      cause: err,
    });
  }

  const filename = path.basename(opts.path);
  const form = new FormData();
  form.set("file", new Blob([bytes as unknown as BlobPart]), filename);
  form.set("serverId", opts.serverId);
  if (opts.channelId) form.set("channelId", opts.channelId);
  if (opts.categoryId) form.set("categoryId", opts.categoryId);
  if (opts.title) form.set("title", opts.title);
  if (opts.summary) form.set("summary", opts.summary);

  // rawResponse + noTimeout mirrors the `file.ts` upload path — large
  // files on slow links shouldn't hit the 15 s default transport timeout.
  const response = await client.rawResponse("/api/v1/artifacts/upload", {
    method: "POST",
    body: form,
    headers: {},
    noTimeout: true,
  });

  const requestId = requestIdFromResponse(response);
  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw cliErrorFromResponse(response.status, body, requestId);
  }

  const envelope = body as { ok?: boolean; value?: unknown } | null;
  const artifact = envelope?.value;
  if (!artifact) {
    throw new CliError({
      code: "E_SERVER",
      message: "Upload succeeded but response body had no `value` field",
      requestId,
    });
  }
  return { data: { artifact }, requestId };
}

export async function listArtifacts(
  client: CliClient,
  opts: {
    serverId: string;
    authorId?: string;
    channelId?: string;
    categoryId?: string;
    type?: ArtifactType;
    search?: string;
    limit: number;
    before?: string;
  },
): Promise<WithRequestId<{ items: unknown[]; hasMore: boolean }>> {
  assertScopeExclusive(opts);
  const params = new URLSearchParams({
    serverId: opts.serverId,
    limit: String(opts.limit),
  });
  if (opts.authorId) params.set("authorId", opts.authorId);
  if (opts.channelId) params.set("channelId", opts.channelId);
  if (opts.categoryId) params.set("categoryId", opts.categoryId);
  if (opts.type) params.set("type", opts.type);
  if (opts.search) params.set("search", opts.search);
  if (opts.before) params.set("before", opts.before);
  const res = await client.raw<
    ResultEnvelope<{ artifacts?: unknown[]; hasMore?: boolean } | unknown[]>
  >(`/api/v1/artifacts?${params.toString()}`);
  const unwrapped = unwrapResult<
    { artifacts?: unknown[]; hasMore?: boolean } | unknown[]
  >(res.data);
  const items = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(unwrapped?.artifacts)
      ? unwrapped.artifacts
      : [];
  const hasMore = !Array.isArray(unwrapped) && unwrapped?.hasMore === true;
  return { data: { items, hasMore }, requestId: res.requestId };
}

export async function getArtifact(
  client: CliClient,
  id: string,
): Promise<WithRequestId<{ artifact: unknown }>> {
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/artifacts/${encodeURIComponent(id)}`,
  );
  return {
    data: { artifact: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

export async function saveArtifact(
  client: CliClient,
  id: string,
  opts: {
    title?: string;
    summary?: string;
    content?: string;
    metadata?: Record<string, unknown>;
    pinned?: boolean;
    saveNonce?: string;
    baseVersion?: string;
  },
): Promise<WithRequestId<{ artifact: unknown }>> {
  const body: Record<string, unknown> = {};
  if (opts.title !== undefined) body.title = opts.title;
  if (opts.summary !== undefined) body.summary = opts.summary;
  if (opts.content !== undefined) body.content = opts.content;
  if (opts.metadata !== undefined) body.metadata = opts.metadata;
  if (opts.pinned !== undefined) body.pinned = opts.pinned;
  if (opts.saveNonce) body.saveNonce = opts.saveNonce;
  if (opts.baseVersion) body.baseVersion = opts.baseVersion;
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/artifacts/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  return {
    data: { artifact: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

export async function listArtifactVersions(
  client: CliClient,
  id: string,
): Promise<WithRequestId<{ items: unknown[] }>> {
  const res = await client.raw<
    ResultEnvelope<{ versions?: unknown[] } | unknown[]>
  >(`/api/v1/artifacts/${encodeURIComponent(id)}/versions`);
  const unwrapped = unwrapResult<{ versions?: unknown[] } | unknown[]>(
    res.data,
  );
  const items = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(unwrapped?.versions)
      ? unwrapped.versions
      : [];
  return { data: { items }, requestId: res.requestId };
}

export async function getArtifactVersion(
  client: CliClient,
  id: string,
  versionId: string,
): Promise<WithRequestId<{ version: unknown }>> {
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/artifacts/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
  );
  return {
    data: { version: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

export async function restoreArtifactVersion(
  client: CliClient,
  id: string,
  versionId: string,
): Promise<WithRequestId<{ artifact: unknown }>> {
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/artifacts/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore`,
    { method: "POST" },
  );
  return {
    data: { artifact: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

export async function lockArtifact(
  client: CliClient,
  id: string,
): Promise<WithRequestId<{ lock: unknown }>> {
  const res = await client.raw<ResultEnvelope<unknown>>(
    `/api/v1/artifacts/${encodeURIComponent(id)}/lock`,
    { method: "POST" },
  );
  return {
    data: { lock: unwrapResult<unknown>(res.data) },
    requestId: res.requestId,
  };
}

export async function unlockArtifact(
  client: CliClient,
  id: string,
): Promise<WithRequestId<{ id: string; released: true }>> {
  const res = await client.raw<unknown>(
    `/api/v1/artifacts/${encodeURIComponent(id)}/lock`,
    { method: "DELETE" },
  );
  return {
    data: { id, released: true },
    requestId: res.requestId,
  };
}

export async function deleteArtifact(
  client: CliClient,
  id: string,
): Promise<WithRequestId<{ id: string; deleted: true }>> {
  const res = await client.raw<unknown>(
    `/api/v1/artifacts/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return {
    data: { id, deleted: true },
    requestId: res.requestId,
  };
}

export type RenderMode =
  | { kind: "metadata" }
  | { kind: "download"; outputPath: string };

export function resolveRenderMode(opts: ArtifactRenderOptions): RenderMode {
  const hasOutput = typeof opts.output === "string" && opts.output.length > 0;
  const metadataOnly = opts.metadataOnly === true;
  if (hasOutput && metadataOnly) {
    throw new CliError({
      code: "E_USAGE",
      message: "--output and --metadata-only are mutually exclusive",
      hint: "Pick one: --output <path> to save the rendered content, or --metadata-only to fetch metadata.",
    });
  }
  if (!hasOutput && !metadataOnly) {
    throw new CliError({
      code: "E_USAGE",
      message:
        "`artifact render` requires either --output <path> or --metadata-only",
      hint: "Rendered content is never written to stdout — pass --output <path> or --metadata-only.",
      nextActions: [
        {
          command: "commune-cli artifact render",
          args: { "metadata-only": true },
        },
        {
          command: "commune-cli artifact render",
          args: { output: "./artifact.html" },
        },
      ],
    });
  }
  if (metadataOnly) return { kind: "metadata" };
  return { kind: "download", outputPath: opts.output as string };
}

export async function renderArtifact(
  client: CliClient,
  id: string,
  mode: RenderMode,
): Promise<
  WithRequestId<
    | { id: string; metadataOnly: true; contentType: string }
    | {
        id: string;
        path: string;
        size: number;
        contentType: string;
      }
  >
> {
  const response = await client.rawResponse(
    `/api/v1/artifacts/${encodeURIComponent(id)}/render`,
    { noTimeout: true },
  );
  const requestId = requestIdFromResponse(response);

  if (!response.ok) {
    const body = await parseResponseBody(response);
    throw cliErrorFromResponse(response.status, body, requestId);
  }

  const contentType =
    response.headers.get("content-type") ?? "application/octet-stream";

  if (mode.kind === "metadata") {
    // Release the connection without decoding the body (potentially 5 MB).
    await response.body?.cancel();
    return {
      data: { id, metadataOnly: true, contentType },
      requestId,
    };
  }

  // Non-HTML types come back as `{ok: true, value: {content, type}}` — we
  // extract `.value.content` so the on-disk artifact is the raw payload,
  // not the JSON envelope. HTML types arrive as text/html already.
  let body: Buffer;
  if (contentType.includes("application/json")) {
    const parsed = (await response.json()) as {
      ok?: boolean;
      value?: { content?: string; type?: string };
    };
    const content = parsed?.value?.content;
    if (typeof content !== "string") {
      throw new CliError({
        code: "E_SERVER",
        message:
          "Gateway render response was JSON but missing `value.content` — refusing to write the envelope to disk.",
        requestId,
      });
    }
    body = Buffer.from(content, "utf-8");
  } else {
    body = Buffer.from(await response.arrayBuffer());
  }

  await fs.writeFile(mode.outputPath, body);
  return {
    data: {
      id,
      path: path.resolve(mode.outputPath),
      size: body.byteLength,
      contentType,
    },
    requestId,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const artifact = program
    .command("artifact")
    .description(
      "Create, read, update, version, lock, render, and delete artifacts",
    );

  // -- create -------------------------------------------------------------
  const createCmd = artifact
    .command("create")
    .description("Create a new artifact")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option("--channel-id <id>", "Optional channel scope for the artifact")
    .option(
      "--category-id <id>",
      "Optional category scope for the artifact (F065; mutually exclusive with --channel-id)",
    )
    .addOption(
      new Option(
        "--type <type>",
        `Artifact type: ${ARTIFACT_TYPES.join(" | ")}`,
      )
        .choices([...ARTIFACT_TYPES])
        .makeOptionMandatory(true),
    )
    .requiredOption("--title <title>", "Title (1-255 chars)")
    .option("--summary <text>", "Summary (max 500 chars)")
    .option("--content <text>", "Inline artifact content (max 5 MB)")
    .option(
      "--content-file <path>",
      "Read content from file (preferred for large payloads)",
    )
    .option("--metadata <json>", "JSON-encoded metadata object (max 10 KB)")
    .action(
      runHandler<ArtifactCreateOptions>(async (opts, ctx) => {
        if (!opts.type || !opts.title) {
          throw new CliError({
            code: "E_USAGE",
            message: "--type and --title are required",
          });
        }
        assertScopeExclusive(opts);
        const serverId = resolveServerId(opts.serverId, ctx);
        const type = opts.type as ArtifactType;
        const content = await resolveContent(opts, true);
        const metadata = parseJsonOrThrow<Record<string, unknown>>(
          opts.metadata,
          "--metadata",
        );
        const result = await createArtifact(ctx.client, {
          serverId,
          ...(opts.channelId ? { channelId: opts.channelId } : {}),
          ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
          type,
          title: opts.title,
          ...(opts.summary ? { summary: opts.summary } : {}),
          content: content as string,
          ...(metadata ? { metadata } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createCmd, {
    summary: "Create a new artifact",
    examples: [
      "commune-cli artifact create --type html --title 'demo' --content-file ./index.html",
      "commune-cli artifact create --type markdown --title notes --content '# hello'",
      "commune-cli artifact create --type markdown --title Playbook --category-id cat_abc --content '# Plays'",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- upload (F064) ------------------------------------------------------
  const uploadCmd = artifact
    .command("upload")
    .description(
      "Create an artifact by uploading a local file (multipart). Server infers type from MIME/extension.",
    )
    .argument("<path>", "Local path to the file to upload")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option("--channel-id <id>", "Optional channel scope for the artifact")
    .option(
      "--category-id <id>",
      "Optional category scope for the artifact (F065; mutually exclusive with --channel-id)",
    )
    .option(
      "--title <title>",
      "Title (1-255 chars). Defaults to the filename without extension.",
    )
    .option("--summary <text>", "Summary (max 500 chars)")
    .action(
      runHandler<ArtifactUploadOptions>(async (opts, ctx, cmd) => {
        const filePath = cmd.args[0];
        if (!filePath) {
          throw new CliError({
            code: "E_USAGE",
            message: "<path> is required",
          });
        }
        assertScopeExclusive(opts);
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await uploadArtifactFile(ctx.client, {
          serverId,
          ...(opts.channelId ? { channelId: opts.channelId } : {}),
          ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
          path: filePath,
          ...(opts.title ? { title: opts.title } : {}),
          ...(opts.summary ? { summary: opts.summary } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(uploadCmd, {
    summary: "Upload a local file as a new artifact",
    examples: [
      "commune-cli artifact upload ./notes.md",
      "commune-cli artifact upload ./diagram.png --title 'System Diagram'",
      "commune-cli artifact upload ./playbook.md --category-id cat_abc",
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- list ---------------------------------------------------------------
  const listCmd = artifact
    .command("list")
    .description("List artifacts on a server (NDJSON stream)")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .option("--author-id <id>", "Filter by author user ID")
    .option("--channel-id <id>", "Filter by channel")
    .option(
      "--category-id <id>",
      "Filter by category (F065; mutually exclusive with --channel-id)",
    )
    .addOption(
      new Option(
        "--type <type>",
        `Filter by type: ${ARTIFACT_TYPES.join(" | ")}`,
      ).choices([...ARTIFACT_TYPES]),
    )
    .option("--search <q>", "Search term (max 200 chars)")
    .option("--limit <n>", "Max artifacts (default: 20, max 100)", "20")
    .option("--before <cursor>", "Cursor: return artifacts older than this")
    .action(
      runHandler<ArtifactListOptions>(async (opts, ctx) => {
        assertScopeExclusive(opts);
        const serverId = resolveServerId(opts.serverId, ctx);
        const limit = Number.parseInt(opts.limit ?? "20", 10);
        if (!Number.isFinite(limit) || limit <= 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--limit must be a positive integer",
          });
        }
        const type = opts.type as ArtifactType | undefined;
        const result = await listArtifacts(ctx.client, {
          serverId,
          ...(opts.authorId ? { authorId: opts.authorId } : {}),
          ...(opts.channelId ? { channelId: opts.channelId } : {}),
          ...(opts.categoryId ? { categoryId: opts.categoryId } : {}),
          ...(type ? { type } : {}),
          ...(opts.search ? { search: opts.search } : {}),
          limit,
          ...(opts.before ? { before: opts.before } : {}),
        });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(listCmd, {
    summary: "List artifacts on a server",
    examples: [
      "commune-cli artifact list",
      "commune-cli artifact list --type html --limit 10",
      "commune-cli artifact list --category-id cat_abc",
    ],
    exitCodes: [0, 2, 3, 4, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  // -- get ----------------------------------------------------------------
  const getCmd = artifact
    .command("get")
    .description("Fetch an artifact (metadata + content)")
    .argument("<id>", "Artifact ID")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        const result = await getArtifact(ctx.client, id);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(getCmd, {
    summary: "Fetch an artifact",
    examples: ["commune-cli artifact get art_abc"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  // -- save ---------------------------------------------------------------
  const saveCmd = artifact
    .command("save")
    .description(
      "Update an artifact (optimistic concurrency via --base-version; rate-limited)",
    )
    .argument("<id>", "Artifact ID")
    .option("--title <title>", "New title")
    .option("--summary <text>", "New summary")
    .option("--content <text>", "New content (inline)")
    .option("--content-file <path>", "New content from file")
    .option("--metadata <json>", "New metadata (JSON-encoded)")
    .option("--pinned", "Pin the artifact")
    .option("--no-pinned", "Unpin the artifact")
    .option("--save-nonce <uuid>", "Client nonce for retry idempotency")
    .option(
      "--base-version <iso>",
      "Expected current updatedAt (ISO) — mismatch → 409 VERSION_CONFLICT",
    )
    .action(
      runHandler<ArtifactSaveOptions>(async (opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        const content = await resolveContent(opts, false);
        const metadata = parseJsonOrThrow<Record<string, unknown>>(
          opts.metadata,
          "--metadata",
        );
        const result = await saveArtifact(ctx.client, id, {
          ...(opts.title !== undefined ? { title: opts.title } : {}),
          ...(opts.summary !== undefined ? { summary: opts.summary } : {}),
          ...(content !== undefined ? { content } : {}),
          ...(metadata !== undefined ? { metadata } : {}),
          ...(opts.pinned !== undefined ? { pinned: opts.pinned } : {}),
          ...(opts.saveNonce ? { saveNonce: opts.saveNonce } : {}),
          ...(opts.baseVersion ? { baseVersion: opts.baseVersion } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(saveCmd, {
    summary: "Update an artifact (optimistic concurrency)",
    examples: [
      "commune-cli artifact save art_abc --title 'new title'",
      "commune-cli artifact save art_abc --content-file ./updated.html --base-version 2026-04-17T10:00:00Z",
    ],
    exitCodes: [0, 2, 3, 4, 5, 6, 7, 8, 9],
  });

  // -- versions -----------------------------------------------------------
  const versionsCmd = artifact
    .command("versions")
    .description("List artifact versions (metadata only; NDJSON stream)")
    .argument("<id>", "Artifact ID")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        const result = await listArtifactVersions(ctx.client, id);
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(versionsCmd, {
    summary: "List artifact versions",
    examples: ["commune-cli artifact versions art_abc"],
    exitCodes: [0, 2, 4, 5, 7, 8, 9],
    streaming: true,
  });

  // -- version-get --------------------------------------------------------
  const versionGetCmd = artifact
    .command("version-get")
    .description("Fetch a single artifact version (including content)")
    .argument("<id>", "Artifact ID")
    .argument("<versionId>", "Version ID")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const id = cmd.args[0];
        const versionId = cmd.args[1];
        if (!id || !versionId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> and <versionId> are required",
          });
        }
        const result = await getArtifactVersion(ctx.client, id, versionId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(versionGetCmd, {
    summary: "Fetch a single artifact version",
    examples: ["commune-cli artifact version-get art_abc v_xyz"],
    exitCodes: [0, 2, 4, 5, 7, 8, 9],
  });

  // -- restore ------------------------------------------------------------
  const restoreCmd = artifact
    .command("restore")
    .description("Restore an artifact to a previous version")
    .argument("<id>", "Artifact ID")
    .argument("<versionId>", "Version ID to restore")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const id = cmd.args[0];
        const versionId = cmd.args[1];
        if (!id || !versionId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> and <versionId> are required",
          });
        }
        const result = await restoreArtifactVersion(ctx.client, id, versionId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(restoreCmd, {
    summary: "Restore an artifact to a previous version",
    examples: ["commune-cli artifact restore art_abc v_xyz"],
    exitCodes: [0, 2, 3, 4, 5, 6, 7, 8, 9],
  });

  // -- lock ---------------------------------------------------------------
  const lockCmd = artifact
    .command("lock")
    .description("Acquire a soft edit lock on an artifact")
    .argument("<id>", "Artifact ID")
    .action(
      runHandler(async (_opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        const result = await lockArtifact(ctx.client, id);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(lockCmd, {
    summary: "Acquire a soft edit lock on an artifact",
    examples: ["commune-cli artifact lock art_abc"],
    exitCodes: [0, 2, 4, 5, 6, 7, 8, 9],
  });

  // -- unlock -------------------------------------------------------------
  const unlockCmd = artifact
    .command("unlock")
    .description("Release the edit lock (caller must be the lock holder)")
    .argument("<id>", "Artifact ID")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<ArtifactUnlockOptions>(async (opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to release the lock without --yes",
          hint: "Other editors may start writing immediately — re-run with --yes to confirm.",
          commandName: "commune-cli artifact unlock",
        });
        const result = await unlockArtifact(ctx.client, id);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(unlockCmd, {
    summary: "Release the edit lock on an artifact",
    examples: ["commune-cli artifact unlock art_abc --yes"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  // -- delete -------------------------------------------------------------
  const deleteCmd = artifact
    .command("delete")
    .description("Delete an artifact (MANAGE_ARTIFACTS or author)")
    .argument("<id>", "Artifact ID")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<ArtifactDeleteOptions>(async (opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to delete without --yes",
          hint: "`artifact delete` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli artifact delete",
        });
        const result = await deleteArtifact(ctx.client, id);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(deleteCmd, {
    summary: "Delete an artifact",
    examples: ["commune-cli artifact delete art_abc --yes"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  // -- render -------------------------------------------------------------
  const renderCmd = artifact
    .command("render")
    .description(
      "Render an artifact to disk (HTML → text/html body; others → content string). Never writes bytes to stdout (I11).",
    )
    .argument("<id>", "Artifact ID")
    .option("--output <path>", "Save the rendered content to this path")
    .option(
      "--metadata-only",
      "Fetch the render metadata only; do not save content",
    )
    .action(
      runHandler<ArtifactRenderOptions>(async (opts, ctx, cmd) => {
        const id = cmd.args[0];
        if (!id) {
          throw new CliError({
            code: "E_USAGE",
            message: "<id> is required",
          });
        }
        const mode = resolveRenderMode(opts);
        const result = await renderArtifact(ctx.client, id, mode);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(renderCmd, {
    summary: "Render an artifact to disk",
    examples: [
      "commune-cli artifact render art_abc --output ./artifact.html",
      "commune-cli artifact render art_abc --metadata-only",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  withMeta(artifact, {
    summary:
      "Create, read, update, version, lock, render, and delete artifacts",
    examples: [
      "commune-cli artifact create --type html --title 'demo' --content '<h1>hi</h1>'",
      "commune-cli artifact list",
      "commune-cli artifact get art_abc",
    ],
    exitCodes: [0, 1],
  });
}
