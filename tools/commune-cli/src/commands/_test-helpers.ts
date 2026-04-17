// Shared test utilities for command test files.
//
// Every command test needs a mock fetch + a CliClient wired to it. These
// helpers were previously copy-pasted across 7 test files — now they live
// here and are imported by each.

import { Command } from "commander";
import { CliClient } from "../lib/client";

import { registerAllNouns } from "./index";

/**
 * Build the full CLI program tree (mirrors cli.ts but without the runtime
 * wiring — exitOverride, output preferences, etc.). Used by meta-tests
 * that need to walk or measure the complete command tree.
 */
export function buildFullProgram(): Command {
  const program = new Command("commune-cli");
  program.description("commune-cli");
  registerAllNouns(program);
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

/**
 * Test-only signature — accepts vitest mocks (whose `Mock<...>` type isn't
 * structurally identical to `typeof fetch`). Callers pass `vi.fn()` or any
 * minimally-fetch-shaped function without a `as unknown as typeof fetch`
 * double-cast at each site.
 */
type TestFetch = (
  ...args: Parameters<typeof fetch>
) => ReturnType<typeof fetch>;

export function makeClient(
  fetchMock: TestFetch,
  opts: { token?: string; devBootstrapToken?: string; csrfToken?: string } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3000",
    token: opts.token ?? "cmc_test",
    fetch: fetchMock as typeof fetch,
    devBootstrapToken: opts.devBootstrapToken,
    csrfToken: opts.csrfToken,
  });
}

export function makeAdminClient(
  fetchMock: TestFetch,
  opts: { token?: string } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3005",
    token: opts.token ?? "adminkey_test-key-that-is-at-least-32-chars-long",
    fetch: fetchMock as typeof fetch,
  });
}
