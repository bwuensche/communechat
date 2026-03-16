import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock dependencies
vi.mock("@commune/utils/redis", () => ({
  closeRedis: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../pubsub", () => ({
  closeSubscriber: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../logger", () => ({
  log: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    })),
  },
}));

// We need to test the module fresh each time
describe("graceful shutdown", () => {
  let shutdownModule: typeof import("../graceful-shutdown");

  beforeEach(async () => {
    vi.resetModules();
    shutdownModule = await import("../graceful-shutdown");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("isShuttingDown returns false initially", () => {
    expect(shutdownModule.isShuttingDown()).toBe(false);
  });

  it("onShutdown registers cleanup functions that execute during shutdown", async () => {
    const cleanup = vi.fn().mockResolvedValue(undefined);
    shutdownModule.onShutdown("test-cleanup", cleanup);

    // Mock process.exit to prevent test from exiting
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      return undefined as never;
    });

    await shutdownModule.shutdown("SIGTERM");

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(shutdownModule.isShuttingDown()).toBe(true);
    exitSpy.mockRestore();
  });

  it("ignores duplicate shutdown signals", async () => {
    const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      return undefined as never;
    });

    // First shutdown should proceed
    await shutdownModule.shutdown("SIGTERM");

    // Second should be ignored (shuttingDown already true)
    await shutdownModule.shutdown("SIGINT");

    // process.exit should only be called once
    expect(exitSpy).toHaveBeenCalledTimes(1);
    exitSpy.mockRestore();
  });

  it("continues shutdown even if a cleanup task fails", async () => {
    const failingCleanup = vi.fn().mockRejectedValue(new Error("oops"));
    const successCleanup = vi.fn().mockResolvedValue(undefined);

    shutdownModule.onShutdown("failing", failingCleanup);
    shutdownModule.onShutdown("succeeding", successCleanup);

    const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => {
      return undefined as never;
    });

    await shutdownModule.shutdown("SIGTERM");

    expect(failingCleanup).toHaveBeenCalled();
    expect(successCleanup).toHaveBeenCalled();
    exitSpy.mockRestore();
  });

  it("installShutdownHandlers registers signal listeners", () => {
    const onSpy = vi.spyOn(process, "on");
    shutdownModule.installShutdownHandlers();

    expect(onSpy).toHaveBeenCalledWith("SIGTERM", expect.any(Function));
    expect(onSpy).toHaveBeenCalledWith("SIGINT", expect.any(Function));
    onSpy.mockRestore();
  });
});
