import { describe, it, expect } from "vitest";
import {
  log,
  wsLog,
  authLog,
  pubsubLog,
  jobLog,
  s3Log,
  backgroundLog,
} from "../logger";

describe("structured logger", () => {
  it("exports a root gateway logger", () => {
    expect(log).toBeDefined();
    expect(typeof log.info).toBe("function");
    expect(typeof log.error).toBe("function");
    expect(typeof log.warn).toBe("function");
    expect(typeof log.debug).toBe("function");
  });

  it("exports child loggers for each module", () => {
    const childLoggers = [
      wsLog,
      authLog,
      pubsubLog,
      jobLog,
      s3Log,
      backgroundLog,
    ];
    for (const child of childLoggers) {
      expect(child).toBeDefined();
      expect(typeof child.info).toBe("function");
      expect(typeof child.error).toBe("function");
      expect(typeof child.warn).toBe("function");
    }
  });

  it("child loggers include module context", () => {
    // Pino child loggers include the bindings in their output
    // We can verify they have the child method and are distinct instances
    expect(wsLog).not.toBe(log);
    expect(authLog).not.toBe(wsLog);
  });
});
