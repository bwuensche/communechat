// `commune-cli file {upload,get,delete}` — manage channel attachments.
//
// Gateway routes (see apps/gateway/src/modules/files/routes.ts):
//   POST   /api/v1/channels/:channelId/files   (multipart, field "file")
//   GET    /api/v1/files/:fileId                (metadata)
//   GET    /api/v1/files/:fileId/content        (binary stream)
//   DELETE /api/v1/files/:fileId
//
// All four routes live in AppType, but uploads go through `rawResponse()`
// because `hc<AppType>()` cannot type multipart bodies correctly (see
// DESIGN.md §8). Downloads also go through `rawResponse()` so we can
// hand the binary body to the filesystem without re-encoding.
//
// CSRF note: state-changing calls on these routes only work when the
// caller presents a `cmc_*` API token (CSRF-exempt). JWT session tokens
// from `auth login` hit the CSRF middleware and are rejected — fixing
// that is Phase 3.1 (cookie jar). For now, use `dev bootstrap` or a
// persisted `cmc_*` token.

import { promises as fs } from "node:fs";
import path from "node:path";
import type { Command } from "commander";

import {
  emitSuccess,
  resolveChannelId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
} from "./_helpers";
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

interface FileUploadOptions {
  channelId?: string;
  path?: string;
  name?: string;
}

interface FileGetOptions {
  output?: string;
  metadataOnly?: boolean;
}

interface FileDeleteOptions {
  yes?: boolean;
}

// Minimal shape of the `{file: Attachment}` response body we care about.
// We intentionally do NOT import the full Attachment type from @commune/types
// — the CLI is a pure HTTP client and the envelope is pass-through.
interface AttachmentLike {
  id: string;
  filename: string;
  size: number;
  contentType: string;
  url: string;
}

type UploadResult = WithRequestId<{ file: AttachmentLike }>;
type MetadataResult = WithRequestId<{ file: AttachmentLike }>;
type DownloadResult = WithRequestId<{
  fileId: string;
  path: string;
  size: number;
  contentType: string;
}>;
type DeleteResult = WithRequestId<{ fileId: string; success: true }>;

// ---------------------------------------------------------------------------
// Pure helpers (unit-testable without a real CliClient)
// ---------------------------------------------------------------------------

export type GetMode =
  | { kind: "metadata" }
  | { kind: "download"; outputPath: string };

/**
 * Resolve the `file get` mode from flags. Exactly one of `--output` or
 * `--metadata-only` must be set; otherwise throw `E_USAGE` with a hint.
 */
export function resolveGetMode(opts: FileGetOptions): GetMode {
  const hasOutput = typeof opts.output === "string" && opts.output.length > 0;
  const metadataOnly = opts.metadataOnly === true;
  if (hasOutput && metadataOnly) {
    throw new CliError({
      code: "E_USAGE",
      message: "--output and --metadata-only are mutually exclusive",
      hint: "Pick one: `--output <path>` to save the bytes, or `--metadata-only` to fetch metadata.",
      nextActions: [
        { command: "commune-cli file get", args: { "metadata-only": true } },
        {
          command: "commune-cli file get",
          args: { output: "./download.bin" },
        },
      ],
    });
  }
  if (!hasOutput && !metadataOnly) {
    throw new CliError({
      code: "E_USAGE",
      message: "`file get` requires either --output <path> or --metadata-only",
      hint: "Binary content is never written to stdout — pass `--output <path>` or `--metadata-only`.",
      nextActions: [
        { command: "commune-cli file get", args: { "metadata-only": true } },
        {
          command: "commune-cli file get",
          args: { output: "./download.bin" },
        },
      ],
    });
  }
  if (metadataOnly) return { kind: "metadata" };
  return { kind: "download", outputPath: opts.output as string };
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests; register() wires them to commander)
// ---------------------------------------------------------------------------

export async function uploadFile(
  client: CliClient,
  opts: { channelId: string; path: string; name?: string },
): Promise<UploadResult> {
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

  const filename = opts.name ?? path.basename(opts.path);
  const form = new FormData();
  // Blob + filename is the only way to set a multipart filename in the
  // Web FormData API. The gateway reads `formData.get("file") instanceof File`.
  // The cast sidesteps TS's ArrayBufferLike/ArrayBuffer strict mismatch when
  // handing a Node Buffer to a Blob — the runtime accepts it unchanged.
  form.set("file", new Blob([bytes as unknown as BlobPart]), filename);

  // rawResponse lets fetch auto-set the multipart boundary. noTimeout
  // opts out of the 15s default so large uploads (up to the gateway's
  // 25 MB cap) don't trip a transport-level timeout on slow links.
  const response = await client.rawResponse(
    `/api/v1/channels/${encodeURIComponent(opts.channelId)}/files`,
    { method: "POST", body: form, headers: {}, noTimeout: true },
  );

  const requestId = requestIdFromResponse(response);
  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw cliErrorFromResponse(response.status, body, requestId);
  }

  const file = (body as { file?: AttachmentLike } | null)?.file;
  if (!file || typeof file.id !== "string") {
    throw new CliError({
      code: "E_SERVER",
      message: "Upload succeeded but response body had no `file` field",
      requestId,
    });
  }
  return { data: { file }, requestId };
}

export async function getFileMetadata(
  client: CliClient,
  fileId: string,
): Promise<MetadataResult> {
  const res = await client.raw<{ file: AttachmentLike }>(
    `/api/v1/files/${encodeURIComponent(fileId)}`,
  );
  return { data: { file: res.data.file }, requestId: res.requestId };
}

/**
 * Download the binary content for a file to `outputPath`. Returns a
 * metadata envelope describing the saved file — never writes bytes to
 * stdout (invariant I11).
 */
export async function downloadFile(
  client: CliClient,
  fileId: string,
  outputPath: string,
): Promise<DownloadResult> {
  // noTimeout: 25 MB downloads on slow links can exceed the 15s default.
  const response = await client.rawResponse(
    `/api/v1/files/${encodeURIComponent(fileId)}/content`,
    { noTimeout: true },
  );
  const requestId = requestIdFromResponse(response);

  if (!response.ok) {
    const body = await parseResponseBody(response);
    throw cliErrorFromResponse(response.status, body, requestId);
  }

  const contentType =
    response.headers.get("content-type") ?? "application/octet-stream";
  const buf = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(outputPath, buf);
  return {
    data: {
      fileId,
      path: path.resolve(outputPath),
      size: buf.byteLength,
      contentType,
    },
    requestId,
  };
}

export async function deleteFile(
  client: CliClient,
  fileId: string,
): Promise<DeleteResult> {
  const res = await client.raw<{ success: boolean }>(
    `/api/v1/files/${encodeURIComponent(fileId)}`,
    { method: "DELETE" },
  );
  return {
    data: { fileId, success: true },
    requestId: res.requestId,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const file = program
    .command("file")
    .description("Upload, download, and delete channel attachments");

  // -- upload -------------------------------------------------------------
  const uploadCmd = file
    .command("upload")
    .description("Upload a local file to a channel")
    .option(
      "--channel-id <id>",
      "Target channel (default: profile `defaults.channelId` or $COMMUNE_CHANNEL_ID)",
    )
    .requiredOption("--path <path>", "Local path to the file to upload")
    .option(
      "--name <filename>",
      "Override the filename sent to the server (defaults to the basename of --path)",
    )
    .action(
      runHandler<FileUploadOptions>(async (opts, ctx) => {
        if (!opts.path) {
          throw new CliError({
            code: "E_USAGE",
            message: "--path is required",
          });
        }
        const channelId = resolveChannelId(opts.channelId, ctx);
        const result = await uploadFile(ctx.client, {
          channelId,
          path: opts.path,
          ...(opts.name ? { name: opts.name } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(uploadCmd, {
    summary: "Upload a local file to a channel",
    examples: [
      "commune-cli file upload --channel-id ch_abc --path ./artifact.png",
      "commune-cli file upload --channel-id ch_abc --path ./report.pdf --name release-notes.pdf",
    ],
    exitCodes: [0, 2, 3, 4, 5, 7, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--channel-id"]),
  });

  // -- get ----------------------------------------------------------------
  const getCmd = file
    .command("get")
    .description("Download a file to disk, or fetch metadata only")
    .argument("<fileId>", "File ID (UUID)")
    .option("--output <path>", "Save the binary content to this path")
    .option(
      "--metadata-only",
      "Fetch metadata only; do not download binary content",
    )
    .action(
      runHandler<FileGetOptions>(async (opts, ctx, cmd) => {
        const fileId = cmd.args[0];
        if (!fileId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<fileId> is required",
          });
        }
        const mode = resolveGetMode(opts);
        const result =
          mode.kind === "metadata"
            ? await getFileMetadata(ctx.client, fileId)
            : await downloadFile(ctx.client, fileId, mode.outputPath);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(getCmd, {
    summary: "Download a file or fetch metadata",
    examples: [
      "commune-cli file get f_abc --metadata-only",
      "commune-cli file get f_abc --output ./download.bin",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  // -- delete -------------------------------------------------------------
  const deleteCmd = file
    .command("delete")
    .description("Delete a file by ID")
    .argument("<fileId>", "File ID (UUID)")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<FileDeleteOptions>(async (opts, ctx, cmd) => {
        const fileId = cmd.args[0];
        if (!fileId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<fileId> is required",
          });
        }
        if (!opts.yes) {
          throw new CliError({
            code: "E_USAGE",
            message: "refusing to delete without --yes",
            hint: "`file delete` is destructive — re-run with --yes to confirm.",
            nextActions: [
              { command: "commune-cli file delete", args: { yes: true } },
            ],
          });
        }
        const result = await deleteFile(ctx.client, fileId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(deleteCmd, {
    summary: "Delete a file by ID",
    examples: ["commune-cli file delete f_abc --yes"],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
  });

  withMeta(file, {
    summary: "Upload, download, and delete channel attachments",
    examples: [
      "commune-cli file upload --channel-id ch_abc --path ./image.png",
      "commune-cli file get f_abc --metadata-only",
      "commune-cli file delete f_abc --yes",
    ],
    exitCodes: [0, 1],
  });
}
