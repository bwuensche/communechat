// `commune-cli server create` — create a server.
//
// The gateway's create-server endpoint accepts multipart/form-data because
// it supports uploading an icon in the same call. For MVP the CLI sends
// name and description as form fields and leaves icons out (phase 2).
//
// We build the multipart body manually with the Web platform FormData and
// pipe it through `client.raw` — note that we do NOT set content-type ourselves,
// fetch will set `multipart/form-data; boundary=…` automatically when body
// is a FormData.

import type { Command } from "commander";
import { emitSuccess, runHandler, withMeta } from "./_helpers";
import { CliError } from "../lib/errors";

interface ServerCreateOptions {
  name?: string;
  description?: string;
}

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
        const form = new FormData();
        form.set("name", opts.name);
        if (opts.description) form.set("description", opts.description);

        // Use rawResponse so fetch can auto-set the multipart content-type
        // boundary. The regular `raw()` helper would force application/json.
        // fetch auto-sets content-type (with boundary) when body is a FormData.
        const response = await ctx.client.rawResponse("/api/v1/servers", {
          method: "POST",
          body: form,
          headers: {},
        });

        const text = await response.text();
        let body: unknown = null;
        if (text.length > 0) {
          try {
            body = JSON.parse(text);
          } catch {
            body = text;
          }
        }
        if (!response.ok) {
          throw new CliError({
            code: statusToErrorCode(response.status),
            message:
              (body as { message?: string } | null)?.message ??
              `Create server failed with status ${response.status}`,
          });
        }
        emitSuccess(body);
      }),
    );

  withMeta(createCmd, {
    summary: "Create a new server",
    examples: [
      'commune-cli server create --name "commune-cli dev"',
      'commune-cli server create --name "e2e" --description "test rig"',
    ],
    exitCodes: [0, 2, 3, 4, 7, 8, 9],
  });

  withMeta(server, {
    summary: "Create and inspect servers",
    examples: ['commune-cli server create --name "hello"'],
    exitCodes: [0, 1],
  });
}

function statusToErrorCode(status: number) {
  if (status === 401 || status === 403) return "E_AUTH" as const;
  if (status === 404) return "E_NOT_FOUND" as const;
  if (status === 409) return "E_CONFLICT" as const;
  if (status === 429) return "E_RATE_LIMITED" as const;
  if (status >= 500) return "E_SERVER" as const;
  return "E_VALIDATION" as const;
}
