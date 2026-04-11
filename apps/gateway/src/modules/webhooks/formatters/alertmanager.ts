// F057: Alertmanager webhook formatter
// Transforms Prometheus Alertmanager payloads into messages with components

import type { WebhookFormatterResult } from "@commune/types";

interface AlertmanagerAlert {
  status: "firing" | "resolved";
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt: string;
  generatorURL: string;
}

interface AlertmanagerPayload {
  version: string;
  groupKey: string;
  status: "firing" | "resolved";
  alerts: AlertmanagerAlert[];
}

function mapAlertSeverity(
  status: string,
): "error" | "warning" | "success" | "info" {
  switch (status) {
    case "firing":
      return "error";
    case "resolved":
      return "success";
    default:
      return "warning";
  }
}

export function formatAlertmanager(payload: unknown): WebhookFormatterResult {
  const data = payload as AlertmanagerPayload;

  if (!data.alerts || !Array.isArray(data.alerts)) {
    throw new Error("Invalid Alertmanager payload: missing alerts array");
  }

  // Cap alerts to prevent GenUI block explosion (WHOOK-003)
  const MAX_ALERTS = 50;
  const alerts = data.alerts.slice(0, MAX_ALERTS);
  const truncated = data.alerts.length > MAX_ALERTS;

  const firingCount = data.alerts.filter((a) => a.status === "firing").length;
  const resolvedCount = data.alerts.filter(
    (a) => a.status === "resolved",
  ).length;

  const statusIcon = data.status === "firing" ? "\uD83D\uDD25" : "\u2705";
  const statusText = data.status.toUpperCase();

  let summary = `${statusIcon} ${statusText}: ${data.alerts.length} alert(s)`;
  if (firingCount > 0 && resolvedCount > 0) {
    summary += ` (${firingCount} firing, ${resolvedCount} resolved)`;
  }
  if (truncated) {
    summary += ` (showing first ${MAX_ALERTS} of ${data.alerts.length})`;
  }

  const blocks: Array<Record<string, unknown>> = [];

  for (const alert of alerts) {
    const severity = mapAlertSeverity(alert.status);
    // Truncate externally-sourced strings to prevent payload inflation (WHOOK-004)
    const alertName = (alert.labels.alertname || "Unknown Alert").slice(0, 128);
    const instance = (alert.labels.instance || "").slice(0, 256);
    const description = (
      alert.annotations.description ||
      alert.annotations.summary ||
      alert.annotations.message ||
      ""
    ).slice(0, 1024);

    // AlertBlock for each alert (uses `text` field per GenUI spec)
    const alertText =
      description || `${alertName}${instance ? ` on ${instance}` : ""}`;
    blocks.push({
      type: "alert",
      id: `alert-${blocks.length}`,
      severity,
      title: `${alert.status.toUpperCase()}: ${alertName}`,
      text: alertText,
    });

    // SectionBlock with key details (fields is string[])
    const fields: string[] = [];
    if (instance) fields.push(`**Instance:** ${instance}`);
    if (alert.startsAt)
      fields.push(`**Started:** ${new Date(alert.startsAt).toISOString()}`);
    if (alert.status === "resolved" && alert.endsAt)
      fields.push(`**Ended:** ${new Date(alert.endsAt).toISOString()}`);

    if (fields.length > 0) {
      blocks.push({
        type: "section",
        id: `section-${blocks.length}`,
        fields,
      });
    }

    // BadgeGroupBlock for labels (type is "badge-group", badges use `label` + `color`)
    const labelEntries = Object.entries(alert.labels)
      .filter(([key]) => key !== "alertname")
      .slice(0, 20); // Cap to GenUI max badges
    if (labelEntries.length > 0) {
      blocks.push({
        type: "badge-group",
        id: `badges-${blocks.length}`,
        badges: labelEntries.map(([key, value]) => ({
          label: `${key.slice(0, 64)}: ${value.slice(0, 128)}`,
          color: alert.status === "firing" ? "#ef4444" : "#22c55e",
        })),
      });
    }
  }

  return {
    content: summary,
    components:
      blocks.length > 0
        ? {
            version: 1,
            blocks,
          }
        : undefined,
  };
}
