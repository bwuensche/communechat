// Performance budget for `buildSchema()`.
//
// The schema dump is the agent-facing entry point — agents call it once per
// session to learn the CLI surface. If it's slow, every session starts slow.
//
// Measures the in-process walker time only (not tsx startup, which is
// ~300-500ms of runtime overhead we don't control). If this test fails,
// someone introduced a slow import or blocking call during command
// registration.

import { describe, it, expect } from "vitest";

import { buildSchema } from "./schema";
import { buildFullProgram } from "../commands/_test-helpers";

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

const BUDGET_MS = 50;

describe("schema performance budget", () => {
  it(`buildSchema() completes in < ${BUDGET_MS}ms (median of 3 runs)`, () => {
    const program = buildFullProgram();
    const times: number[] = [];

    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      buildSchema(program, "0.0.1-perf-test");
      const elapsed = performance.now() - start;
      times.push(elapsed);
    }

    const med = median(times);
    expect(med).toBeLessThan(BUDGET_MS);
  });
});
