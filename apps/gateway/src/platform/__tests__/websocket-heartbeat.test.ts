import { describe, it, expect } from "vitest";
import { websocketHandler } from "../../ws/websocket-handler";

describe("WebSocket heartbeat configuration", () => {
  it("has idleTimeout configured for transport-level keepalive", () => {
    // Bun's WebSocket handler supports idleTimeout (in seconds)
    // which automatically closes idle connections
    expect(websocketHandler.idleTimeout).toBeDefined();
    expect(typeof websocketHandler.idleTimeout).toBe("number");
    // Should be reasonable: 30-120 seconds
    expect(websocketHandler.idleTimeout).toBeGreaterThanOrEqual(30);
    expect(websocketHandler.idleTimeout).toBeLessThanOrEqual(120);
  });

  it("has sendPings enabled for automatic ping frames", () => {
    // Bun sends ping frames automatically when sendPings is true
    // This keeps connections alive through NAT gateways and load balancers
    expect(websocketHandler.sendPings).toBe(true);
  });

  it("has open/message/close handlers defined", () => {
    expect(typeof websocketHandler.open).toBe("function");
    expect(typeof websocketHandler.message).toBe("function");
    expect(typeof websocketHandler.close).toBe("function");
  });
});
