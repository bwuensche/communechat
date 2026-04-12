// F057: Grafana webhook formatter
// Transforms Grafana alerting webhook payloads into messages with components
// Supports both legacy (pre-Grafana 8) and unified alerting (Grafana 8+) formats

import type { WebhookFormatterResult } from "@commune/types";
import {
  truncate,
  linkButton,
  formatRelativeTime,
  buildLabelBadgesFromMap,
  MAX_TITLE,
  MAX_DESCRIPTION,
  MAX_LABELS,
  MAX_TABLE_ROWS,
  MAX_ACCORDION_SECTIONS,
} from "./vcs-utils";

const GRAFANA_ACCENT = "#ff6600";
const MAX_ALERTS = 50;
const MAX_STAT_ITEMS = 12;

type ContainerVariant = "default" | "info" | "warning" | "success" | "error";
type AlertSeverity = "error" | "warning" | "success" | "info";
type ButtonStyle = "primary" | "secondary" | "success" | "danger";

// ---------------------------------------------------------------------------
// Legacy format interfaces (pre-Grafana 8)
// ---------------------------------------------------------------------------

interface GrafanaEvalMatch {
  metric: string;
  value: number;
  tags?: Record<string, string>;
}

interface GrafanaLegacyPayload {
  title: string;
  ruleId: number;
  ruleName: string;
  ruleUrl: string;
  state: "alerting" | "ok" | "no_data" | "paused";
  message: string;
  dashboardId?: number;
  dashboardTitle?: string;
  dashboardUrl?: string;
  panelId?: number;
  panelTitle?: string;
  orgId?: number;
  imageUrl?: string;
  evalMatches?: GrafanaEvalMatch[];
  tags?: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Unified alerting format interfaces (Grafana 8+)
// ---------------------------------------------------------------------------

interface GrafanaUnifiedAlert {
  status: "firing" | "resolved";
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt: string;
  generatorURL: string;
  fingerprint: string;
  silenceURL: string;
  dashboardURL: string;
  panelURL: string;
  imageURL?: string;
  values: Record<string, number>;
}

interface GrafanaUnifiedPayload {
  version: string;
  groupKey: string;
  truncatedAlerts: number;
  status: "firing" | "resolved";
  receiver: string;
  groupLabels: Record<string, string>;
  commonLabels: Record<string, string>;
  commonAnnotations: Record<string, string>;
  externalURL: string;
  orgId: number;
  title: string;
  state: string;
  message: string;
  alerts: GrafanaUnifiedAlert[];
}

// ---------------------------------------------------------------------------
// Format detection
// ---------------------------------------------------------------------------

function isUnifiedFormat(payload: Record<string, unknown>): boolean {
  return "alerts" in payload;
}

const LEGACY_STATES = new Set(["alerting", "ok", "no_data", "paused"]);

function isLegacyFormat(payload: Record<string, unknown>): boolean {
  return (
    "evalMatches" in payload ||
    "ruleId" in payload ||
    (typeof payload.title === "string" &&
      typeof payload.ruleName === "string") ||
    (typeof payload.state === "string" && LEGACY_STATES.has(payload.state))
  );
}

// ---------------------------------------------------------------------------
// Mapping helpers
// ---------------------------------------------------------------------------

function mapLegacySeverity(state: string): AlertSeverity {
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

function mapLegacyVariant(state: string): ContainerVariant {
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

function mapLegacyButtonStyle(state: string): ButtonStyle {
  switch (state) {
    case "alerting":
      return "danger";
    case "ok":
      return "success";
    default:
      return "secondary";
  }
}

function mapUnifiedSeverity(status: string): AlertSeverity {
  return status === "resolved" ? "success" : "error";
}

function mapUnifiedVariant(status: string): ContainerVariant {
  return status === "resolved" ? "success" : "error";
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function wrap(
  blocks: Array<Record<string, unknown>>,
  content: string,
  variant: ContainerVariant = "info",
): WebhookFormatterResult {
  return {
    content,
    components:
      blocks.length > 0
        ? {
            version: 1,
            container: { accentColor: GRAFANA_ACCENT, variant },
            blocks,
          }
        : undefined,
  };
}

function statColumns(count: number): 2 | 3 | 4 {
  if (count <= 4) return 2;
  if (count <= 9) return 3;
  return 4;
}

/** Format values map as a short summary string, e.g. "B=95.5, RD1=24.77" */
function formatValuesShort(values: Record<string, number>): string {
  return Object.entries(values)
    .slice(0, 4)
    .map(([k, v]) => `${k}=${typeof v === "number" ? v : String(v)}`)
    .join(", ");
}

/** Get the alertname from labels, with fallback */
function getAlertName(alert: GrafanaUnifiedAlert): string {
  return alert.labels.alertname || "Unknown Alert";
}

/** Get the description from annotations, with fallback chain */
function getDescription(alert: GrafanaUnifiedAlert): string {
  return (
    alert.annotations.description ||
    alert.annotations.summary ||
    alert.annotations.message ||
    ""
  );
}

/** Get the instance label from an alert */
function getInstance(alert: GrafanaUnifiedAlert): string {
  return alert.labels.instance || "";
}

// ---------------------------------------------------------------------------
// Legacy format handler
// ---------------------------------------------------------------------------

function handleLegacy(data: GrafanaLegacyPayload): WebhookFormatterResult {
  const state = data.state || "alerting";
  const stateUpper = state.toUpperCase();
  const ruleName = data.ruleName || data.title || "Grafana Alert";
  const ruleUrl = data.ruleUrl || "";
  const message = data.message || `Grafana alert: ${ruleName}`;

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gf-alert",
    severity: mapLegacySeverity(state),
    title: truncate(`${stateUpper}: ${ruleName}`, MAX_TITLE),
    text: truncate(message, MAX_DESCRIPTION),
  });

  // TableBlock for evalMatches
  if (data.evalMatches && data.evalMatches.length > 0) {
    const matches = data.evalMatches.slice(0, 100);
    blocks.push({
      type: "table",
      id: "gf-metrics",
      headers: ["Metric", "Value"],
      rows: matches.map((match) => [
        truncate(String(match.metric), 256),
        String(match.value),
      ]),
    });
  }

  // SectionBlock with details
  const fields: string[] = [];
  fields.push(`**Rule:** ${truncate(ruleName, 128)}`);
  if (data.ruleId) fields.push(`**Rule ID:** ${data.ruleId}`);
  if (data.dashboardTitle)
    fields.push(`**Dashboard:** ${truncate(data.dashboardTitle, 128)}`);
  if (data.panelTitle)
    fields.push(`**Panel:** ${truncate(data.panelTitle, 128)}`);

  blocks.push({
    type: "section",
    id: "gf-fields",
    fields,
  });

  // ActionsBlock
  const actionElements = [];
  if (ruleUrl) {
    actionElements.push(
      linkButton("View Rule", ruleUrl, mapLegacyButtonStyle(state)),
    );
  }
  if (data.dashboardUrl) {
    actionElements.push(
      linkButton("Open Dashboard", data.dashboardUrl, "secondary"),
    );
  }
  if (actionElements.length > 0) {
    blocks.push({
      type: "actions",
      id: "gf-actions",
      elements: actionElements,
    });
  }

  const content = `[Grafana] ${stateUpper}: ${truncate(ruleName, 120)} — ${truncate(message, 200)}`;
  return wrap(blocks, content, mapLegacyVariant(state));
}

// ---------------------------------------------------------------------------
// Unified format — single alert
// ---------------------------------------------------------------------------

function handleUnifiedSingle(
  alert: GrafanaUnifiedAlert,
  _payload: GrafanaUnifiedPayload,
): WebhookFormatterResult {
  const status = alert.status || "firing";
  const statusUpper = status.toUpperCase();
  const alertName = getAlertName(alert);
  const description = getDescription(alert);
  const instance = getInstance(alert);

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gf-alert",
    severity: mapUnifiedSeverity(status),
    title: truncate(`${statusUpper}: ${alertName}`, MAX_TITLE),
    text: description
      ? truncate(description, MAX_DESCRIPTION)
      : `${alertName}${instance ? ` on ${instance}` : ""}`,
  });

  // StatDeltaBlock for values
  const valueEntries = Object.entries(alert.values || {}).slice(
    0,
    MAX_STAT_ITEMS,
  );
  if (valueEntries.length > 0) {
    blocks.push({
      type: "stat-delta",
      id: "gf-values",
      title: "Current Values",
      columns: statColumns(valueEntries.length),
      stats: valueEntries.map(([label, value]) => ({
        label,
        value: typeof value === "number" ? value : Number(value),
        delta: 0,
      })),
    });
  }

  // SectionBlock with details
  const fields: string[] = [];
  const started = formatRelativeTime(alert.startsAt);
  if (started) fields.push(`**Started:** ${started}`);
  if (instance) fields.push(`**Instance:** ${instance}`);
  // Optional labels: team, zone, job
  if (alert.labels.team) fields.push(`**Team:** ${alert.labels.team}`);
  if (alert.labels.zone) fields.push(`**Zone:** ${alert.labels.zone}`);
  if (alert.labels.job) fields.push(`**Job:** ${alert.labels.job}`);

  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gf-fields",
      fields,
    });
  }

  // BadgeGroupBlock for labels
  const badges = buildLabelBadgesFromMap(alert.labels, {
    excludeKeys: ["alertname"],
  });
  if (badges.length > 0) {
    blocks.push({
      type: "badge-group",
      id: "gf-labels",
      badges,
    });
  }

  // ActionsBlock
  const actionElements = [];
  if (alert.generatorURL) {
    actionElements.push(linkButton("View Rule", alert.generatorURL, "primary"));
  }
  if (alert.dashboardURL) {
    actionElements.push(
      linkButton("Dashboard", alert.dashboardURL, "secondary"),
    );
  }
  if (alert.silenceURL) {
    actionElements.push(linkButton("Silence", alert.silenceURL, "secondary"));
  }
  if (actionElements.length > 0) {
    blocks.push({
      type: "actions",
      id: "gf-actions",
      elements: actionElements,
    });
  }

  const descSnippet = description ? truncate(description, 200) : alertName;
  const content = `[Grafana] ${statusUpper}: ${truncate(alertName, 120)} — ${descSnippet}`;
  return wrap(blocks, content, mapUnifiedVariant(status));
}

// ---------------------------------------------------------------------------
// Unified format — all resolved
// ---------------------------------------------------------------------------

function handleUnifiedAllResolved(
  payload: GrafanaUnifiedPayload,
): WebhookFormatterResult {
  const alertCount = payload.alerts.length;
  const title = payload.title || payload.commonLabels.alertname || "Alerts";

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gf-alert",
    severity: "success" as AlertSeverity,
    title: truncate(`RESOLVED: ${title}`, MAX_TITLE),
    text: `All ${alertCount} alert(s) resolved`,
  });

  // ActionsBlock
  if (payload.externalURL) {
    blocks.push({
      type: "actions",
      id: "gf-actions",
      elements: [linkButton("Grafana", payload.externalURL, "primary")],
    });
  }

  const content = `[Grafana] RESOLVED: ${truncate(title, 120)} — All ${alertCount} alert(s) resolved`;
  return wrap(blocks, content, "success");
}

// ---------------------------------------------------------------------------
// Unified format — accordion (2-5 alerts)
// ---------------------------------------------------------------------------

function handleUnifiedAccordion(
  alerts: GrafanaUnifiedAlert[],
  payload: GrafanaUnifiedPayload,
): WebhookFormatterResult {
  const firingCount = alerts.filter((a) => a.status === "firing").length;
  const resolvedCount = alerts.filter((a) => a.status === "resolved").length;
  const title = payload.title || "Grafana Alerts";

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock — summary
  const statusEmoji = firingCount > 0 ? "\uD83D\uDD25" : "\u2705";
  const statusLabel = firingCount > 0 ? "FIRING" : "RESOLVED";
  let summaryText = `${firingCount} firing, ${resolvedCount} resolved`;
  if (title) summaryText += ` — ${truncate(title, 200)}`;

  blocks.push({
    type: "alert",
    id: "gf-alert",
    severity:
      firingCount > 0
        ? ("error" as AlertSeverity)
        : ("success" as AlertSeverity),
    title: truncate(
      `${statusEmoji} ${statusLabel}: ${alerts.length} alert(s)`,
      MAX_TITLE,
    ),
    text: summaryText,
  });

  // BadgeGroupBlock for commonLabels
  if (payload.commonLabels && Object.keys(payload.commonLabels).length > 0) {
    const badges = buildLabelBadgesFromMap(payload.commonLabels);
    if (badges.length > 0) {
      blocks.push({
        type: "badge-group",
        id: "gf-common-labels",
        badges,
      });
    }
  }

  // AccordionBlock — one section per alert
  let firstFiringSeen = false;
  const sections = alerts.slice(0, MAX_ACCORDION_SECTIONS).map((alert) => {
    const alertName = getAlertName(alert);
    const instance = getInstance(alert);
    const description = getDescription(alert);
    const values = alert.values || {};
    const statusIcon = alert.status === "firing" ? "\uD83D\uDD25" : "\u2705";
    const displayName = instance || alertName;
    const valuesSummary = formatValuesShort(values);

    // Title: "{emoji} {STATUS}: {instance or alertname} ({values summary})"
    let sectionTitle = `${statusIcon} ${alert.status.toUpperCase()}: ${displayName}`;
    if (valuesSummary) sectionTitle += ` (${valuesSummary})`;

    // Content: markdown
    const contentParts: string[] = [];
    if (description) contentParts.push(truncate(description, MAX_DESCRIPTION));

    // Values formatted
    const valueEntries = Object.entries(values);
    if (valueEntries.length > 0) {
      const valuesFormatted = valueEntries
        .map(([k, v]) => `**${k}:** ${v}`)
        .join(" | ");
      contentParts.push(`**Values:** ${valuesFormatted}`);
    }

    // Started
    const started = formatRelativeTime(alert.startsAt);
    if (started) contentParts.push(`**Started:** ${started}`);

    // Labels (excluding alertname)
    const labelEntries = Object.entries(alert.labels)
      .filter(([key]) => key !== "alertname")
      .slice(0, MAX_LABELS);
    if (labelEntries.length > 0) {
      const labelsStr = labelEntries
        .map(([k, v]) => `\`${k}: ${v}\``)
        .join(" ");
      contentParts.push(`**Labels:** ${labelsStr}`);
    }

    // Links
    const links: string[] = [];
    if (alert.generatorURL) links.push(`[View Rule](${alert.generatorURL})`);
    if (alert.silenceURL) links.push(`[Silence](${alert.silenceURL})`);
    if (alert.dashboardURL) links.push(`[Dashboard](${alert.dashboardURL})`);
    if (links.length > 0) contentParts.push(links.join(" \u00B7 "));

    // defaultOpen: true only for the first firing alert
    let defaultOpen = false;
    if (alert.status === "firing" && !firstFiringSeen) {
      defaultOpen = true;
      firstFiringSeen = true;
    }

    return {
      title: truncate(sectionTitle, MAX_TITLE),
      content: contentParts.join("\n\n"),
      defaultOpen,
    };
  });

  blocks.push({
    type: "accordion",
    id: "gf-alerts",
    sections,
  });

  // ActionsBlock
  if (payload.externalURL) {
    blocks.push({
      type: "actions",
      id: "gf-actions",
      elements: [linkButton("Grafana", payload.externalURL, "primary")],
    });
  }

  const content = `[Grafana] ${statusLabel}: ${alerts.length} alert(s) — ${firingCount} firing, ${resolvedCount} resolved`;
  return wrap(blocks, content, firingCount > 0 ? "error" : "success");
}

// ---------------------------------------------------------------------------
// Unified format — table (6+ alerts)
// ---------------------------------------------------------------------------

function handleUnifiedTable(
  alerts: GrafanaUnifiedAlert[],
  payload: GrafanaUnifiedPayload,
): WebhookFormatterResult {
  const firingCount = alerts.filter((a) => a.status === "firing").length;
  const resolvedCount = alerts.filter((a) => a.status === "resolved").length;
  const title = payload.title || "Grafana Alerts";

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock — summary
  const statusEmoji = firingCount > 0 ? "\uD83D\uDD25" : "\u2705";
  const statusLabel = firingCount > 0 ? "FIRING" : "RESOLVED";
  let summaryText = `${firingCount} firing, ${resolvedCount} resolved`;
  if (title) summaryText += ` — ${truncate(title, 200)}`;

  blocks.push({
    type: "alert",
    id: "gf-alert",
    severity:
      firingCount > 0
        ? ("error" as AlertSeverity)
        : ("success" as AlertSeverity),
    title: truncate(
      `${statusEmoji} ${statusLabel}: ${alerts.length} alert(s)`,
      MAX_TITLE,
    ),
    text: summaryText,
  });

  // BadgeGroupBlock for commonLabels
  if (payload.commonLabels && Object.keys(payload.commonLabels).length > 0) {
    const badges = buildLabelBadgesFromMap(payload.commonLabels);
    if (badges.length > 0) {
      blocks.push({
        type: "badge-group",
        id: "gf-common-labels",
        badges,
      });
    }
  }

  // TableBlock
  const rows = alerts.slice(0, MAX_TABLE_ROWS).map((alert) => {
    const statusIcon = alert.status === "firing" ? "\uD83D\uDD25" : "\u2705";
    const instance = getInstance(alert) || getAlertName(alert);
    const started = formatRelativeTime(alert.startsAt) || "-";
    const values = formatValuesShort(alert.values || {}) || "-";
    return [
      `${statusIcon} ${alert.status.toUpperCase()}`,
      truncate(instance, 128),
      started,
      truncate(values, 128),
    ];
  });

  blocks.push({
    type: "table",
    id: "gf-alerts-table",
    headers: ["Status", "Instance", "Started", "Values"],
    rows,
  });

  // ActionsBlock
  if (payload.externalURL) {
    blocks.push({
      type: "actions",
      id: "gf-actions",
      elements: [linkButton("Grafana", payload.externalURL, "primary")],
    });
  }

  const content = `[Grafana] ${statusLabel}: ${alerts.length} alert(s) — ${firingCount} firing, ${resolvedCount} resolved`;
  return wrap(blocks, content, firingCount > 0 ? "error" : "success");
}

// ---------------------------------------------------------------------------
// Unified format dispatcher
// ---------------------------------------------------------------------------

function handleUnified(payload: GrafanaUnifiedPayload): WebhookFormatterResult {
  if (!Array.isArray(payload.alerts)) {
    throw new Error("Invalid Grafana unified payload: alerts must be an array");
  }

  // Cap alerts to prevent block explosion
  const alerts = payload.alerts.slice(0, MAX_ALERTS);

  // Check if all resolved
  const allResolved = alerts.every((a) => a.status === "resolved");
  if (allResolved) {
    return handleUnifiedAllResolved(payload);
  }

  // Single alert
  const firstAlert = alerts[0];
  if (alerts.length === 1 && firstAlert) {
    return handleUnifiedSingle(firstAlert, payload);
  }

  // 2-5 alerts: accordion
  if (alerts.length <= 5) {
    return handleUnifiedAccordion(alerts, payload);
  }

  // 6+ alerts: table
  return handleUnifiedTable(alerts, payload);
}

// ---------------------------------------------------------------------------
// Public formatter entry point
// ---------------------------------------------------------------------------

export function formatGrafana(payload: unknown): WebhookFormatterResult {
  if (payload == null || typeof payload !== "object") {
    throw new Error("Invalid Grafana payload: expected non-null object");
  }

  const data = payload as Record<string, unknown>;

  // Unified alerting format (Grafana 8+): has `alerts` array
  if (isUnifiedFormat(data)) {
    return handleUnified(data as unknown as GrafanaUnifiedPayload);
  }

  // Legacy format (pre-Grafana 8): has evalMatches or ruleId
  if (isLegacyFormat(data)) {
    const legacy = data as unknown as GrafanaLegacyPayload;
    if (!legacy.title && !legacy.ruleName) {
      throw new Error("Invalid Grafana payload: missing title or ruleName");
    }
    return handleLegacy(legacy);
  }

  // Fallback: try legacy if it has title or ruleName
  const legacy = data as unknown as GrafanaLegacyPayload;
  if (legacy.title || legacy.ruleName) {
    return handleLegacy(legacy);
  }

  throw new Error(
    "Invalid Grafana payload: unrecognized format (no alerts array, evalMatches, or ruleId)",
  );
}
