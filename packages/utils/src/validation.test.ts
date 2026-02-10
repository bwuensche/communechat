import { describe, it, expect } from "vitest";
import {
  searchMessagesQuerySchema,
  agentSearchQuerySchema,
} from "./validation";

describe("searchMessagesQuerySchema – before/after date validation", () => {
  const base = { q: "hello", limit: "25", offset: "0" };

  it("accepts full ISO 8601 datetime for before", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      before: "2025-02-10T14:30:00Z",
    });
    expect(result.success).toBe(true);
  });

  it("accepts full ISO 8601 datetime for after", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      after: "2025-02-10T14:30:00Z",
    });
    expect(result.success).toBe(true);
  });

  it("accepts date-only string for before", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      before: "2025-02-10",
    });
    expect(result.success).toBe(true);
  });

  it("accepts date-only string for after", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      after: "2025-02-10",
    });
    expect(result.success).toBe(true);
  });

  it("accepts mixed date-only and datetime", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      before: "2025-02-10",
      after: "2025-02-01T09:00:00Z",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid date strings", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      before: "not-a-date",
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-date strings", () => {
    const result = searchMessagesQuerySchema.safeParse({
      ...base,
      after: "last-tuesday",
    });
    expect(result.success).toBe(false);
  });

  it("allows omitting both before and after", () => {
    const result = searchMessagesQuerySchema.safeParse(base);
    expect(result.success).toBe(true);
  });
});

describe("agentSearchQuerySchema – before/after date validation", () => {
  const base = { q: "hello" };

  it("accepts full ISO 8601 datetime for before", () => {
    const result = agentSearchQuerySchema.safeParse({
      ...base,
      before: "2025-02-10T14:30:00Z",
    });
    expect(result.success).toBe(true);
  });

  it("accepts date-only string for before", () => {
    const result = agentSearchQuerySchema.safeParse({
      ...base,
      before: "2025-02-10",
    });
    expect(result.success).toBe(true);
  });

  it("accepts date-only string for after", () => {
    const result = agentSearchQuerySchema.safeParse({
      ...base,
      after: "2025-02-01",
    });
    expect(result.success).toBe(true);
  });

  it("accepts mixed date-only and datetime", () => {
    const result = agentSearchQuerySchema.safeParse({
      ...base,
      before: "2025-02-10",
      after: "2025-02-01T09:00:00Z",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid date strings", () => {
    const result = agentSearchQuerySchema.safeParse({
      ...base,
      before: "yesterday",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty string for before", () => {
    const result = agentSearchQuerySchema.safeParse({
      ...base,
      before: "",
    });
    expect(result.success).toBe(false);
  });
});
