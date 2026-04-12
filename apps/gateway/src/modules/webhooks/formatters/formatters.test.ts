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

  it("formats a single firing alert (detailed view)", () => {
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      alerts: [firingAlert],
    });
    expect(result.content).toContain("FIRING");
    expect(result.content).toContain("HighMemory");
    expect(result.components).toBeDefined();
    const comp = result.components as {
      container: { accentColor: string; variant: string };
      blocks: Array<Record<string, unknown>>;
    };
    expect(comp.container.variant).toBe("error");
    expect(comp.container.accentColor).toBe("#e6522c");
    // Should have alert block, section block, and badge-group block
    expect(comp.blocks.some((b) => b.type === "alert")).toBe(true);
    expect(comp.blocks.some((b) => b.type === "section")).toBe(true);
    expect(comp.blocks.some((b) => b.type === "badge-group")).toBe(true);
  });

  it("formats mixed firing and resolved alerts (accordion view)", () => {
    const result = format({
      version: "4",
      groupKey: "test",
      status: "firing",
      commonLabels: { alertname: "HighMemory" },
      commonAnnotations: {},
      externalURL: "http://alertmanager:9093",
      alerts: [firingAlert, resolvedAlert],
    });
    expect(result.content).toContain("2 alert");
    expect(result.content).toContain("1 firing");
    expect(result.content).toContain("1 resolved");
    const comp = result.components as {
      blocks: Array<Record<string, unknown>>;
    };
    // Accordion view: alert summary + accordion block
    expect(comp.blocks.some((b) => b.type === "alert")).toBe(true);
    expect(comp.blocks.some((b) => b.type === "accordion")).toBe(true);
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

  // ---- Legacy format (pre-Grafana 8) ----

  it("formats a basic legacy grafana alert", () => {
    const result = format({
      title: "CPU Alert",
      ruleId: 1,
      ruleName: "High CPU",
      ruleUrl: "http://grafana/alert/1",
      state: "alerting",
      message: "CPU is high",
      evalMatches: [{ metric: "cpu_usage", value: 95.5 }],
    });
    expect(result.content).toContain("High CPU");
    expect(result.content).toContain("ALERTING");
    expect(result.components).toBeDefined();
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.some((b) => b.type === "alert")).toBe(true);
    expect(blocks.some((b) => b.type === "section")).toBe(true);
    expect(blocks.some((b) => b.type === "table")).toBe(true);
    expect(blocks.some((b) => b.type === "actions")).toBe(true);
  });

  it("formats an OK state legacy alert", () => {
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

  it("handles legacy payload with no evalMatches", () => {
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

  it("maps all legacy grafana states to correct severities", () => {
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

  it("includes dashboard button when dashboardUrl is present", () => {
    const result = format({
      title: "Test",
      ruleName: "Test Rule",
      ruleUrl: "http://grafana/rule/1",
      state: "alerting",
      message: "test",
      dashboardUrl: "http://grafana/d/abc",
      dashboardTitle: "My Dashboard",
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const actionsBlock = blocks.find((b) => b.type === "actions") as Record<
      string,
      unknown
    >;
    expect(actionsBlock).toBeDefined();
    const elements = actionsBlock.elements as Array<Record<string, unknown>>;
    expect(elements.length).toBe(2);
    expect(elements[1]!.label).toBe("Open Dashboard");
  });

  // ---- Unified format (Grafana 8+) ----

  it("formats a single firing unified alert", () => {
    const result = format({
      version: "1",
      status: "firing",
      alerts: [
        {
          status: "firing",
          labels: { alertname: "HighCPU", instance: "web-01", job: "node" },
          annotations: { description: "CPU usage is above 90%" },
          startsAt: new Date(Date.now() - 300_000).toISOString(),
          endsAt: "0001-01-01T00:00:00Z",
          generatorURL: "http://grafana/rule/1",
          fingerprint: "abc123",
          silenceURL: "http://grafana/silence/new",
          dashboardURL: "http://grafana/d/abc",
          panelURL: "",
          values: { B: 95.5 },
        },
      ],
      externalURL: "http://grafana",
      orgId: 1,
      title: "HighCPU",
      state: "Alerting",
      message: "",
      groupKey: "{}:{alertname=HighCPU}",
      truncatedAlerts: 0,
      receiver: "webhook",
      groupLabels: {},
      commonLabels: { alertname: "HighCPU" },
      commonAnnotations: {},
    });
    expect(result.content).toContain("FIRING");
    expect(result.content).toContain("HighCPU");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.some((b) => b.type === "alert")).toBe(true);
    expect(blocks.some((b) => b.type === "stat-delta")).toBe(true);
    expect(blocks.some((b) => b.type === "section")).toBe(true);
    expect(blocks.some((b) => b.type === "badge-group")).toBe(true);
    expect(blocks.some((b) => b.type === "actions")).toBe(true);
    // Check stat-delta block
    const statBlock = blocks.find((b) => b.type === "stat-delta") as Record<
      string,
      unknown
    >;
    expect(statBlock.title).toBe("Current Values");
    const stats = statBlock.stats as Array<Record<string, unknown>>;
    expect(stats[0]!.label).toBe("B");
    expect(stats[0]!.value).toBe(95.5);
    expect(stats[0]!.delta).toBe(0);
  });

  it("formats all-resolved unified alerts", () => {
    const result = format({
      version: "1",
      status: "resolved",
      alerts: [
        {
          status: "resolved",
          labels: { alertname: "HighCPU" },
          annotations: {},
          startsAt: "2024-01-01T00:00:00Z",
          endsAt: "2024-01-01T01:00:00Z",
          generatorURL: "",
          fingerprint: "abc",
          silenceURL: "",
          dashboardURL: "",
          panelURL: "",
          values: {},
        },
      ],
      externalURL: "http://grafana",
      orgId: 1,
      title: "HighCPU",
      state: "Normal",
      message: "",
      groupKey: "{}:{alertname=HighCPU}",
      truncatedAlerts: 0,
      receiver: "webhook",
      groupLabels: {},
      commonLabels: { alertname: "HighCPU" },
      commonAnnotations: {},
    });
    expect(result.content).toContain("RESOLVED");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const alertBlock = blocks.find((b) => b.type === "alert") as Record<
      string,
      unknown
    >;
    expect(alertBlock.severity).toBe("success");
    expect(alertBlock.text).toContain("resolved");
  });

  it("uses accordion for 2-5 unified alerts", () => {
    const makeAlert = (i: number, status: "firing" | "resolved") => ({
      status,
      labels: { alertname: `Alert${i}`, instance: `web-0${i}` },
      annotations: { description: `Alert ${i} description` },
      startsAt: new Date(Date.now() - 600_000).toISOString(),
      endsAt:
        status === "resolved"
          ? new Date().toISOString()
          : "0001-01-01T00:00:00Z",
      generatorURL: `http://grafana/rule/${i}`,
      fingerprint: `fp${i}`,
      silenceURL: `http://grafana/silence/${i}`,
      dashboardURL: "",
      panelURL: "",
      values: { B: i * 10 },
    });
    const result = format({
      version: "1",
      status: "firing",
      alerts: [
        makeAlert(1, "firing"),
        makeAlert(2, "resolved"),
        makeAlert(3, "firing"),
      ],
      externalURL: "http://grafana",
      orgId: 1,
      title: "Multiple Alerts",
      state: "Alerting",
      message: "",
      groupKey: "test",
      truncatedAlerts: 0,
      receiver: "webhook",
      groupLabels: {},
      commonLabels: { team: "infra" },
      commonAnnotations: {},
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.some((b) => b.type === "accordion")).toBe(true);
    const accordion = blocks.find((b) => b.type === "accordion") as Record<
      string,
      unknown
    >;
    const sections = accordion.sections as Array<Record<string, unknown>>;
    expect(sections.length).toBe(3);
    // First firing alert should be defaultOpen
    expect(sections[0]!.defaultOpen).toBe(true);
    // Resolved alert should not be defaultOpen
    expect(sections[1]!.defaultOpen).toBe(false);
  });

  it("uses table for 6+ unified alerts", () => {
    const makeAlert = (i: number) => ({
      status: "firing" as const,
      labels: { alertname: `Alert${i}`, instance: `web-0${i}` },
      annotations: {},
      startsAt: new Date(Date.now() - 600_000).toISOString(),
      endsAt: "0001-01-01T00:00:00Z",
      generatorURL: "",
      fingerprint: `fp${i}`,
      silenceURL: "",
      dashboardURL: "",
      panelURL: "",
      values: {},
    });
    const result = format({
      version: "1",
      status: "firing",
      alerts: Array.from({ length: 8 }, (_, i) => makeAlert(i)),
      externalURL: "http://grafana",
      orgId: 1,
      title: "Many Alerts",
      state: "Alerting",
      message: "",
      groupKey: "test",
      truncatedAlerts: 0,
      receiver: "webhook",
      groupLabels: {},
      commonLabels: {},
      commonAnnotations: {},
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.some((b) => b.type === "table")).toBe(true);
    expect(blocks.some((b) => b.type === "accordion")).toBe(false);
  });

  it("caps unified alerts to 50", () => {
    const makeAlert = (i: number) => ({
      status: "firing" as const,
      labels: { alertname: `Alert${i}`, instance: `web-${i}` },
      annotations: {},
      startsAt: new Date().toISOString(),
      endsAt: "0001-01-01T00:00:00Z",
      generatorURL: "",
      fingerprint: `fp${i}`,
      silenceURL: "",
      dashboardURL: "",
      panelURL: "",
      values: {},
    });
    const result = format({
      version: "1",
      status: "firing",
      alerts: Array.from({ length: 60 }, (_, i) => makeAlert(i)),
      externalURL: "",
      orgId: 1,
      title: "Lots",
      state: "Alerting",
      message: "",
      groupKey: "test",
      truncatedAlerts: 10,
      receiver: "webhook",
      groupLabels: {},
      commonLabels: {},
      commonAnnotations: {},
    });
    // Should not throw; table rows should be capped at MAX_TABLE_ROWS (10)
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const table = blocks.find((b) => b.type === "table") as {
      rows: string[][];
    };
    expect(table.rows.length).toBeLessThanOrEqual(10);
  });

  it("throws on invalid unified payload with non-array alerts", () => {
    expect(() =>
      format({
        alerts: "not-an-array",
        version: "1",
        status: "firing",
      }),
    ).toThrow("alerts must be an array");
  });

  it("uses container with grafana accent color", () => {
    const result = format({
      title: "Test",
      ruleName: "Test",
      ruleUrl: "",
      state: "alerting",
      message: "test",
    });
    const container = (
      result.components as { container: Record<string, unknown> }
    ).container;
    expect(container.accentColor).toBe("#ff6600");
  });

  it("sets correct container variant for legacy states", () => {
    const stateVariantMap: Record<string, string> = {
      alerting: "error",
      ok: "success",
      no_data: "warning",
      paused: "info",
    };
    for (const [state, expectedVariant] of Object.entries(stateVariantMap)) {
      const result = format({
        title: "Test",
        ruleName: "Test",
        state,
        message: "test",
      });
      const container = (
        result.components as { container: Record<string, unknown> }
      ).container;
      expect(container.variant).toBe(expectedVariant);
    }
  });

  it("uses gf- prefix for block IDs", () => {
    const result = format({
      title: "Test",
      ruleName: "Test",
      ruleUrl: "http://grafana/rule/1",
      state: "alerting",
      message: "test",
      evalMatches: [{ metric: "cpu", value: 99 }],
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    for (const block of blocks) {
      expect(String(block.id)).toMatch(/^gf-/);
    }
  });
});

describe("github formatter", () => {
  const format = getFormatter("github")!;

  // --- ping ---

  it("formats a ping event", () => {
    const result = format(
      {
        zen: "Anything worth doing is worth over-doing.",
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "ping" } },
    );
    expect(result.content).toContain("Webhook connected");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.type).toBe("alert");
    expect(blocks[0]!.severity).toBe("info");
    expect(blocks[0]!.title).toBe("Webhook Connected");
  });

  // --- push ---

  it("formats a push event with commits", () => {
    const result = format(
      {
        ref: "refs/heads/main",
        forced: false,
        compare: "https://github.com/org/repo/compare/abc...def",
        pusher: { name: "alice" },
        commits: [
          {
            id: "abc1234567890",
            message: "Fix login bug",
            author: { name: "alice" },
          },
          {
            id: "def5678901234",
            message: "Add tests",
            author: { name: "bob" },
          },
        ],
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "push" } },
    );
    expect(result.content).toContain("[org/repo]");
    expect(result.content).toContain("alice pushed 2 commit(s) to main");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.type).toBe("card");
    expect(blocks[0]!.title).toBe("Push to main");
    // Table block
    const table = blocks.find((b) => b.type === "table");
    expect(table).toBeDefined();
    expect((table as { rows: string[][] }).rows.length).toBe(2);
    // Badge group
    const badges = blocks.find((b) => b.type === "badge-group");
    expect(badges).toBeDefined();
  });

  it("formats a force push with warning variant", () => {
    const result = format(
      {
        ref: "refs/heads/feature",
        forced: true,
        compare: "",
        pusher: { name: "alice" },
        commits: [],
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "push" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("warning");
  });

  it("truncates commits beyond 10", () => {
    const commits = Array.from({ length: 15 }, (_, i) => ({
      id: `sha${i}00000000000`,
      message: `Commit ${i}`,
      author: { name: "alice" },
    }));
    const result = format(
      {
        ref: "refs/heads/main",
        forced: false,
        compare: "",
        pusher: { name: "alice" },
        commits,
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "push" } },
    );
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const table = blocks.find((b) => b.type === "table") as {
      rows: string[][];
    };
    expect(table.rows.length).toBe(10);
    const overflow = blocks.find((b) => b.type === "text");
    expect(overflow).toBeDefined();
    expect((overflow as { text: string }).text).toContain("5 more");
  });

  // --- pull_request ---

  it("formats a pull_request opened event", () => {
    const result = format(
      {
        action: "opened",
        sender: { login: "alice" },
        pull_request: {
          number: 42,
          title: "Add OAuth2 support",
          html_url: "https://github.com/org/repo/pull/42",
          body: "Implements OAuth2 PKCE flow",
          merged: false,
          base: { ref: "main" },
          head: { ref: "feature/oauth2" },
          changed_files: 12,
          additions: 142,
          deletions: 38,
          labels: [{ name: "enhancement", color: "a2eeef" }],
          requested_reviewers: [{ login: "bob" }],
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "pull_request" } },
    );
    expect(result.content).toContain("opened PR #42");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("info");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title).toContain("PR #42:");
    // Footer has link button with url
    const card = blocks[0] as { footerActions: Array<{ url: string }> };
    expect(card.footerActions[0]!.url).toContain("github.com");
  });

  it("formats a merged PR (action:closed + merged:true)", () => {
    const result = format(
      {
        action: "closed",
        sender: { login: "alice" },
        pull_request: {
          number: 42,
          title: "Add OAuth2",
          html_url: "",
          body: "",
          merged: true,
          base: { ref: "main" },
          head: { ref: "feature" },
          changed_files: 5,
          additions: 100,
          deletions: 20,
          labels: [],
          requested_reviewers: [],
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "pull_request" } },
    );
    expect(result.content).toContain("merged");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("Merged");
  });

  it("formats a closed (not merged) PR with warning variant", () => {
    const result = format(
      {
        action: "closed",
        sender: { login: "alice" },
        pull_request: {
          number: 42,
          title: "Draft PR",
          html_url: "",
          body: "",
          merged: false,
          base: { ref: "main" },
          head: { ref: "feature" },
          changed_files: 0,
          additions: 0,
          deletions: 0,
          labels: [],
          requested_reviewers: [],
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "pull_request" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("warning");
  });

  it("caps PR labels to 20 badges", () => {
    const labels = Array.from({ length: 25 }, (_, i) => ({
      name: `label-${i}`,
      color: "aabbcc",
    }));
    const result = format(
      {
        action: "opened",
        sender: { login: "alice" },
        pull_request: {
          number: 1,
          title: "Test",
          html_url: "",
          body: "",
          merged: false,
          base: { ref: "main" },
          head: { ref: "feature" },
          changed_files: 0,
          additions: 0,
          deletions: 0,
          labels,
          requested_reviewers: [],
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "pull_request" } },
    );
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const badgeGroup = blocks.find((b) => b.type === "badge-group") as {
      badges: unknown[];
    };
    expect(badgeGroup.badges.length).toBeLessThanOrEqual(20);
  });

  // --- issues ---

  it("formats an issues opened event", () => {
    const result = format(
      {
        action: "opened",
        sender: { login: "alice" },
        issue: {
          number: 99,
          title: "Login crashes on Safari",
          html_url: "https://github.com/org/repo/issues/99",
          body: "When clicking login on Safari 17.2...",
          labels: [{ name: "bug", color: "d73a4a" }],
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "issues" } },
    );
    expect(result.content).toContain("Issue #99");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("info");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks.find((b) => b.type === "badge-group")).toBeDefined();
  });

  it("formats an issues closed event with success variant", () => {
    const result = format(
      {
        action: "closed",
        sender: { login: "alice" },
        issue: { number: 99, title: "Bug", html_url: "", body: "", labels: [] },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "issues" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  // --- issue_comment ---

  it("formats an issue_comment event", () => {
    const result = format(
      {
        action: "created",
        comment: {
          body: "I can reproduce this on Safari 17.2",
          html_url: "https://github.com/org/repo/issues/99#comment-1",
          user: { login: "bob" },
        },
        issue: { number: 99, title: "Safari crash", pull_request: undefined },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "issue_comment" } },
    );
    expect(result.content).toContain("bob commented");
    expect(result.content).toContain("#99");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("Comment on #99");
  });

  it("detects PR comment via issue.pull_request", () => {
    const result = format(
      {
        action: "created",
        comment: { body: "LGTM", html_url: "", user: { login: "bob" } },
        issue: {
          number: 42,
          title: "Add feature",
          pull_request: { url: "..." },
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "issue_comment" } },
    );
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("Comment on PR");
  });

  // --- workflow_run ---

  it("formats a workflow_run success", () => {
    const result = format(
      {
        action: "completed",
        workflow_run: {
          name: "Build & Test",
          conclusion: "success",
          status: "completed",
          run_number: 147,
          head_branch: "main",
          head_sha: "abc1234567890",
          html_url: "https://github.com/org/repo/actions/runs/123",
          actor: { login: "alice" },
          run_started_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:03:42Z",
          run_attempt: 1,
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "workflow_run" } },
    );
    expect(result.content).toContain("CI success");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.type).toBe("alert");
    expect(blocks[0]!.severity).toBe("success");
    expect(blocks[0]!.title).toBe("CI Passed");
  });

  it("formats a workflow_run failure with error variant", () => {
    const result = format(
      {
        action: "completed",
        workflow_run: {
          name: "CI",
          conclusion: "failure",
          status: "completed",
          run_number: 148,
          head_branch: "feature",
          head_sha: "def456",
          html_url: "",
          actor: { login: "alice" },
          run_started_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:01:12Z",
          run_attempt: 1,
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "workflow_run" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("error");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title).toBe("CI Failed");
  });

  it("formats a workflow_run cancelled with warning variant", () => {
    const result = format(
      {
        action: "completed",
        workflow_run: {
          name: "CI",
          conclusion: "cancelled",
          status: "completed",
          run_number: 149,
          head_branch: "main",
          head_sha: "ghi789",
          html_url: "",
          actor: { login: "alice" },
          run_started_at: "",
          updated_at: "",
          run_attempt: 1,
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "workflow_run" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("warning");
  });

  // --- release ---

  it("formats a release published event", () => {
    const result = format(
      {
        action: "published",
        release: {
          tag_name: "v2.4.0",
          name: "OAuth2 & Performance",
          body: "### What's Changed\n- Added OAuth2",
          html_url: "https://github.com/org/repo/releases/v2.4.0",
          prerelease: false,
          author: { login: "alice" },
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "release" } },
    );
    expect(result.content).toContain("release v2.4.0");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  it("formats a pre-release with warning variant", () => {
    const result = format(
      {
        action: "published",
        release: {
          tag_name: "v3.0.0-beta.1",
          name: "Beta",
          body: "",
          html_url: "",
          prerelease: true,
          author: { login: "alice" },
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "release" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("warning");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const badgeGroup = blocks.find((b) => b.type === "badge-group") as {
      badges: Array<{ label: string }>;
    };
    expect(badgeGroup.badges.some((b) => b.label === "pre-release")).toBe(true);
  });

  // --- deployment_status ---

  it("formats a deployment_status success", () => {
    const result = format(
      {
        deployment_status: {
          state: "success",
          environment: "production",
          target_url: "https://app.example.com",
        },
        deployment: {
          ref: "main",
          sha: "abc1234567890",
          creator: { login: "alice" },
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "deployment_status" } },
    );
    expect(result.content).toContain("Deployment Succeeded");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  it("formats a deployment_status failure with error variant", () => {
    const result = format(
      {
        deployment_status: {
          state: "failure",
          environment: "staging",
          target_url: "",
        },
        deployment: {
          ref: "feature",
          sha: "def456",
          creator: { login: "bob" },
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "deployment_status" } },
    );
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("error");
  });

  // --- edge cases ---

  it("falls back to unknown event for unrecognized event type", () => {
    const result = format(
      { repository: { full_name: "org/repo" } },
      { headers: { "x-github-event": "star" } },
    );
    expect(result.content).toContain("star");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.type).toBe("alert");
    expect(blocks[0]!.severity).toBe("info");
  });

  it("detects event type from body when header missing", () => {
    const result = format({
      commits: [{ id: "abc123", message: "test", author: { name: "alice" } }],
      ref: "refs/heads/main",
      forced: false,
      compare: "",
      pusher: { name: "alice" },
      repository: { full_name: "org/repo" },
    });
    expect(result.content).toContain("pushed");
  });

  it("handles missing optional fields gracefully", () => {
    const result = format(
      {
        action: "opened",
        pull_request: { number: 1, title: "Test" },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "pull_request" } },
    );
    expect(result.content).toBeDefined();
    expect(result.components).toBeDefined();
  });

  it("throws on null payload", () => {
    expect(() => format(null)).toThrow("non-null object");
  });

  it("throws on non-object payload", () => {
    expect(() => format("string")).toThrow("non-null object");
  });

  it("truncates long PR body", () => {
    const longBody = "x".repeat(1000);
    const result = format(
      {
        action: "opened",
        sender: { login: "alice" },
        pull_request: {
          number: 1,
          title: "Test",
          html_url: "",
          body: longBody,
          merged: false,
          base: { ref: "main" },
          head: { ref: "feature" },
          changed_files: 0,
          additions: 0,
          deletions: 0,
          labels: [],
          requested_reviewers: [],
        },
        repository: { full_name: "org/repo" },
      },
      { headers: { "x-github-event": "pull_request" } },
    );
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const card = blocks[0] as { body: string };
    // Body should be truncated (includes username prefix so slightly longer than MAX_BODY)
    expect(card.body.length).toBeLessThan(1000);
  });
});

describe("gitlab formatter", () => {
  const format = getFormatter("gitlab")!;

  // --- push ---

  it("formats a push event with commits", () => {
    const result = format(
      {
        object_kind: "push",
        ref: "refs/heads/main",
        before: "aaa000",
        after: "bbb111",
        user_name: "alice",
        total_commits_count: 2,
        commits: [
          {
            id: "abc1234567890",
            message: "Fix bug",
            author: { name: "alice" },
          },
          {
            id: "def5678901234",
            message: "Add tests",
            author: { name: "bob" },
          },
        ],
        project: {
          path_with_namespace: "group/repo",
          web_url: "https://gitlab.com/group/repo",
        },
      },
      { headers: { "x-gitlab-event": "Push Hook" } },
    );
    expect(result.content).toContain("[group/repo]");
    expect(result.content).toContain("alice pushed 2 commit(s) to main");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.type).toBe("card");
    const table = blocks.find((b) => b.type === "table");
    expect(table).toBeDefined();
    const container = (
      result.components as { container: { accentColor: string } }
    ).container;
    expect(container.accentColor).toBe("#fc6d26");
  });

  // --- merge_request ---

  it("formats a merge_request open event", () => {
    const result = format({
      object_kind: "merge_request",
      object_attributes: {
        action: "open",
        iid: 42,
        title: "Add OAuth2 support",
        description: "Implements PKCE flow",
        url: "https://gitlab.com/group/repo/-/merge_requests/42",
        source_branch: "feature/oauth2",
        target_branch: "main",
      },
      user: { name: "alice" },
      labels: [{ title: "enhancement", color: "#a2eeef" }],
      assignees: [{ name: "bob", username: "bob" }],
      reviewers: [{ name: "carol", username: "carol" }],
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("opened MR !42");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("info");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("MR !42:");
    // Verify section with branches
    const section = blocks.find((b) => b.type === "section");
    expect(section).toBeDefined();
  });

  it("formats a merge_request merge event with success variant", () => {
    const result = format({
      object_kind: "merge_request",
      object_attributes: {
        action: "merge",
        iid: 42,
        title: "Add OAuth2",
        url: "",
        source_branch: "feature",
        target_branch: "main",
      },
      user: { name: "alice" },
      labels: [],
      assignees: [],
      reviewers: [],
      project: { path_with_namespace: "group/repo" },
    });
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  it("formats a merge_request approved event", () => {
    const result = format({
      object_kind: "merge_request",
      object_attributes: {
        action: "approved",
        iid: 42,
        title: "Add OAuth2",
        url: "",
        source_branch: "feature",
        target_branch: "main",
      },
      user: { name: "bob" },
      labels: [],
      assignees: [],
      reviewers: [],
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("approved");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("Approved");
  });

  // --- issue ---

  it("formats an issue opened event", () => {
    const result = format({
      object_kind: "issue",
      object_attributes: {
        action: "open",
        iid: 99,
        title: "Safari crash",
        description: "Crashes on Safari 17",
        url: "https://gitlab.com/group/repo/-/issues/99",
      },
      user: { name: "alice" },
      labels: [{ title: "bug", color: "#d73a4a" }],
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("Issue #99");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("info");
  });

  it("formats an issue closed event with success variant", () => {
    const result = format({
      object_kind: "issue",
      object_attributes: {
        action: "close",
        iid: 99,
        title: "Bug",
        url: "",
      },
      user: { name: "alice" },
      labels: [],
      project: { path_with_namespace: "group/repo" },
    });
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  // --- note ---

  it("formats a note on a merge request", () => {
    const result = format({
      object_kind: "note",
      object_attributes: {
        noteable_type: "MergeRequest",
        note: "LGTM, just one minor suggestion",
        url: "https://gitlab.com/group/repo/-/merge_requests/42#note_1",
      },
      merge_request: { iid: 42, title: "Add OAuth2" },
      user: { name: "bob" },
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("bob commented on MR !42");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("Comment on MR !42");
  });

  it("formats a note on an issue", () => {
    const result = format({
      object_kind: "note",
      object_attributes: {
        noteable_type: "Issue",
        note: "Can reproduce this",
        url: "",
      },
      issue: { iid: 99, title: "Safari crash" },
      user: { name: "bob" },
      project: { path_with_namespace: "group/repo" },
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("Comment on Issue #99");
  });

  it("formats a note on a commit", () => {
    const result = format({
      object_kind: "note",
      object_attributes: {
        noteable_type: "Commit",
        note: "Why this change?",
        url: "",
      },
      commit: { id: "abc1234567890" },
      user: { name: "bob" },
      project: { path_with_namespace: "group/repo" },
    });
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.title as string).toContain("commit abc1234");
  });

  // --- pipeline ---

  it("formats a pipeline success with StepperBlock", () => {
    const result = format({
      object_kind: "pipeline",
      object_attributes: {
        id: 1234,
        status: "success",
        ref: "main",
        sha: "abc1234567890",
        duration: 222,
        source: "push",
      },
      builds: [
        { stage: "build", status: "success", duration: 45 },
        { stage: "test", status: "success", duration: 130 },
        { stage: "deploy", status: "success", duration: 65 },
      ],
      user: { name: "alice" },
      project: {
        path_with_namespace: "group/repo",
        web_url: "https://gitlab.com/group/repo",
      },
    });
    expect(result.content).toContain("Pipeline #1234 passed");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    // AlertBlock
    expect(blocks[0]!.type).toBe("alert");
    expect(blocks[0]!.severity).toBe("success");
    // StepperBlock
    const stepper = blocks.find((b) => b.type === "stepper") as {
      steps: Array<{ label: string; status: string }>;
    };
    expect(stepper).toBeDefined();
    expect(stepper.steps.length).toBe(3);
    expect(stepper.steps[0]!.label).toBe("build");
    expect(stepper.steps[0]!.status).toBe("completed");
  });

  it("formats a pipeline failure with error step", () => {
    const result = format({
      object_kind: "pipeline",
      object_attributes: {
        id: 1235,
        status: "failed",
        ref: "main",
        sha: "def456",
        duration: 175,
        source: "push",
      },
      builds: [
        { stage: "build", status: "success", duration: 45 },
        { stage: "test", status: "failed", duration: 130 },
        { stage: "deploy", status: "pending", duration: null },
      ],
      user: { name: "alice" },
      project: {
        path_with_namespace: "group/repo",
        web_url: "https://gitlab.com/group/repo",
      },
    });
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("error");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    const stepper = blocks.find((b) => b.type === "stepper") as {
      steps: Array<{ label: string; status: string }>;
    };
    expect(stepper.steps[1]!.status).toBe("error");
    expect(stepper.steps[2]!.status).toBe("pending");
  });

  // --- release ---

  it("formats a release event", () => {
    const result = format({
      object_kind: "release",
      tag: "v2.4.0",
      name: "OAuth2 Release",
      description: "Added OAuth2 support",
      url: "https://gitlab.com/group/repo/-/releases/v2.4.0",
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("Release v2.4.0");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  // --- deployment ---

  it("formats a deployment success", () => {
    const result = format({
      object_kind: "deployment",
      status: "success",
      environment: "production",
      sha: "abc1234567890",
      user: { name: "alice" },
      deployable_url: "https://gitlab.com/group/repo/-/jobs/456",
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("Deployment to production succeeded");
    const container = (result.components as { container: { variant: string } })
      .container;
    expect(container.variant).toBe("success");
  });

  // --- edge cases ---

  it("falls back for unknown object_kind", () => {
    const result = format({
      object_kind: "wiki_page",
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toContain("wiki_page");
    const blocks = (
      result.components as { blocks: Array<Record<string, unknown>> }
    ).blocks;
    expect(blocks[0]!.type).toBe("alert");
  });

  it("uses x-gitlab-event header when object_kind missing", () => {
    const result = format(
      {
        ref: "refs/heads/main",
        before: "aaa",
        after: "bbb",
        user_name: "alice",
        total_commits_count: 1,
        commits: [{ id: "abc123", message: "test", author: { name: "alice" } }],
        project: {
          path_with_namespace: "group/repo",
          web_url: "https://gitlab.com/group/repo",
        },
      },
      { headers: { "x-gitlab-event": "Push Hook" } },
    );
    expect(result.content).toContain("pushed");
  });

  it("handles missing object_attributes gracefully", () => {
    const result = format({
      object_kind: "merge_request",
      user: { name: "alice" },
      labels: [],
      assignees: [],
      reviewers: [],
      project: { path_with_namespace: "group/repo" },
    });
    expect(result.content).toBeDefined();
    expect(result.components).toBeDefined();
  });

  it("throws on null payload", () => {
    expect(() => format(null)).toThrow("non-null object");
  });

  it("throws on non-object payload", () => {
    expect(() => format(42)).toThrow("non-null object");
  });
});

describe("formatter registry", () => {
  it("returns undefined for unknown type", () => {
    expect(getFormatter("nonexistent")).toBeUndefined();
  });

  it("has all five built-in formatters registered", () => {
    expect(getFormatter("generic")).toBeDefined();
    expect(getFormatter("alertmanager")).toBeDefined();
    expect(getFormatter("grafana")).toBeDefined();
    expect(getFormatter("github")).toBeDefined();
    expect(getFormatter("gitlab")).toBeDefined();
  });
});
