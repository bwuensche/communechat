// Shared test utilities for command test files.
//
// Every command test needs a mock fetch + a CliClient wired to it. These
// helpers were previously copy-pasted across 7 test files — now they live
// here and are imported by each.

import { Command } from "commander";
import { CliClient } from "../lib/client";

import * as authCmd from "./auth";
import * as tokenCmd from "./token";
import * as userCmd from "./user";
import * as serverCmd from "./server";
import * as channelCmd from "./channel";
import * as messageCmd from "./message";
import * as fileCmd from "./file";
import * as roleCmd from "./role";
import * as dmCmd from "./dm";
import * as webhookCmd from "./webhook";
import * as eventsCmd from "./events";
import * as adminCmd from "./admin";
import * as agentCmd from "./agent";
import * as artifactCmd from "./artifact";
import * as threadCmd from "./thread";
import * as readStateCmd from "./read-state";
import * as devCmd from "./dev";
import * as completionCmd from "./completion";
import * as schemaCmd from "./schema";
import * as doctorCmd from "./doctor";
import * as statusCmd from "./status";
import * as configCmd from "./config";

/**
 * Build the full CLI program tree (mirrors cli.ts but without the runtime
 * wiring — exitOverride, output preferences, etc.). Used by meta-tests
 * that need to walk or measure the complete command tree.
 */
export function buildFullProgram(): Command {
  const program = new Command("commune-cli");
  program.description("commune-cli");

  authCmd.register(program);
  tokenCmd.register(program);
  userCmd.register(program);
  serverCmd.register(program);
  channelCmd.register(program);
  messageCmd.register(program);
  fileCmd.register(program);
  roleCmd.register(program);
  dmCmd.register(program);
  webhookCmd.register(program);
  eventsCmd.register(program);
  adminCmd.register(program);
  agentCmd.register(program);
  artifactCmd.register(program);
  threadCmd.register(program);
  readStateCmd.register(program);
  devCmd.register(program);
  doctorCmd.register(program);
  statusCmd.register(program);
  configCmd.register(program);
  completionCmd.register(program);
  schemaCmd.register(program);

  return program;
}

export function makeJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

export function makeClient(
  fetchMock: typeof fetch,
  opts: { token?: string; devBootstrapToken?: string; csrfToken?: string } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3000",
    token: opts.token ?? "cmc_test",
    fetch: fetchMock,
    devBootstrapToken: opts.devBootstrapToken,
    csrfToken: opts.csrfToken,
  });
}

export function makeAdminClient(
  fetchMock: typeof fetch,
  opts: { token?: string } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3005",
    token: opts.token ?? "adminkey_test-key-that-is-at-least-32-chars-long",
    fetch: fetchMock,
  });
}
