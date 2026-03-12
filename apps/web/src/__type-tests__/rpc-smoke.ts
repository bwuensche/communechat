/**
 * Type-level smoke test for the RPC client.
 * This file is compiled but never executed.
 * It verifies that the hono/client type inference works correctly
 * with our chained route definitions.
 */
import type { AppType } from "@commune/gateway";
import type { hc, InferResponseType } from "hono/client";

type Client = ReturnType<typeof hc<AppType>>;

// Verify that the client has the expected nested structure
type ApiV1 = Client["api"]["v1"];

// Verify a known route exists - health check
type HealthRoute = Client["health"];

// Test specific route inference - pins
type PinsChannel = Client["api"]["v1"]["pins"]["channel"][":channelId"];
type PinsRoot = Client["api"]["v1"]["pins"];

// Test that $get exists on a known GET route
type PinsGetExists = PinsChannel["$get"];

// Test server routes
type Servers = Client["api"]["v1"]["servers"];
type ServerById = Servers[":serverId"];

// Test auth routes
type Auth = Client["api"]["v1"]["auth"];

// These assertions will fail at compile time if the type structure changes
type _AssertApiV1Exists = ApiV1 extends Record<string, unknown> ? true : never;
const _check1: _AssertApiV1Exists = true;
