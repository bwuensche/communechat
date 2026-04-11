import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockError } = vi.hoisted(() => ({
  mockError: vi.fn(),
}));

vi.mock("./logger", () => ({
  backgroundLog: {
    error: mockError,
    warn: vi.fn(),
    info: vi.fn(),
    child: vi.fn(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() })),
  },
}));

import { logBackgroundError } from "./background-tasks";

describe("logBackgroundError", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a function that logs the error with task name", () => {
    const handler = logBackgroundError("test-task");
    const error = new Error("something failed");

    handler(error);

    expect(mockError).toHaveBeenCalledWith("Background task failed", {
      error,
      task: "test-task",
    });
  });

  it("handles non-Error values", () => {
    const handler = logBackgroundError("task-x");

    handler("string error");

    expect(mockError).toHaveBeenCalledWith("Background task failed", {
      error: "string error",
      task: "task-x",
    });
  });

  it("works as a .catch() handler on rejected promises", async () => {
    const promise = Promise.reject(new Error("async fail"));

    await promise.catch(logBackgroundError("async-task"));

    expect(mockError).toHaveBeenCalledTimes(1);
    expect(mockError.mock.calls[0]![1].task).toBe("async-task");
  });
});
