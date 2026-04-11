// F057: Webhook formatter unit tests

import { describe, it, expect } from "vitest";
import { getFormatter } from "./index";

describe("generic formatter", () => {
  const format = getFormatter("generic")!;

  it("returns content from payload", () => {
    const result = format({ content: "Hello world" });
    expect(result.content).toBe("Hello world");
    expect(result.components).toBeUndefined();
  });

  it("returns components when provided", () => {
    const components = { version: 1, blocks: [{ type: "alert", id: "a1" }] };
    const result = format({ content: "test", components });
    expect(result.content).toBe("test");
    expect(result.components).toEqual(components);
  });

  it("accepts payload with only components", () => {
    const components = { version: 1, blocks: [] };
    const result = format({ components });
    expect(result.content).toBe("");
    expect(result.components).toEqual(components);
  });

  it("throws if neither content nor components provided", () => {
    expect(() => format({})).toThrow("content");
  });

  it("ignores extra fields", () => {
    const result = format({ content: "hi", username: "bot", extra: true });
    expect(result.content).toBe("hi");
  });
});

describe("alertmanager formatter", () => {
  const format = getFormatter("alertmanager")!;

  const firingAlert = {
    status: "firing" as const,
    labels: {
      alertname: "HighMemory",
      instance: "server-1",
      severity: "critical",
    },
    annotations: { description: "Memory usage above 90%" },
    startsAt: "2026-01-01T00:00:00Z",
    endsAt: "0001-01-01T00:00:00Z",
    generatorURL: "http://prometheus:9090/graph",
  };

  const resolvedAlert = {
    status: "resolved" as const,
    labels: { alertname: "HighMemory", instance: "server-1" },
    annotations: { summary: "Memory OK" },
    startsAt: "2026-01-01T00:00:00Z",
    endsAt: "2026-01-01T01:00:00Z",
    generatorURL: "http://prometheus:9090/graph",
  };

  it("formats a single firing alert", () => {
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      alerts: [firingAlert],
    });
    expect(result.content).toContain("FIRING");
    expect(result.content).toContain("1 alert");
    expect(result.components).toBeDefined();
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    // Should have alert block, section block, and badge-group block
    expect(blocks.some((b) => b.type === "alert")).toBe(true);
    expect(blocks.some((b) => b.type === "section")).toBe(true);
    expect(blocks.some((b) => b.type === "badge-group")).toBe(true);
  });

  it("formats mixed firing and resolved alerts", () => {
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      alerts: [firingAlert, resolvedAlert],
    });
    expect(result.content).toContain("2 alert");
    expect(result.content).toContain("1 firing");
    expect(result.content).toContain("1 resolved");
  });

  it("throws on missing alerts array", () => {
    expect(() => format({ version: "4", status: "firing" })).toThrow(
      "missing alerts",
    );
  });

  it("truncates alerts beyond MAX_ALERTS (50)", () => {
    const alerts = Array.from({ length: 60 }, (_, i) => ({
      ...firingAlert,
      labels: { ...firingAlert.labels, alertname: `Alert${i}` },
    }));
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      alerts,
    });
    expect(result.content).toContain("showing first 50");
    expect(result.content).toContain("60");
  });

  it("handles alert with no annotations gracefully", () => {
    const alert = {
      ...firingAlert,
      annotations: {},
    };
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      alerts: [alert],
    });
    expect(result.content).toBeDefined();
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const alertBlock = blocks.find((b) => b.type === "alert");
    expect(alertBlock).toBeDefined();
  });

  it("caps badge labels per alert to 20", () => {
    const manyLabels: Record<string, string> = { alertname: "Test" };
    for (let i = 0; i < 30; i++) {
      manyLabels[`label${i}`] = `value${i}`;
    }
    const alert = { ...firingAlert, labels: manyLabels };
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      alerts: [alert],
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const badgeGroup = blocks.find((b) => b.type === "badge-group") as {
      badges: unknown[];
    };
    // alertname is filtered out, so max 20 of the remaining 30
    expect(badgeGroup.badges.length).toBeLessThanOrEqual(20);
  });
});

describe("grafana formatter", () => {
  const format = getFormatter("grafana")!;

  it("formats a basic grafana alert", () => {
    const result = format({
      title: "CPU Alert",
      ruleId: 1,
      ruleName: "High CPU",
      ruleUrl: "http://grafana/alert/1",
      state: "alerting",
      message: "CPU is high",
      evalMatches: [{ metric: "cpu_usage", value: 95.5 }],
    });
    expect(result.content).toContain("CPU Alert");
    expect(result.content).toContain("http://grafana/alert/1");
    expect(result.components).toBeDefined();
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.some((b) => b.type === "alert")).toBe(true);
    expect(blocks.some((b) => b.type === "card")).toBe(true);
    expect(blocks.some((b) => b.type === "table")).toBe(true);
  });

  it("formats an OK state alert", () => {
    const result = format({
      title: "CPU Alert",
      ruleId: 1,
      ruleName: "High CPU",
      ruleUrl: "",
      state: "ok",
      message: "CPU is normal",
      evalMatches: [],
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const alertBlock = blocks.find((b) => b.type === "alert") as Record<
      string,
      unknown
    >;
    expect(alertBlock.severity).toBe("success");
  });

  it("throws on missing title and ruleName", () => {
    expect(() => format({ state: "alerting", message: "test" })).toThrow(
      "missing title",
    );
  });

  it("handles payload with no evalMatches", () => {
    const result = format({
      title: "Test",
      ruleName: "Test Rule",
      state: "no_data",
      message: "No data",
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.some((b) => b.type === "table")).toBe(false);
  });

  it("caps evalMatches to 100 entries", () => {
    const evalMatches = Array.from({ length: 120 }, (_, i) => ({
      metric: `metric_${i}`,
      value: i,
    }));
    const result = format({
      title: "Test",
      ruleName: "Test Rule",
      ruleUrl: "",
      state: "alerting",
      message: "test",
      evalMatches,
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const table = blocks.find((b) => b.type === "table") as {
      rows: string[][];
    };
    expect(table.rows.length).toBe(100);
  });

  it("maps all grafana states to correct severities", () => {
    const stateSeverityMap: Record<string, string> = {
      alerting: "error",
      ok: "success",
      no_data: "warning",
      paused: "info",
    };
    for (const [state, expectedSeverity] of Object.entries(stateSeverityMap)) {
      const result = format({
        title: "Test",
        ruleName: "Test",
        state,
        message: "test",
      });
      const blocks = (
        result.components as { blocks: Array<Record<string, unknown>> }
      ).blocks;
      const alertBlock = blocks.find((b) => b.type === "alert") as Record<
        string,
        unknown
      >;
      expect(alertBlock.severity).toBe(expectedSeverity);
    }
  });
});

describe("formatter registry", () => {
  it("returns undefined for unknown type", () => {
    expect(getFormatter("nonexistent")).toBeUndefined();
  });

  it("has all three built-in formatters registered", () => {
    expect(getFormatter("generic")).toBeDefined();
    expect(getFormatter("alertmanager")).toBeDefined();
    expect(getFormatter("grafana")).toBeDefined();
  });
});
