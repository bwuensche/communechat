// F065: `commune-cli category {create,list,delete}` — channel categories.
//
// Gateway routes (apps/gateway/src/modules/channels/routes.ts):
//   POST   /api/v1/servers/:serverId/categories  create
//   DELETE /api/v1/categories/:categoryId        delete
//   GET    /api/v1/servers/:serverId/channels    list (extract categories[])
//
// Auth: JWT / API token with the `channels:manage` scope for mutations.
// Responses are bare JSON bodies (not the `{ok: true, value}` envelope).

import type { Command } from "commander";

import {
  assertYesOrThrow,
  emitSuccess,
  resolveServerId,
  resolvedFromDefaults,
  runHandler,
  withMeta,
  type NoOpts,
} from "./_helpers";
import { writeStream } from "../lib/output";
import { CliError } from "../lib/errors";
import type { CliClient, WithRequestId } from "../lib/client";

interface CategoryCreateOptions {
  serverId?: string;
  name?: string;
  position?: string;
}

interface CategoryListOptions {
  serverId?: string;
}

interface CategoryDeleteOptions {
  yes?: boolean;
}

// ---------------------------------------------------------------------------
// Handlers (exported for unit tests)
// ---------------------------------------------------------------------------

export async function createCategory(
  client: CliClient,
  opts: { serverId: string; name: string; position?: number },
): Promise<WithRequestId<{ category: unknown }>> {
  const body: Record<string, unknown> = { name: opts.name };
  if (opts.position !== undefined) body.position = opts.position;
  const res = await client.raw<{ category?: unknown } | unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/categories`,
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    },
  );
  // Gateway returns `{ category: Category }`; tolerate a bare-object shape
  // just in case (mirrors the defensive unwrap elsewhere in the CLI).
  let category: unknown = res.data;
  if (res.data && typeof res.data === "object" && "category" in res.data) {
    category = (res.data as { category: unknown }).category;
  }
  return { data: { category }, requestId: res.requestId };
}

export async function listCategories(
  client: CliClient,
  opts: { serverId: string },
): Promise<WithRequestId<{ items: unknown[] }>> {
  const res = await client.raw<unknown>(
    `/api/v1/servers/${encodeURIComponent(opts.serverId)}/channels`,
  );
  // The gateway bundles `{categories: [{id, name, position, channels: [...]}], uncategorized: [...]}`
  // — return just the category rows (id/name/position) so the NDJSON stream
  // is category-shaped. Strip `channels` from each row to keep the stream
  // compact; callers can use `channel list --server-id …` for channel data.
  const items: unknown[] = [];
  if (res.data && typeof res.data === "object") {
    const body = res.data as { categories?: unknown };
    if (Array.isArray(body.categories)) {
      for (const cat of body.categories) {
        if (cat && typeof cat === "object") {
          const row: Record<string, unknown> = {
            ...(cat as Record<string, unknown>),
          };
          delete row.channels;
          items.push(row);
        }
      }
    }
  }
  return { data: { items }, requestId: res.requestId };
}

export async function deleteCategory(
  client: CliClient,
  categoryId: string,
): Promise<WithRequestId<{ id: string; deleted: true }>> {
  const res = await client.raw<unknown>(
    `/api/v1/categories/${encodeURIComponent(categoryId)}`,
    { method: "DELETE" },
  );
  return {
    data: { id: categoryId, deleted: true },
    requestId: res.requestId,
  };
}

// ---------------------------------------------------------------------------
// Commander wiring
// ---------------------------------------------------------------------------

export function register(program: Command): void {
  const category = program
    .command("category")
    .description("Create, list, and delete channel categories (F065)");

  const createCmd = category
    .command("create")
    .description("Create a new category on a server")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .requiredOption("--name <name>", "Category name (1-100 chars)")
    .option("--position <n>", "Display position (integer, default: 0)")
    .action(
      runHandler<CategoryCreateOptions>(async (opts, ctx) => {
        if (!opts.name) {
          throw new CliError({
            code: "E_USAGE",
            message: "--name is required",
          });
        }
        const serverId = resolveServerId(opts.serverId, ctx);
        let position: number | undefined;
        if (opts.position !== undefined) {
          position = Number.parseInt(opts.position, 10);
          if (!Number.isFinite(position)) {
            throw new CliError({
              code: "E_USAGE",
              message: "--position must be an integer",
            });
          }
        }
        const result = await createCategory(ctx.client, {
          serverId,
          name: opts.name,
          ...(position !== undefined ? { position } : {}),
        });
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(createCmd, {
    summary: "Create a new category on a server",
    examples: [
      "commune-cli category create --name Support",
      "commune-cli category create --name Eng --position 1",
    ],
    exitCodes: [0, 2, 3, 4, 5, 8, 9],
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  const listCmd = category
    .command("list")
    .description("List categories on a server (NDJSON stream)")
    .option(
      "--server-id <id>",
      "Target server (default: profile `defaults.serverId` or $COMMUNE_SERVER_ID)",
    )
    .action(
      runHandler<CategoryListOptions>(async (opts, ctx) => {
        const serverId = resolveServerId(opts.serverId, ctx);
        const result = await listCategories(ctx.client, { serverId });
        writeStream(result.data.items, { requestId: result.requestId });
      }),
    );
  withMeta(listCmd, {
    summary: "List categories on a server (NDJSON stream)",
    examples: [
      "commune-cli category list",
      "commune-cli category list --server-id srv_abc",
    ],
    exitCodes: [0, 4, 5, 8, 9],
    streaming: true,
    optionResolvedFrom: resolvedFromDefaults(["--server-id"]),
  });

  const deleteCmd = category
    .command("delete")
    .description(
      "Delete a category (channels move to uncategorized; destructive — requires --yes)",
    )
    .argument("<categoryId>", "Category ID")
    .option("--yes", "Confirm destructive operation")
    .action(
      runHandler<CategoryDeleteOptions>(async (opts, ctx, cmd) => {
        const categoryId = cmd.args[0];
        if (!categoryId) {
          throw new CliError({
            code: "E_USAGE",
            message: "<categoryId> is required",
          });
        }
        assertYesOrThrow(opts.yes, {
          message: "refusing to delete without --yes",
          hint: "`category delete` is destructive — re-run with --yes to confirm.",
          commandName: "commune-cli category delete",
        });
        const result = await deleteCategory(ctx.client, categoryId);
        emitSuccess(result.data, { requestId: result.requestId });
      }),
    );
  withMeta(deleteCmd, {
    summary: "Delete a category",
    examples: ["commune-cli category delete cat_abc --yes"],
    exitCodes: [0, 2, 4, 5, 8, 9],
  });

  withMeta(category, {
    summary: "Create, list, and delete channel categories",
    examples: [
      "commune-cli category create --name Support",
      "commune-cli category list",
      "commune-cli category delete cat_abc --yes",
    ],
    exitCodes: [0, 1],
  });
}

// Type export to keep TypeScript happy on empty handler shapes when
// future commands want to accept no options — mirrors channel.ts.
export type { NoOpts };
