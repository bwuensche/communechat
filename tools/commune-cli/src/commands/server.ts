// `commune-cli server create` — create a server.
//
// The gateway's create-server endpoint takes multipart/form-data so it can
// accept an icon upload in the same call. The CLI currently sends just
// name/description and relies on fetch's auto-boundary by passing the
// FormData through `rawResponse()` — a typed `hc<AppType>()` call would
// force application/json and corrupt the body.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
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

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const server = program
    .command("server")
    .description("Create and inspect servers");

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

  withMeta(server, {
    summary: "Create and inspect servers",
    examples: ['commune-cli server create --name "hello"'],
    exitCodes: [0, 1],
  });
}
