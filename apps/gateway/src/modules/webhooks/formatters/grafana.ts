// F057: Grafana webhook formatter
// Transforms Grafana alerting webhook payloads into messages with components

import type { WebhookFormatterResult } from "@commune/types";

interface GrafanaEvalMatch {
  metric: string;
  value: number;
}

interface GrafanaPayload {
  title: string;
  ruleId: number;
  ruleName: string;
  ruleUrl: string;
  state: "alerting" | "ok" | "no_data" | "paused";
  message: string;
  evalMatches: GrafanaEvalMatch[];
}

function mapGrafanaSeverity(
  state: string,
): "error" | "warning" | "success" | "info" {
  switch (state) {
    case "alerting":
      return "error";
    case "ok":
      return "success";
    case "no_data":
      return "warning";
    case "paused":
      return "info";
    default:
      return "warning";
  }
}

export function formatGrafana(payload: unknown): WebhookFormatterResult {
  const data = payload as GrafanaPayload;

  if (!data.title && !data.ruleName) {
    throw new Error("Invalid Grafana payload: missing title or ruleName");
  }

  const title = data.title || data.ruleName || "Grafana Alert";
  const ruleUrl = data.ruleUrl || "";

  const content = ruleUrl ? `**${title}**\n${ruleUrl}` : `**${title}**`;

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock (uses `text` field per GenUI spec)
  blocks.push({
    type: "alert",
    id: "grafana-alert",
    severity: mapGrafanaSeverity(data.state),
    title: `${data.state?.toUpperCase() || "UNKNOWN"}: ${data.ruleName || title}`,
    text: data.message || `Grafana alert: ${title}`,
  });

  // CardBlock with rule details
  const bodyParts: string[] = [];
  if (data.ruleName) bodyParts.push(`**Rule:** ${data.ruleName}`);
  if (data.ruleId) bodyParts.push(`**Rule ID:** ${data.ruleId}`);
  if (data.state) bodyParts.push(`**State:** ${data.state}`);
  if (ruleUrl) bodyParts.push(`**URL:** ${ruleUrl}`);

  if (bodyParts.length > 0) {
    blocks.push({
      type: "card",
      id: "grafana-card",
      title: "Alert Details",
      body: bodyParts.join("\n"),
    });
  }

  // TableBlock for evalMatches (uses `headers: string[]` and `rows: string[][]`)
  // Cap to 100 entries to prevent block explosion (WHOOK-003)
  if (data.evalMatches && data.evalMatches.length > 0) {
    const matches = data.evalMatches.slice(0, 100);
    blocks.push({
      type: "table",
      id: "grafana-metrics",
      headers: ["Metric", "Value"],
      rows: matches.map((match) => [
        String(match.metric).slice(0, 256),
        String(match.value),
      ]),
    });
  }

  return {
    content,
    components:
      blocks.length > 0
        ? {
            version: 1,
            blocks,
          }
        : undefined,
  };
}
