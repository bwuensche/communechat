// Regression tests for the /api/v1/meta/version mount.
//
// The original Phase 4.1 mount placed `/api/v1/meta` AFTER the broad
// `/api/v1` catch-alls, so Hono's registration-order match routed the
// handshake request through their authMiddleware and returned 401. These
// tests assert the mount-order contract (meta must be reachable without
// auth, and sit before the catch-alls) with a minimal realistic shape.

import { describe, it, expect } from "vitest";
import { Hono } from "hono";

import { metaRoutes, setRouteHash } from "./routes";
import { computeRouteHash } from "../../meta/route-hash";

function makeCatchAll(): Hono {
  return new Hono()
    .use("*", async (c) => c.json({ error: "UNAUTHORIZED" }, 401))
    .get("/fake", (c) => c.text("ok"));
}

describe("/api/v1/meta/version", () => {
  it("returns the hash when mounted before the /api/v1 catch-alls", async () => {
    const app = new Hono()
      .route("/api/v1/meta", metaRoutes)
      .route("/api/v1", makeCatchAll());

    const hash = computeRouteHash(app);
    setRouteHash(hash);

    const res = await app.request("/api/v1/meta/version");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { commune: string; routeHash: string };
    expect(body).toMatchObject({
      commune: expect.any(String),
      routeHash: hash,
    });
    expect(body.routeHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("is intercepted by the catch-all when mounted in the wrong order (regression guard)", async () => {
    const app = new Hono()
      .route("/api/v1", makeCatchAll())
      .route("/api/v1/meta", metaRoutes);

    const res = await app.request("/api/v1/meta/version");
    expect(res.status).toBe(401);
  });

  it("reads the hash at request time, not at mount time", async () => {
    const app = new Hono().route("/api/v1/meta", metaRoutes);

    setRouteHash("initial");
    const first = (await (
      await app.request("/api/v1/meta/version")
    ).json()) as {
      routeHash: string;
    };
    expect(first.routeHash).toBe("initial");

    setRouteHash("updated");
    const second = (await (
      await app.request("/api/v1/meta/version")
    ).json()) as { routeHash: string };
    expect(second.routeHash).toBe("updated");
  });
});
