// `commune-cli server {create,list,get}` — create and inspect servers.
//
// The gateway's create-server endpoint takes multipart/form-data so it can
// accept an icon upload in the same call. `--icon <path>` reads the file,
// pre-validates MIME + size (matching the gateway's 8 MB / PNG·JPG·GIF
// limits in apps/gateway/src/platform/s3.ts) and appends it to the form.

import { promises as fs } from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta, type NoOpts } from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";
import {
  cliErrorFromResponse,
  parseResponseBody,
  requestIdFromResponse,
} from "../lib/client";

interface ServerCreateOptions {
  name?: string;
  description?: string;
  icon?: string;
}

// Mirrors MAX_ICON_SIZE / ALLOWED_ICON_TYPES in apps/gateway/src/platform/s3.ts.
const MAX_ICON_BYTES = 8 * 1024 * 1024;
const ICON_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
};

interface LoadedIcon {
  bytes: Buffer;
  filename: string;
  mime: string;
}

// Exported for unit tests — the create handler uses it inline.
export async function loadIcon(iconPath: string): Promise<LoadedIcon> {
  const ext = path.extname(iconPath).toLowerCase();
  const mime = ICON_MIME_BY_EXT[ext];
  if (!mime) {
    throw new CliError({
      code: "E_VALIDATION",
      message: `icon must be PNG, JPG, or GIF (got ${ext || "no extension"})`,
      hint: "Rename the file to .png, .jpg, .jpeg, or .gif.",
    });
  }

  let bytes: Buffer;
  try {
    bytes = await fs.readFile(iconPath);
  } catch (err) {
    throw new CliError({
      code: "E_USAGE",
      message: `icon file not found: ${iconPath}`,
      hint: "Check the path exists and is readable.",
      cause: err,
    });
  }

  if (bytes.byteLength > MAX_ICON_BYTES) {
    throw new CliError({
      code: "E_VALIDATION",
      message: `icon must be under 8 MB (got ${bytes.byteLength} bytes)`,
    });
  }

  return { bytes, filename: path.basename(iconPath), mime };
}

// ---------------------------------------------------------------------------
// Handler (exported for unit tests; register() wires it to commander)
// ---------------------------------------------------------------------------

export async function createServer(
  client: CliClient,
  opts: { name: string; description?: string; icon?: string },
): Promise<WithRequestId<unknown>> {
  const form = new FormData();
  form.set("name", opts.name);
  if (opts.description) form.set("description", opts.description);

  if (opts.icon) {
    const icon = await loadIcon(opts.icon);
    // Blob + filename is the only way to set a multipart filename in the
    // Web FormData API. The cast sidesteps TS's ArrayBufferLike/ArrayBuffer
    // strict mismatch when handing a Node Buffer to a Blob.
    form.append(
      "icon",
      new Blob([icon.bytes as unknown as BlobPart], { type: icon.mime }),
      icon.filename,
    );
  }

  const response = await client.rawResponse("/api/v1/servers", {
    method: "POST",
    body: form,
  });

  const requestId = requestIdFromResponse(response);
  const body = await parseResponseBody(response);
  if (!response.ok) {
    throw cliErrorFromResponse(response.status, body, requestId);
  }
  return { data: body, requestId };
}

export async function listServers(
  client: CliClient,
): Promise<WithRequestId<{ items: unknown[] }>> {
  const res = await client.raw<unknown>("/api/v1/servers");

  // The gateway returns `{ servers: [...] }`; tolerate a bare-array shape
  // too so older/alt responses don't empty out the stream silently.
  let items: unknown[] = [];
  if (Array.isArray(res.data)) {
    items = res.data;
  } else if (res.data && typeof res.data === "object") {
    const maybe = (res.data as { servers?: unknown }).servers;
    if (Array.isArray(maybe)) items = maybe;
  }
  return { data: { items }, requestId: res.requestId };
}

export async function getServer(
  client: CliClient,
  serverId: string,
): Promise<WithRequestId<unknown>> {
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(serverId)}`,
  );
  return { data: res.data, requestId: res.requestId };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const server = program
    .command("server")
    .description("Create, list, and inspect servers");

  const createCmd = server
    .command("create")
    .description("Create a new server")
    .requiredOption("--name <name>", "Server name")
    .option("--description <text>", "Server description")
    .option("--icon <path>", "Path to server icon (PNG/JPG/GIF, max 8 MB)")
    .action(
      runHandler<ServerCreateOptions>(async (opts, ctx) => {
        if (!opts.name || opts.name.trim().length === 0) {
          throw new CliError({
            code: "E_USAGE",
            message: "--name is required",
          });
        }
        const result = await createServer(ctx.client, {
          name: opts.name,
          description: opts.description,
          icon: opts.icon,
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(createCmd, {
    summary: "Create a new server",
    examples: [
      'commune-cli server create --name "commune-cli dev"',
      'commune-cli server create --name "e2e" --description "test rig"',
      'commune-cli server create --name "My Server" --icon ./logo.png',
    ],
    exitCodes: [0, 2, 3, 4, 5, 6, 7, 8, 9],
  });

  const listCmd = server
    .command("list")
    .description("List servers the caller is a member of (NDJSON stream)")
    .action(
      runHandler<NoOpts>(async (_opts, ctx) => {
        const result = await listServers(ctx.client);
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );

  withMeta(listCmd, {
    summary: "List servers the caller is a member of (NDJSON stream)",
    examples: [
      "commune-cli server list",
      "commune-cli server list --json | jq -c '.data.id'",
    ],
    exitCodes: [0, 4, 8, 9],
    streaming: true,
  });

  const getCmd = server
    .command("get")
    .description(
      "Fetch a single server's details (member, channels, roles) by ID",
    )
    .argument("<serverId>", "Server ID to fetch")
    .action(
      runHandler<NoOpts>(async (_opts, ctx, cmd) => {
        const serverId = cmd.args[0];
        if (!serverId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<serverId> is required",
          });
        }
        const result = await getServer(ctx.client, serverId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(getCmd, {
    summary: "Fetch a single server's details by ID",
    examples: [
      "commune-cli server get srv_abc",
      "commune-cli server get srv_abc --json | jq '.data.channels'",
    ],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(server, {
    summary: "Create, list, and inspect servers",
    examples: [
      'commune-cli server create --name "hello"',
      "commune-cli server list",
      "commune-cli server get srv_abc",
    ],
    exitCodes: [0, 1],
  });
}
