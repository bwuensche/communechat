// Shared test utilities for command test files.
//
// Every command test needs a mock fetch + a CliClient wired to it. These
// helpers were previously copy-pasted across 7 test files — now they live
// here and are imported by each.

import { CliClient } from "../lib/client";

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
  opts: { token?: string; devBootstrapToken?: string } = {},
): CliClient {
  return new CliClient({
    apiUrl: "http://localhost:3000",
    token: opts.token ?? "cmc_test",
    fetch: fetchMock,
    ...(opts.devBootstrapToken
      ? { devBootstrapToken: opts.devBootstrapToken }
      : {}),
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
