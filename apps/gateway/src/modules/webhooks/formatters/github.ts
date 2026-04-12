// F057: GitHub webhook formatter
// Transforms GitHub webhook payloads into rich GenUI messages

import type { WebhookFormatterResult } from "@commune/types";
import type { FormatterMeta } from "./index";
import {
  MAX_TITLE,
  MAX_BODY,
  MAX_RELEASE_BODY,
  MAX_REVIEWERS,
  truncate,
  shortSha,
  branchFromRef,
  durationBetween,
  buildCommitTable,
  buildLabelBadges,
  linkButton,
  getString,
  getNumber,
  getBool,
  getArray,
} from "./vcs-utils";

const GITHUB_ACCENT = "#24292f";

type ContainerVariant = "default" | "info" | "warning" | "success" | "error";
type AlertSeverity = "info" | "warning" | "success" | "error";

// ---------------------------------------------------------------------------
// Event detection
// ---------------------------------------------------------------------------

function detectEventType(
  payload: Record<string, unknown>,
  meta?: FormatterMeta,
): string {
  const header = meta?.headers?.["x-github-event"];
  if (header) return header;

  // Heuristic fallback
  if ("zen" in payload) return "ping";
  if (Array.isArray(payload.commits)) return "push";
  if ("pull_request" in payload) return "pull_request";
  if ("issue" in payload && "comment" in payload) return "issue_comment";
  if ("issue" in payload) return "issues";
  if ("workflow_run" in payload) return "workflow_run";
  if ("release" in payload) return "release";
  if ("deployment_status" in payload) return "deployment_status";
  return "unknown";
}

// ---------------------------------------------------------------------------
// Mapping helpers (avoid dynamic key lookup lint warnings)
// ---------------------------------------------------------------------------

interface StatusMapping {
  variant: ContainerVariant;
  severity: AlertSeverity;
  label: string;
}

function mapCiConclusion(conclusion: string): StatusMapping {
  switch (conclusion) {
    case "success":
      return { variant: "success", severity: "success", label: "CI Passed" };
    case "failure":
      return { variant: "error", severity: "error", label: "CI Failed" };
    case "cancelled":
      return {
        variant: "warning",
        severity: "warning",
        label: "CI Cancelled",
      };
    case "timed_out":
      return { variant: "error", severity: "error", label: "CI Timed Out" };
    case "action_required":
      return {
        variant: "warning",
        severity: "warning",
        label: "CI Action Required",
      };
    default:
      return {
        variant: "info",
        severity: "info",
        label: `CI ${conclusion || "unknown"}`,
      };
  }
}

function mapDeploymentState(state: string): StatusMapping {
  switch (state) {
    case "success":
      return {
        variant: "success",
        severity: "success",
        label: "Deployment Succeeded",
      };
    case "failure":
      return {
        variant: "error",
        severity: "error",
        label: "Deployment Failed",
      };
    case "error":
      return {
        variant: "error",
        severity: "error",
        label: "Deployment Error",
      };
    case "pending":
      return {
        variant: "info",
        severity: "info",
        label: "Deployment Pending",
      };
    case "in_progress":
      return {
        variant: "info",
        severity: "info",
        label: "Deployment In Progress",
      };
    case "inactive":
      return {
        variant: "warning",
        severity: "warning",
        label: "Deployment Inactive",
      };
    default:
      return {
        variant: "info",
        severity: "info",
        label: `Deployment ${state || "unknown"}`,
      };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function repoName(payload: Record<string, unknown>): string {
  return getString(payload, "repository", "full_name") || "unknown/repo";
}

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
            container: { accentColor: GITHUB_ACCENT, variant },
            blocks,
          }
        : undefined,
  };
}

// ---------------------------------------------------------------------------
// ping
// ---------------------------------------------------------------------------

function handlePing(payload: Record<string, unknown>): WebhookFormatterResult {
  const repo = repoName(payload);
  const blocks: Array<Record<string, unknown>> = [
    {
      type: "alert",
      id: "gh-ping-alert",
      severity: "info" as AlertSeverity,
      title: "Webhook Connected",
      text: `Webhook connected to **${repo}** successfully`,
    },
  ];
  return wrap(blocks, `[${repo}] Webhook connected`, "info");
}

// ---------------------------------------------------------------------------
// push
// ---------------------------------------------------------------------------

function handlePush(payload: Record<string, unknown>): WebhookFormatterResult {
  const repo = repoName(payload);
  const ref = getString(payload, "ref");
  const branch = branchFromRef(ref);
  const forced = getBool(payload, "forced");
  const pusherName = getString(payload, "pusher", "name") || "someone";
  const commits = getArray(payload, "commits");
  const compare = getString(payload, "compare");

  const blocks: Array<Record<string, unknown>> = [];

  // CardBlock
  const card: Record<string, unknown> = {
    type: "card",
    id: "gh-push-card",
    title: truncate(`Push to ${branch}`, MAX_TITLE),
    subtitle: repo,
    body: `${pusherName} pushed ${commits.length} commit(s)`,
  };
  if (compare) {
    card.footerActions = [linkButton("View Diff", compare, "primary")];
  }
  blocks.push(card);

  // Commit table
  blocks.push(...buildCommitTable(commits));

  // Badges
  blocks.push({
    type: "badge-group",
    id: "gh-push-badges",
    badges: [
      { label: branch },
      { label: `${commits.length} commit${commits.length === 1 ? "" : "s"}` },
    ],
  });

  const variant: ContainerVariant = forced ? "warning" : "info";
  const content = `[${repo}] ${pusherName} pushed ${commits.length} commit(s) to ${branch}`;
  return wrap(blocks, content, variant);
}

// ---------------------------------------------------------------------------
// pull_request
// ---------------------------------------------------------------------------

function handlePullRequest(
  payload: Record<string, unknown>,
): WebhookFormatterResult {
  const repo = repoName(payload);
  const pr = (payload.pull_request || {}) as Record<string, unknown>;
  const action = getString(payload, "action");
  const sender = getString(payload, "sender", "login");
  const number = getNumber(pr, "number") ?? 0;
  const title = truncate(getString(pr, "title"), MAX_TITLE);
  const htmlUrl = getString(pr, "html_url");
  const prBody = getString(pr, "body");
  const merged = getBool(pr, "merged");
  const labels = getArray(pr, "labels");
  const baseBranch = getString(pr, "base", "ref");
  const headBranch = getString(pr, "head", "ref");
  const changedFiles = getNumber(pr, "changed_files");
  const additions = getNumber(pr, "additions");
  const deletions = getNumber(pr, "deletions");
  const requestedReviewers = getArray(pr, "requested_reviewers");

  // Determine variant and title prefix
  let variant: ContainerVariant = "info";
  let titlePrefix = `PR #${number}: `;
  let actionDescription = action;

  if (action === "closed" && merged) {
    variant = "success";
    titlePrefix = `PR #${number} Merged: `;
    actionDescription = "merged";
  } else if (action === "closed") {
    variant = "warning";
    titlePrefix = `PR #${number} Closed: `;
    actionDescription = "closed";
  } else if (action === "review_requested") {
    variant = "default";
    actionDescription = "requested review on";
  } else if (action === "opened") {
    variant = "info";
    actionDescription = "opened";
  }

  const blocks: Array<Record<string, unknown>> = [];

  // CardBlock
  let body = `${sender} ${actionDescription}`;
  if (action === "opened" && prBody) {
    body += `\n\n> ${truncate(prBody, MAX_BODY)}`;
  }

  const card: Record<string, unknown> = {
    type: "card",
    id: "gh-pr-card",
    title: truncate(`${titlePrefix}${title}`, MAX_TITLE),
    subtitle: repo,
    body,
  };
  if (htmlUrl) {
    card.footerActions = [linkButton("View PR", htmlUrl, "primary")];
  }
  blocks.push(card);

  // SectionBlock with fields
  const fields: string[] = [];
  if (baseBranch) fields.push(`**Base:** ${branchFromRef(baseBranch)}`);
  if (headBranch) fields.push(`**Head:** ${branchFromRef(headBranch)}`);
  if (changedFiles != null) fields.push(`**Files changed:** ${changedFiles}`);
  if (additions != null && deletions != null)
    fields.push(`**Changes:** +${additions} / -${deletions}`);
  if (requestedReviewers.length > 0) {
    const names = requestedReviewers
      .slice(0, MAX_REVIEWERS)
      .map((r) => getString(r, "login"))
      .filter(Boolean)
      .join(", ");
    if (names) fields.push(`**Reviewers:** ${names}`);
  }

  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gh-pr-fields",
      fields,
    });
  }

  // BadgeGroupBlock for labels
  if (labels.length > 0) {
    const badges = buildLabelBadges(labels);
    if (badges.length > 0) {
      blocks.push({
        type: "badge-group",
        id: "gh-pr-labels",
        badges,
      });
    }
  }

  const content = `[${repo}] ${sender} ${actionDescription} PR #${number}: ${title}`;
  return wrap(blocks, content, variant);
}

// ---------------------------------------------------------------------------
// issues
// ---------------------------------------------------------------------------

function handleIssues(
  payload: Record<string, unknown>,
): WebhookFormatterResult {
  const repo = repoName(payload);
  const issue = (payload.issue || {}) as Record<string, unknown>;
  const action = getString(payload, "action");
  const sender = getString(payload, "sender", "login");
  const number = getNumber(issue, "number") ?? 0;
  const title = truncate(getString(issue, "title"), MAX_TITLE);
  const htmlUrl = getString(issue, "html_url");
  const issueBody = getString(issue, "body");
  const labels = getArray(issue, "labels");

  // Variant mapping
  let variant: ContainerVariant = "default";
  let titlePrefix = `Issue #${number}: `;
  if (action === "opened") {
    variant = "info";
  } else if (action === "closed") {
    variant = "success";
    titlePrefix = `Issue #${number} Closed: `;
  }

  const blocks: Array<Record<string, unknown>> = [];

  // CardBlock
  let body = `${sender} ${action}`;
  if (action === "opened" && issueBody) {
    body += `\n\n> ${truncate(issueBody, MAX_BODY)}`;
  }

  const card: Record<string, unknown> = {
    type: "card",
    id: "gh-issue-card",
    title: truncate(`${titlePrefix}${title}`, MAX_TITLE),
    subtitle: repo,
    body,
  };
  if (htmlUrl) {
    card.footerActions = [linkButton("View Issue", htmlUrl, "primary")];
  }
  blocks.push(card);

  // BadgeGroupBlock for labels
  if (labels.length > 0) {
    const badges = buildLabelBadges(labels);
    if (badges.length > 0) {
      blocks.push({
        type: "badge-group",
        id: "gh-issue-labels",
        badges,
      });
    }
  }

  const content = `[${repo}] ${sender} ${action} Issue #${number}: ${title}`;
  return wrap(blocks, content, variant);
}

// ---------------------------------------------------------------------------
// issue_comment
// ---------------------------------------------------------------------------

function handleIssueComment(
  payload: Record<string, unknown>,
): WebhookFormatterResult {
  const repo = repoName(payload);
  const issue = (payload.issue || {}) as Record<string, unknown>;
  const comment = (payload.comment || {}) as Record<string, unknown>;
  const user =
    getString(comment, "user", "login") ||
    getString(payload, "sender", "login");
  const number = getNumber(issue, "number") ?? 0;
  const title = truncate(getString(issue, "title"), MAX_TITLE);
  const commentBody = getString(comment, "body");
  const commentUrl = getString(comment, "html_url");
  const isPR = issue.pull_request != null;

  const prefix = isPR ? "Comment on PR" : "Comment on";

  const blocks: Array<Record<string, unknown>> = [];

  const card: Record<string, unknown> = {
    type: "card",
    id: "gh-comment-card",
    title: truncate(`${prefix} #${number}: ${title}`, MAX_TITLE),
    subtitle: repo,
    body: `${user} commented:\n> ${truncate(commentBody, MAX_BODY)}`,
  };
  if (commentUrl) {
    card.footerActions = [linkButton("View Comment", commentUrl, "primary")];
  }
  blocks.push(card);

  const content = `[${repo}] ${user} commented on #${number}: ${title}`;
  return wrap(blocks, content, "default");
}

// ---------------------------------------------------------------------------
// workflow_run
// ---------------------------------------------------------------------------

function handleWorkflowRun(
  payload: Record<string, unknown>,
): WebhookFormatterResult {
  const repo = repoName(payload);
  const run = (payload.workflow_run || {}) as Record<string, unknown>;
  const conclusion = getString(run, "conclusion");
  const name = getString(run, "name");
  const runNumber = getNumber(run, "run_number");
  const headBranch = getString(run, "head_branch");
  const headSha = getString(run, "head_sha");
  const htmlUrl = getString(run, "html_url");
  const actor = getString(run, "actor", "login");
  const runStartedAt = getString(run, "run_started_at");
  const updatedAt = getString(run, "updated_at");
  const runAttempt = getNumber(run, "run_attempt");

  // Map conclusion to variant/severity
  const mapped = mapCiConclusion(conclusion);

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gh-ci-alert",
    severity: mapped.severity,
    title: mapped.label,
    text: `Workflow **${name}** #${runNumber ?? ""} ${conclusion} on branch \`${headBranch}\``,
  });

  // SectionBlock with workflow details
  const fields: string[] = [];
  if (name) fields.push(`**Workflow:** ${name}`);
  if (headBranch) fields.push(`**Branch:** ${headBranch}`);
  if (headSha) fields.push(`**Commit:** ${shortSha(headSha)}`);
  if (runStartedAt && updatedAt) {
    const dur = durationBetween(runStartedAt, updatedAt);
    if (dur) fields.push(`**Duration:** ${dur}`);
  }
  if (actor) fields.push(`**Triggered by:** ${actor}`);
  if (runAttempt != null && runAttempt > 1)
    fields.push(`**Attempt:** ${runAttempt}`);

  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gh-ci-fields",
      fields,
    });
  }

  // ActionsBlock
  if (htmlUrl) {
    blocks.push({
      type: "actions",
      id: "gh-ci-actions",
      elements: [linkButton("View Run", htmlUrl, "primary")],
    });
  }

  const content = `[${repo}] CI ${conclusion}: ${name} on ${headBranch}`;
  return wrap(blocks, content, mapped.variant);
}

// ---------------------------------------------------------------------------
// release
// ---------------------------------------------------------------------------

function handleRelease(
  payload: Record<string, unknown>,
): WebhookFormatterResult {
  const repo = repoName(payload);
  const release = (payload.release || {}) as Record<string, unknown>;
  const tagName = getString(release, "tag_name");
  const releaseName = getString(release, "name");
  const releaseBody = getString(release, "body");
  const htmlUrl = getString(release, "html_url");
  const authorLogin = getString(release, "author", "login");
  const prerelease = getBool(release, "prerelease");

  const variant: ContainerVariant = prerelease ? "warning" : "success";

  // Build title: "Release v1.0" or "Release v1.0 — My Release" if name differs
  let cardTitle = `Release ${tagName}`;
  if (releaseName && releaseName !== tagName) {
    cardTitle += ` — ${releaseName}`;
  }

  const blocks: Array<Record<string, unknown>> = [];

  // CardBlock
  let body = `${authorLogin || "someone"} published a release`;
  if (releaseBody) {
    body += `\n\n${truncate(releaseBody, MAX_RELEASE_BODY)}`;
  }

  const card: Record<string, unknown> = {
    type: "card",
    id: "gh-release-card",
    title: truncate(cardTitle, MAX_TITLE),
    subtitle: repo,
    body,
  };
  if (htmlUrl) {
    card.footerActions = [linkButton("View Release", htmlUrl, "primary")];
  }
  blocks.push(card);

  // BadgeGroupBlock
  blocks.push({
    type: "badge-group",
    id: "gh-release-badges",
    badges: [
      { label: tagName },
      { label: prerelease ? "pre-release" : "stable" },
    ],
  });

  const content = `[${repo}] ${authorLogin || "someone"} published release ${tagName}`;
  return wrap(blocks, content, variant);
}

// ---------------------------------------------------------------------------
// deployment_status
// ---------------------------------------------------------------------------

function handleDeploymentStatus(
  payload: Record<string, unknown>,
): WebhookFormatterResult {
  const repo = repoName(payload);
  const deploymentStatus = (payload.deployment_status || {}) as Record<
    string,
    unknown
  >;
  const deployment = (payload.deployment || {}) as Record<string, unknown>;
  const state = getString(deploymentStatus, "state");
  const environment =
    getString(deploymentStatus, "environment") ||
    getString(deployment, "environment");
  const deployRef = getString(deployment, "ref");
  const deploySha = getString(deployment, "sha");
  const creator = getString(deployment, "creator", "login");
  const targetUrl =
    getString(deploymentStatus, "target_url") ||
    getString(deploymentStatus, "log_url");

  const mapped = mapDeploymentState(state);

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gh-deploy-alert",
    severity: mapped.severity,
    title: mapped.label,
    text: environment ? `${mapped.label} to **${environment}**` : mapped.label,
  });

  // SectionBlock with deployment details
  const fields: string[] = [];
  if (environment) fields.push(`**Environment:** ${environment}`);
  if (deployRef) fields.push(`**Ref:** ${deployRef}`);
  if (deploySha) fields.push(`**Commit:** ${shortSha(deploySha)}`);
  if (creator) fields.push(`**Deployed by:** ${creator}`);

  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gh-deploy-fields",
      fields,
    });
  }

  // ActionsBlock
  if (targetUrl) {
    blocks.push({
      type: "actions",
      id: "gh-deploy-actions",
      elements: [linkButton("View Deployment", targetUrl, "primary")],
    });
  }

  const content = `[${repo}] ${mapped.label}${environment ? ` to ${environment}` : ""}`;
  return wrap(blocks, content, mapped.variant);
}

// ---------------------------------------------------------------------------
// Public formatter entry point
// ---------------------------------------------------------------------------

export function formatGithub(
  payload: unknown,
  meta?: FormatterMeta,
): WebhookFormatterResult {
  if (payload == null || typeof payload !== "object") {
    throw new Error("Invalid GitHub payload: expected non-null object");
  }

  const data = payload as Record<string, unknown>;
  const eventType = detectEventType(data, meta);

  switch (eventType) {
    case "ping":
      return handlePing(data);
    case "push":
      return handlePush(data);
    case "pull_request":
      return handlePullRequest(data);
    case "issues":
      return handleIssues(data);
    case "issue_comment":
      return handleIssueComment(data);
    case "workflow_run":
      return handleWorkflowRun(data);
    case "release":
      return handleRelease(data);
    case "deployment_status":
      return handleDeploymentStatus(data);
    default: {
      const blocks: Array<Record<string, unknown>> = [
        {
          type: "alert",
          id: "gh-unknown-alert",
          severity: "info" as AlertSeverity,
          title: "GitHub Event",
          text: `Received **${eventType}** event`,
        },
      ];
      return wrap(blocks, `Received ${eventType} event`, "info");
    }
  }
}
