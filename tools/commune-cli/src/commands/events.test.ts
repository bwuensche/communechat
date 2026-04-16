import { describe, it, expect, vi, beforeEach } from "vitest";

import { matchesFilters, tailEvents, type TailOptions } from "./events";
import { WsClient } from "../lib/ws-client";

// ===========================================================================
// matchesFilters (pure, sync)
// ===========================================================================

describe("matchesFilters", () => {
  it("passes all events when no filters are set", () => {
    expect(matchesFilters({ type: "message:new", channelId: "ch_1" }, {})).toBe(
      true,
    );
  });

  it("filters by channelId — matching", () => {
    expect(
      matchesFilters(
        { type: "message:new", channelId: "ch_1" },
        { channelId: "ch_1" },
      ),
    ).toBe(true);
  });

  it("filters by channelId — non-matching", () => {
    expect(
      matchesFilters(
        { type: "message:new", channelId: "ch_2" },
        { channelId: "ch_1" },
      ),
    ).toBe(false);
  });

  it("drops events without channelId when channelId filter is active", () => {
    expect(
      matchesFilters(
        { type: "presence:update", userId: "u_1" },
        { channelId: "ch_1" },
      ),
    ).toBe(false);
  });

  it("filters by type — matching", () => {
    expect(
      matchesFilters(
        { type: "message:new", channelId: "ch_1" },
        { types: ["message:new", "typing:update"] },
      ),
    ).toBe(true);
  });

  it("filters by type — non-matching", () => {
    expect(
      matchesFilters({ type: "presence:update" }, { types: ["message:new"] }),
    ).toBe(false);
  });

  it("combines channelId + type filters (AND logic)", () => {
    expect(
      matchesFilters(
        { type: "message:new", channelId: "ch_1" },
        { channelId: "ch_1", types: ["message:new"] },
      ),
    ).toBe(true);
    expect(
      matchesFilters(
        { type: "typing:update", channelId: "ch_1" },
        { channelId: "ch_1", types: ["message:new"] },
      ),
    ).toBe(false);
  });
});

// ===========================================================================
// tailEvents (async generator)
// ===========================================================================

describe("tailEvents", () => {
  let fakeWsClient: {
    handlers: Array<(event: unknown) => void>;
    closeHandlers: Array<(code: number, reason: string) => void>;
    onEvent: (h: (event: unknown) => void) => void;
    offEvent: (h: (event: unknown) => void) => void;
    onClose: (h: (code: number, reason: string) => void) => void;
    connect: () => Promise<void>;
    close: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    fakeWsClient = {
      handlers: [],
      closeHandlers: [],
      onEvent(h) {
        this.handlers.push(h);
      },
      offEvent(h) {
        const idx = this.handlers.indexOf(h);
        if (idx !== -1) this.handlers.splice(idx, 1);
      },
      onClose(h) {
        this.closeHandlers.push(h);
      },
      connect: vi.fn(async () => {}),
      close: vi.fn(),
    };
  });

  function pushEvent(event: unknown) {
    for (const h of fakeWsClient.handlers) h(event);
  }

  async function collectEvents(
    opts: TailOptions,
    signal: AbortSignal,
  ): Promise<unknown[]> {
    const results: unknown[] = [];
    for await (const event of tailEvents(
      fakeWsClient as unknown as WsClient,
      opts,
      signal,
    )) {
      results.push(event);
    }
    return results;
  }

  it("yields events from the WsClient", async () => {
    const controller = new AbortController();
    const promise = collectEvents({ limit: 2 }, controller.signal);

    // Push two events.
    pushEvent({ type: "message:new", channelId: "ch_1", content: "hi" });
    pushEvent({ type: "message:new", channelId: "ch_1", content: "world" });

    const results = await promise;
    expect(results).toHaveLength(2);
  });

  it("respects --limit and stops after N events", async () => {
    const controller = new AbortController();
    const promise = collectEvents({ limit: 1 }, controller.signal);

    pushEvent({ type: "message:new", channelId: "ch_1" });
    pushEvent({ type: "message:new", channelId: "ch_2" }); // should not be yielded

    const results = await promise;
    expect(results).toHaveLength(1);
  });

  it("respects --timeout and exits after wall-clock time", async () => {
    const controller = new AbortController();
    const results = await collectEvents({ timeoutMs: 50 }, controller.signal);
    // No events pushed — should exit after ~50ms with 0 results.
    expect(results).toHaveLength(0);
  });

  it("applies channelId filter before yielding", async () => {
    const controller = new AbortController();
    const promise = collectEvents(
      { channelId: "ch_target", limit: 1 },
      controller.signal,
    );

    pushEvent({ type: "message:new", channelId: "ch_other" }); // filtered out
    pushEvent({ type: "message:new", channelId: "ch_target" }); // passes

    const results = await promise;
    expect(results).toHaveLength(1);
    expect((results[0] as Record<string, unknown>).channelId).toBe("ch_target");
  });

  it("applies type filter before yielding", async () => {
    const controller = new AbortController();
    const promise = collectEvents(
      { types: ["message:new"], limit: 1 },
      controller.signal,
    );

    pushEvent({ type: "typing:update", channelId: "ch_1" }); // filtered out
    pushEvent({ type: "message:new", channelId: "ch_1" }); // passes

    const results = await promise;
    expect(results).toHaveLength(1);
    expect((results[0] as Record<string, unknown>).type).toBe("message:new");
  });

  it("exits cleanly on SIGINT (AbortController)", async () => {
    const controller = new AbortController();
    const promise = collectEvents({}, controller.signal);

    // Push one event, then abort.
    pushEvent({ type: "message:new", channelId: "ch_1" });
    // Small delay so the generator has time to yield the event.
    await new Promise((r) => setTimeout(r, 10));
    controller.abort();

    const results = await promise;
    expect(results.length).toBeGreaterThanOrEqual(1);
    // wsClient.close() should have been called in the generator's finally.
    expect(fakeWsClient.close).toHaveBeenCalled();
  });

  it("calls wsClient.close() in the finally block", async () => {
    const controller = new AbortController();
    const promise = collectEvents({ limit: 1 }, controller.signal);
    pushEvent({ type: "message:new" });
    await promise;
    expect(fakeWsClient.close).toHaveBeenCalled();
  });
});
