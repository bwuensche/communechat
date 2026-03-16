import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { logBackgroundError } from "./background-tasks";

describe("logBackgroundError", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let errorSpy: any;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("returns a function that logs the error with task name", () => {
    const handler = logBackgroundError("test-task");
    const error = new Error("something failed");

    handler(error);

    expect(errorSpy).toHaveBeenCalledWith(
      "[background] test-task failed:",
      error,
    );
  });

  it("handles non-Error values", () => {
    const handler = logBackgroundError("task-x");

    handler("string error");

    expect(errorSpy).toHaveBeenCalledWith(
      "[background] task-x failed:",
      "string error",
    );
  });

  it("works as a .catch() handler on rejected promises", async () => {
    const promise = Promise.reject(new Error("async fail"));

    await promise.catch(logBackgroundError("async-task"));

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toBe("[background] async-task failed:");
  });
});
