#!/usr/bin/env tsx
// Generate docs/commune-cli-schema.json from the commander tree.
//
// Usage: tsx scripts/generate-schema.ts
//        (or via `pnpm --filter @commune/cli schema:generate`)
//
// Produces the same data as `commune-cli schema --json` but without the
// envelope wrapper, and writes it directly to the docs file.

import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { buildFullProgram } from "../src/commands/_test-helpers";
import { buildSchema } from "../src/lib/schema";
import { CLI_VERSION } from "../src/lib/version";

const program = buildFullProgram();
const schema = buildSchema(program, CLI_VERSION);

const scriptDir =
  typeof __dirname !== "undefined"
    ? __dirname
    : dirname(fileURLToPath(import.meta.url));

const outPath = resolve(scriptDir, "../../../docs/commune-cli-schema.json");
const json = JSON.stringify(schema, null, 2) + "\n";
writeFileSync(outPath, json);

process.stderr.write(
  `Wrote ${outPath} (${schema.commands.length} commands, v${CLI_VERSION})\n`,
);
