// F057: Alertmanager webhook formatter
// Transforms Prometheus Alertmanager payloads into adaptive GenUI messages.
// Layout adapts to alert count: detailed (1), accordion (2-5), table (6+).

import type { WebhookFormatterResult } from "@commune/types";
import {
  truncate,
  linkButton,
  formatRelativeTime,
  buildLabelBadgesFromMap,
  MAX_DESCRIPTION,
  MAX_TITLE,
  MAX_TABLE_ROWS,
  MAX_ACCORDION_SECTIONS,
} from "./vcs-utils";

const AM_ACCENT = "#e6522c"; // Prometheus orange
const MAX_ALERTS = 50;

// ---------------------------------------------------------------------------
// Payload interfaces
// ---------------------------------------------------------------------------

interface AlertmanagerAlert {
  status: "firing" | "resolved";
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt: string;
  generatorURL: string;
  fingerprint: string;
}

interface AlertmanagerPayload {
  version: string;
  groupKey: string;
  truncatedAlerts: number;
  status: "firing" | "resolved";
  receiver: string;
  groupLabels: Record<string, string>;
  commonLabels: Record<string, string>;
  commonAnnotations: Record<string, string>;
  externalURL: string;
  alerts: AlertmanagerAlert[];
}

// ---------------------------------------------------------------------------
// Container variant mapping
// ---------------------------------------------------------------------------

type ContainerVariant = "default" | "info" | "warning" | "success" | "error";

function containerVariant(status: string): ContainerVariant {
  return status === "resolved" ? "success" : "error";
}

function alertSeverity(status: string): "error" | "success" | "warning" {
  return status === "resolved" ? "success" : "error";
}

// ---------------------------------------------------------------------------
// Alert detail helper
// ---------------------------------------------------------------------------

interface AlertDetail {
  name: string;
  instance: string;
  severity: string;
  description: string;
  startedAgo: string;
  endedAgo: string;
  generatorURL: string;
}

function alertDetail(alert: AlertmanagerAlert): AlertDetail {
  return {
    name: alert.labels.alertname || "Unknown Alert",
    instance: alert.labels.instance || "",
    severity: alert.labels.severity || "",
    description: truncate(
      alert.annotations.description ||
        alert.annotations.summary ||
        alert.annotations.message ||
        "",
      MAX_DESCRIPTION,
    ),
    startedAgo: formatRelativeTime(alert.startsAt),
    endedAgo: formatRelativeTime(alert.endsAt),
    generatorURL: alert.generatorURL || "",
  };
}

// ---------------------------------------------------------------------------
// Wrap helper (consistent with github.ts pattern)
// ---------------------------------------------------------------------------

function wrap(
  blocks: Array<Record<string, unknown>>,
  content: string,
  variant: ContainerVariant,
): WebhookFormatterResult {
  return {
    content,
    components:
      blocks.length > 0
        ? {
            version: 1,
            container: { accentColor: AM_ACCENT, variant },
            blocks,
          }
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// Summary text builder
// ---------------------------------------------------------------------------

function buildSummary(
  data: AlertmanagerPayload,
  firingCount: number,
  resolvedCount: number,
  totalCount: number,
  truncated: boolean,
): string {
  const icon = data.status === "firing" ? "\uD83D\uDD25" : "\u2705";
  const statusText = data.status.toUpperCase();
  let summary = `${icon} ${statusText}: ${totalCount} alert(s)`;
  if (firingCount > 0 && resolvedCount > 0) {
    summary += ` \u2014 ${firingCount} firing, ${resolvedCount} resolved`;
  }
  if (truncated) {
    summary += ` (showing first ${MAX_ALERTS} of ${totalCount})`;
  }
  return summary;
}

// ---------------------------------------------------------------------------
// Actions block helpers
// ---------------------------------------------------------------------------

function buildActionsBlock(
  generatorURL?: string,
  externalURL?: string,
): Record<string, unknown> | null {
  const elements = [];
  if (generatorURL) {
    elements.push(linkButton("View in Prometheus", generatorURL, "primary"));
  }
  if (externalURL) {
    elements.push(linkButton("Alertmanager", externalURL, "secondary"));
  }
  if (elements.length === 0) return null;
  return { type: "actions", id: "am-actions", elements };
}

function buildExternalURLAction(
  externalURL: string,
): Record<string, unknown> | null {
  if (!externalURL) return null;
  return {
    type: "actions",
    id: "am-actions",
    elements: [linkButton("Alertmanager", externalURL, "secondary")],
  };
}

// ---------------------------------------------------------------------------
// Layout: All resolved (1-2 blocks)
// ---------------------------------------------------------------------------

function handleAllResolved(
  data: AlertmanagerPayload,
  totalCount: number,
): WebhookFormatterResult {
  const firstAlert = data.alerts[0];
  const detail = firstAlert ? alertDetail(firstAlert) : null;
  const alertName = detail?.name || data.groupKey || "alerts";

  const blocks: Array<Record<string, unknown>> = [
    {
      type: "alert",
      id: "am-resolved",
      severity: "success",
      title: `RESOLVED: ${truncate(alertName, MAX_TITLE)}`,
      text: `All ${totalCount} alert(s) resolved`,
    },
  ];

  const action = buildExternalURLAction(data.externalURL);
  if (action) blocks.push(action);

  const content = `\u2705 RESOLVED: ${totalCount} alert(s)`;
  return wrap(blocks, content, "success");
}

// ---------------------------------------------------------------------------
// Layout: Single alert — detailed view (4 blocks)
// ---------------------------------------------------------------------------

function handleSingleAlert(
  data: AlertmanagerPayload,
  alert: AlertmanagerAlert,
): WebhookFormatterResult {
  const detail = alertDetail(alert);

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "am-alert",
    severity: alertSeverity(alert.status),
    title: truncate(`${alert.status.toUpperCase()}: ${detail.name}`, MAX_TITLE),
    text:
      detail.description ||
      `${detail.name}${detail.instance ? ` on ${detail.instance}` : ""}`,
  });

  // SectionBlock — key fields
  const fields: string[] = [];
  if (detail.instance) fields.push(`**Instance:** ${detail.instance}`);
  if (detail.severity) fields.push(`**Severity:** ${detail.severity}`);
  if (detail.startedAgo) fields.push(`**Started:** ${detail.startedAgo}`);
  if (alert.labels.job) fields.push(`**Job:** ${alert.labels.job}`);

  if (fields.length > 0) {
    blocks.push({ type: "section", id: "am-fields", fields });
  }

  // BadgeGroupBlock — alert labels (excluding alertname)
  const badges = buildLabelBadgesFromMap(alert.labels, {
    excludeKeys: ["alertname"],
    color: AM_ACCENT,
  });
  if (badges.length > 0) {
    blocks.push({ type: "badge-group", id: "am-labels", badges });
  }

  // ActionsBlock
  const action = buildActionsBlock(detail.generatorURL, data.externalURL);
  if (action) blocks.push(action);

  const icon = alert.status === "firing" ? "\uD83D\uDD25" : "\u2705";
  const content = `${icon} ${alert.status.toUpperCase()}: ${detail.name}`;
  return wrap(blocks, content, containerVariant(alert.status));
}

// ---------------------------------------------------------------------------
// Layout: 2-5 alerts — accordion view (4 blocks)
// ---------------------------------------------------------------------------

function handleAccordionView(
  data: AlertmanagerPayload,
  alerts: AlertmanagerAlert[],
  firingCount: number,
  resolvedCount: number,
  truncated: boolean,
): WebhookFormatterResult {
  const totalCount = data.alerts.length;
  const content = buildSummary(
    data,
    firingCount,
    resolvedCount,
    totalCount,
    truncated,
  );

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock — summary
  blocks.push({
    type: "alert",
    id: "am-summary",
    severity: alertSeverity(data.status),
    title: truncate(
      `${data.status.toUpperCase()}: ${totalCount} alert(s)`,
      MAX_TITLE,
    ),
    text: `${firingCount} firing, ${resolvedCount} resolved`,
  });

  // BadgeGroupBlock — commonLabels
  const commonLabels = data.commonLabels ?? {};
  if (Object.keys(commonLabels).length > 0) {
    const badges = buildLabelBadgesFromMap(commonLabels, {
      color: AM_ACCENT,
    });
    if (badges.length > 0) {
      blocks.push({ type: "badge-group", id: "am-common-labels", badges });
    }
  }

  // AccordionBlock — one section per alert
  let firstFiringSeen = false;
  const sections = alerts.slice(0, MAX_ACCORDION_SECTIONS).map((alert) => {
    const detail = alertDetail(alert);
    const statusEmoji = alert.status === "firing" ? "\uD83D\uDD25" : "\u2705";
    const timeStr = detail.startedAgo || "unknown";

    // Markdown content for each section
    const lines: string[] = [];
    if (detail.description) lines.push(detail.description);
    lines.push("");
    if (detail.instance) lines.push(`**Instance:** ${detail.instance}`);
    if (alert.labels.job) lines.push(`**Job:** ${alert.labels.job}`);
    if (detail.startedAgo) lines.push(`**Started:** ${detail.startedAgo}`);
    if (alert.status === "resolved" && detail.endedAgo) {
      lines.push(`**Ended:** ${detail.endedAgo}`);
    }
    if (detail.generatorURL) {
      lines.push(`\n[View in Prometheus](${detail.generatorURL})`);
    }

    // defaultOpen: true only for the first firing alert
    let defaultOpen = false;
    if (alert.status === "firing" && !firstFiringSeen) {
      defaultOpen = true;
      firstFiringSeen = true;
    }

    return {
      title: `${statusEmoji} ${alert.status.toUpperCase()}: ${detail.instance || detail.name} \u2014 ${timeStr}`,
      content: lines.join("\n"),
      defaultOpen,
    };
  });

  blocks.push({ type: "accordion", id: "am-alerts", sections });

  // ActionsBlock
  const action = buildExternalURLAction(data.externalURL);
  if (action) blocks.push(action);

  return wrap(blocks, content, containerVariant(data.status));
}

// ---------------------------------------------------------------------------
// Layout: 6+ alerts — table view (4 blocks)
// ---------------------------------------------------------------------------

function handleTableView(
  data: AlertmanagerPayload,
  alerts: AlertmanagerAlert[],
  firingCount: number,
  resolvedCount: number,
  truncated: boolean,
): WebhookFormatterResult {
  const totalCount = data.alerts.length;
  const content = buildSummary(
    data,
    firingCount,
    resolvedCount,
    totalCount,
    truncated,
  );

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock — summary
  blocks.push({
    type: "alert",
    id: "am-summary",
    severity: alertSeverity(data.status),
    title: truncate(
      `${data.status.toUpperCase()}: ${totalCount} alert(s)`,
      MAX_TITLE,
    ),
    text: `${firingCount} firing, ${resolvedCount} resolved`,
  });

  // BadgeGroupBlock — commonLabels
  const commonLabels = data.commonLabels ?? {};
  if (Object.keys(commonLabels).length > 0) {
    const badges = buildLabelBadgesFromMap(commonLabels, {
      color: AM_ACCENT,
    });
    if (badges.length > 0) {
      blocks.push({ type: "badge-group", id: "am-common-labels", badges });
    }
  }

  // TableBlock
  const visible = alerts.slice(0, MAX_TABLE_ROWS);
  const overflow = alerts.length - MAX_TABLE_ROWS;

  const rows = visible.map((alert) => {
    const detail = alertDetail(alert);
    const statusEmoji = alert.status === "firing" ? "\uD83D\uDD25" : "\u2705";
    return [
      `${statusEmoji} ${alert.status}`,
      detail.instance || detail.name,
      detail.startedAgo || "unknown",
      truncate(detail.description || detail.name, 120),
    ];
  });

  if (overflow > 0) {
    rows.push([
      "",
      "",
      "",
      `... and ${overflow} more alert${overflow === 1 ? "" : "s"}`,
    ]);
  }

  blocks.push({
    type: "table",
    id: "am-table",
    headers: ["Status", "Instance", "Started", "Description"],
    rows,
  });

  // ActionsBlock
  const action = buildExternalURLAction(data.externalURL);
  if (action) blocks.push(action);

  return wrap(blocks, content, containerVariant(data.status));
}

// ---------------------------------------------------------------------------
// Public formatter entry point
// ---------------------------------------------------------------------------

export function formatAlertmanager(payload: unknown): WebhookFormatterResult {
  const data = payload as AlertmanagerPayload;

  if (!data.alerts || !Array.isArray(data.alerts)) {
    throw new Error("Invalid Alertmanager payload: missing alerts array");
  }

  // Cap alerts to prevent GenUI block explosion (WHOOK-003)
  const alerts = data.alerts.slice(0, MAX_ALERTS);
  const totalCount = data.alerts.length;
  const truncated = totalCount > MAX_ALERTS;

  const firingCount = alerts.filter((a) => a.status === "firing").length;
  const resolvedCount = alerts.filter((a) => a.status === "resolved").length;

  // All resolved — minimal layout
  if (data.status === "resolved") {
    return handleAllResolved(data, totalCount);
  }

  // Single alert — detailed view
  if (alerts.length === 1) {
    return handleSingleAlert(data, alerts[0]!);
  }

  // 2-5 alerts — accordion view
  if (alerts.length <= 5) {
    return handleAccordionView(
      data,
      alerts,
      firingCount,
      resolvedCount,
      truncated,
    );
  }

  // 6+ alerts — table view
  return handleTableView(data, alerts, firingCount, resolvedCount, truncated);
}
