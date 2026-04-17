// `commune-cli server {create,list,get}` — create and inspect servers.
//
// The gateway's create-server endpoint takes multipart/form-data so it can
// accept an icon upload in the same call. The CLI currently sends just
// name/description and relies on fetch's auto-boundary by passing the
// FormData through `rawResponse()` — a typed `hc<AppType>()` call would
// force application/json and corrupt the body.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";
import {
  cliErrorFromResponse,
  parseResponseBody,
  requestIdFromResponse,
} from "../lib/client";

// `get` takes only a positional `<serverId>`; `list` takes nothing. Commander
// still wants an options object so `runHandler<O>()` can narrow its argument.
type NoOpts = Record<string, never>;

interface ServerCreateOptions {
  name?: string;
  description?: string;
}

// ---------------------------------------------------------------------------
// Handler (exported for unit tests; register() wires it to commander)
// ---------------------------------------------------------------------------

export async function createServer(
  client: CliClient,
  opts: { name: string; description?: string },
): Promise<WithRequestId<unknown>> {
  const form = new FormData();
  form.set("name", opts.name);
  if (opts.description) form.set("description", opts.description);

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
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );

  withMeta(createCmd, {
    summary: "Create a new server",
    examples: [
      'commune-cli server create --name "commune-cli dev"',
      'commune-cli server create --name "e2e" --description "test rig"',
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
