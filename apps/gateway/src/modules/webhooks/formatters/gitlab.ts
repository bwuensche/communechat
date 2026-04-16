// F057: GitLab webhook formatter
// Transforms GitLab webhook payloads into rich GenUI messages

import type { WebhookFormatterResult } from "@commune/types";
import type { FormatterMeta } from "./index";
import {
  type ContainerVariant,
  truncate,
  shortSha,
  branchFromRef,
  formatDuration,
  buildCommitTable,
  linkButton,
  buildLabelBadges,
  buildFormatterResult,
  getString,
  getNumber,
  getArray,
  MAX_TITLE,
  MAX_BODY,
  MAX_RELEASE_BODY,
  MAX_REVIEWERS,
} from "./vcs-utils";

const GITLAB_ACCENT = "#fc6d26";

// --- Event type detection ---

const HEADER_EVENT_MAP: Record<string, string> = {
  "Merge Request Hook": "merge_request",
  "Push Hook": "push",
  "Issue Hook": "issue",
  "Note Hook": "note",
  "Pipeline Hook": "pipeline",
  "Release Hook": "release",
  "Deployment Hook": "deployment",
};

function detectEventType(
  data: Record<string, unknown>,
  meta?: FormatterMeta,
): string {
  // Primary: object_kind from body
  const objectKind = getString(data, "object_kind");
  if (objectKind) return objectKind;

  // Fallback: x-gitlab-event header
  const headerEvent = meta?.headers?.["x-gitlab-event"];
  // eslint-disable-next-line security/detect-object-injection -- const lookup table with string-literal keys; headerEvent is a webhook header value
  if (headerEvent && HEADER_EVENT_MAP[headerEvent]) {
    // eslint-disable-next-line security/detect-object-injection -- same const lookup table read after presence check
    return HEADER_EVENT_MAP[headerEvent];
  }

  return "unknown";
}

// --- Variant helpers ---

function mrVariant(action: string): ContainerVariant {
  switch (action) {
    case "open":
      return "info";
    case "merge":
      return "success";
    case "close":
      return "warning";
    case "approved":
      return "success";
    case "update":
      return "default";
    default:
      return "default";
  }
}

function issueVariant(action: string): ContainerVariant {
  switch (action) {
    case "open":
      return "info";
    case "close":
      return "success";
    default:
      return "default";
  }
}

function pipelineStatusToSeverity(
  status: string,
): "success" | "error" | "warning" | "info" {
  switch (status) {
    case "success":
      return "success";
    case "failed":
      return "error";
    case "canceled":
      return "warning";
    case "running":
      return "info";
    case "pending":
      return "info";
    case "skipped":
      return "warning";
    default:
      return "info";
  }
}

function deploymentVariant(status: string): ContainerVariant {
  switch (status) {
    case "success":
      return "success";
    case "failed":
      return "error";
    case "running":
      return "info";
    case "canceled":
      return "warning";
    default:
      return "default";
  }
}

// --- Pipeline stepper helpers ---

interface StageInfo {
  name: string;
  status: "pending" | "active" | "completed" | "error";
  description: string;
}

function buildPipelineStages(
  builds: Array<Record<string, unknown>>,
): StageInfo[] {
  // Group builds by stage
  const stageMap = new Map<
    string,
    Array<{ status: string; duration: number | null }>
  >();
  for (const build of builds) {
    const stage = getString(build, "stage") || "unknown";
    const status = getString(build, "status");
    const duration = getNumber(build, "duration");
    if (!stageMap.has(stage)) {
      stageMap.set(stage, []);
    }
    stageMap.get(stage)!.push({ status, duration });
  }

  const stages: StageInfo[] = [];
  for (const [name, jobs] of stageMap) {
    let stageStatus: StageInfo["status"] = "pending";
    let totalDuration = 0;
    let hasDuration = false;

    const allSucceeded = jobs.every((j) => j.status === "success");
    const anyFailed = jobs.some((j) => j.status === "failed");
    const anyRunning = jobs.some((j) => j.status === "running");

    if (allSucceeded) {
      stageStatus = "completed";
    } else if (anyFailed) {
      stageStatus = "error";
    } else if (anyRunning) {
      stageStatus = "active";
    }

    for (const job of jobs) {
      if (job.duration != null) {
        totalDuration += job.duration;
        hasDuration = true;
      }
    }

    const description = hasDuration
      ? formatDuration(totalDuration)
      : stageStatus;

    stages.push({ name, status: stageStatus, description });
  }

  // Cap at 8 stages (StepperBlock max)
  return stages.slice(0, 8);
}

// --- Formatter helper to build result ---

function buildResult(
  content: string,
  blocks: Array<Record<string, unknown>>,
  variant: ContainerVariant,
): WebhookFormatterResult {
  return buildFormatterResult(blocks, content, GITLAB_ACCENT, variant);
}

// --- Event handlers ---

function handlePush(data: Record<string, unknown>): WebhookFormatterResult {
  const ref = getString(data, "ref");
  const branch = branchFromRef(ref);
  const project = getString(data, "project", "path_with_namespace");
  const projectUrl = getString(data, "project", "web_url");
  const userName = getString(data, "user_name");
  const before = getString(data, "before");
  const after = getString(data, "after");
  const totalCommits = getNumber(data, "total_commits_count") ?? 0;
  const commits = getArray(data, "commits");

  const blocks: Array<Record<string, unknown>> = [];

  // CardBlock
  blocks.push({
    type: "card",
    id: "gl-push-card",
    title: truncate(`Push to ${branch}`, MAX_TITLE),
    subtitle: project,
    body: `${userName} pushed ${totalCommits} commit(s)`,
    footerActions: [
      linkButton("View Diff", `${projectUrl}/compare/${before}...${after}`),
    ],
  });

  // Commit table
  blocks.push(...buildCommitTable(commits));

  // BadgeGroupBlock
  blocks.push({
    type: "badge-group",
    id: "gl-push-badges",
    badges: [
      { label: branch, color: GITLAB_ACCENT },
      { label: `${totalCommits} commit(s)`, color: GITLAB_ACCENT },
    ],
  });

  const content = `[${project}] ${userName} pushed ${totalCommits} commit(s) to ${branch}`;
  return buildResult(content, blocks, "info");
}

function handleMergeRequest(
  data: Record<string, unknown>,
): WebhookFormatterResult {
  const oa = (data.object_attributes ?? {}) as Record<string, unknown>;
  const action = getString(oa, "action");
  const iid = getNumber(oa, "iid");
  const title = truncate(getString(oa, "title"), MAX_TITLE);
  const description = getString(oa, "description");
  const url = getString(oa, "url");
  const project = getString(data, "project", "path_with_namespace");
  const userName = getString(data, "user", "name");
  const sourceBranch = getString(oa, "source_branch");
  const targetBranch = getString(oa, "target_branch");
  const labels = getArray(data, "labels");
  const assignees = getArray(data, "assignees");
  const reviewers = getArray(data, "reviewers");

  const variant = mrVariant(action);
  const blocks: Array<Record<string, unknown>> = [];

  // Action description
  let actionDesc = action;
  if (action === "open") actionDesc = "opened";
  else if (action === "merge") actionDesc = "merged";
  else if (action === "close") actionDesc = "closed";
  else if (action === "approved") actionDesc = "approved";
  else if (action === "update") actionDesc = "updated";

  // Card title — special case for approved
  const cardTitle =
    action === "approved"
      ? truncate(`MR !${iid} Approved`, MAX_TITLE)
      : truncate(`MR !${iid}: ${title}`, MAX_TITLE);

  // Card body
  let body = `${userName} ${actionDesc}`;
  if (action === "open" && description) {
    body += `\n\n> ${truncate(description, MAX_BODY)}`;
  }

  blocks.push({
    type: "card",
    id: "gl-mr-card",
    title: cardTitle,
    subtitle: project,
    body,
    footerActions: [linkButton("View MR", url)],
  });

  // SectionBlock: source/target branch, assignees, reviewers
  const fields: string[] = [];
  if (sourceBranch) fields.push(`**Source:** ${sourceBranch}`);
  if (targetBranch) fields.push(`**Target:** ${targetBranch}`);
  if (assignees.length > 0) {
    const names = assignees
      .slice(0, MAX_REVIEWERS)
      .map((a) => getString(a, "name") || getString(a, "username"))
      .filter(Boolean)
      .join(", ");
    if (names) fields.push(`**Assignees:** ${names}`);
  }
  if (reviewers.length > 0) {
    const names = reviewers
      .slice(0, MAX_REVIEWERS)
      .map((r) => getString(r, "name") || getString(r, "username"))
      .filter(Boolean)
      .join(", ");
    if (names) fields.push(`**Reviewers:** ${names}`);
  }
  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gl-mr-fields",
      fields,
    });
  }

  // BadgeGroupBlock for labels
  if (labels.length > 0) {
    const badges = buildLabelBadges(labels);
    if (badges.length > 0) {
      blocks.push({
        type: "badge-group",
        id: "gl-mr-labels",
        badges,
      });
    }
  }

  const content = `[${project}] ${userName} ${actionDesc} MR !${iid}: ${title}`;
  return buildResult(content, blocks, variant);
}

function handleIssue(data: Record<string, unknown>): WebhookFormatterResult {
  const oa = (data.object_attributes ?? {}) as Record<string, unknown>;
  const action = getString(oa, "action");
  const iid = getNumber(oa, "iid");
  const title = truncate(getString(oa, "title"), MAX_TITLE);
  const description = getString(oa, "description");
  const url = getString(oa, "url");
  const project = getString(data, "project", "path_with_namespace");
  const userName = getString(data, "user", "name");
  const labels = getArray(data, "labels");

  const variant = issueVariant(action);
  const blocks: Array<Record<string, unknown>> = [];

  let actionDesc = action;
  if (action === "open") actionDesc = "opened";
  else if (action === "close") actionDesc = "closed";
  else if (action === "update") actionDesc = "updated";
  else if (action === "reopen") actionDesc = "reopened";

  let body = `${userName} ${actionDesc}`;
  if (action === "open" && description) {
    body += `\n\n> ${truncate(description, MAX_BODY)}`;
  }

  blocks.push({
    type: "card",
    id: "gl-issue-card",
    title: truncate(`Issue #${iid}: ${title}`, MAX_TITLE),
    subtitle: project,
    body,
    footerActions: [linkButton("View Issue", url)],
  });

  // BadgeGroupBlock for labels
  if (labels.length > 0) {
    const badges = buildLabelBadges(labels);
    if (badges.length > 0) {
      blocks.push({
        type: "badge-group",
        id: "gl-issue-labels",
        badges,
      });
    }
  }

  const content = `[${project}] ${userName} ${actionDesc} Issue #${iid}: ${title}`;
  return buildResult(content, blocks, variant);
}

function handleNote(data: Record<string, unknown>): WebhookFormatterResult {
  const oa = (data.object_attributes ?? {}) as Record<string, unknown>;
  const noteableType = getString(oa, "noteable_type");
  const note = getString(oa, "note");
  const noteUrl = getString(oa, "url");
  const project = getString(data, "project", "path_with_namespace");
  const userName = getString(data, "user", "name");

  const blocks: Array<Record<string, unknown>> = [];
  let cardTitle = "Comment";
  let contentTarget: string;

  switch (noteableType) {
    case "MergeRequest": {
      const mr = (data.merge_request ?? {}) as Record<string, unknown>;
      const mrIid = getNumber(mr, "iid");
      const mrTitle = truncate(getString(mr, "title"), MAX_TITLE);
      cardTitle = truncate(`Comment on MR !${mrIid}: ${mrTitle}`, MAX_TITLE);
      contentTarget = `MR !${mrIid}`;
      break;
    }
    case "Issue": {
      const issue = (data.issue ?? {}) as Record<string, unknown>;
      const issueIid = getNumber(issue, "iid");
      const issueTitle = truncate(getString(issue, "title"), MAX_TITLE);
      cardTitle = truncate(
        `Comment on Issue #${issueIid}: ${issueTitle}`,
        MAX_TITLE,
      );
      contentTarget = `Issue #${issueIid}`;
      break;
    }
    case "Commit": {
      const commit = (data.commit ?? {}) as Record<string, unknown>;
      const commitId = getString(commit, "id");
      cardTitle = truncate(
        `Comment on commit ${shortSha(commitId)}`,
        MAX_TITLE,
      );
      contentTarget = `commit ${shortSha(commitId)}`;
      break;
    }
    default:
      contentTarget = noteableType || "item";
  }

  const body = `${userName} commented:\n> ${truncate(note, MAX_BODY)}`;

  blocks.push({
    type: "card",
    id: "gl-note-card",
    title: cardTitle,
    subtitle: project,
    body,
    footerActions: [linkButton("View Comment", noteUrl)],
  });

  const content = `[${project}] ${userName} commented on ${contentTarget}`;
  return buildResult(content, blocks, "default");
}

function handlePipeline(data: Record<string, unknown>): WebhookFormatterResult {
  const oa = (data.object_attributes ?? {}) as Record<string, unknown>;
  const pipelineId = getNumber(oa, "id");
  const status = getString(oa, "status");
  const ref = getString(oa, "ref");
  const sha = getString(oa, "sha");
  const duration = getNumber(oa, "duration");
  const source = getString(oa, "source");
  const project = getString(data, "project", "path_with_namespace");
  const projectUrl = getString(data, "project", "web_url");
  const userName = getString(data, "user", "name");
  const builds = getArray(data, "builds");

  const severity = pipelineStatusToSeverity(status);
  const variant: ContainerVariant = severity === "info" ? "info" : severity;

  // Status display text
  let statusText = status;
  if (status === "success") statusText = "Passed";
  else if (status === "failed") statusText = "Failed";
  else if (status === "canceled") statusText = "Cancelled";
  else if (status === "running") statusText = "Running";
  else if (status === "pending") statusText = "Pending";
  else if (status === "skipped") statusText = "Skipped";

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gl-pipeline-alert",
    severity,
    title: `Pipeline ${statusText}`,
    text: `Pipeline **#${pipelineId}** ${statusText.toLowerCase()} on branch \`${branchFromRef(ref)}\``,
  });

  // StepperBlock from builds
  if (builds.length > 0) {
    const stages = buildPipelineStages(builds);
    if (stages.length > 0) {
      // currentStep: index of first non-completed stage
      let currentStep = stages.findIndex((s) => s.status !== "completed");
      if (currentStep === -1) currentStep = stages.length - 1;

      blocks.push({
        type: "stepper",
        id: "gl-pipeline-stages",
        steps: stages.map((s) => ({
          label: s.name,
          description: s.description,
          status: s.status,
        })),
        currentStep,
      });
    }
  }

  // SectionBlock with pipeline details
  const fields: string[] = [];
  if (pipelineId != null) fields.push(`**Pipeline:** #${pipelineId}`);
  if (ref) fields.push(`**Branch:** ${branchFromRef(ref)}`);
  if (sha) fields.push(`**Commit:** ${shortSha(sha)}`);
  if (duration != null)
    fields.push(`**Duration:** ${formatDuration(duration)}`);
  if (userName) fields.push(`**Triggered by:** ${userName}`);
  if (source) fields.push(`**Source:** ${source}`);

  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gl-pipeline-fields",
      fields,
    });
  }

  // ActionsBlock
  blocks.push({
    type: "actions",
    id: "gl-pipeline-actions",
    elements: [
      linkButton("View Pipeline", `${projectUrl}/-/pipelines/${pipelineId}`),
    ],
  });

  const content = `[${project}] Pipeline #${pipelineId} ${statusText.toLowerCase()} on ${branchFromRef(ref)}`;
  return buildResult(content, blocks, variant);
}

function handleRelease(data: Record<string, unknown>): WebhookFormatterResult {
  const tag = getString(data, "tag");
  const name = getString(data, "name");
  const description = getString(data, "description");
  const url = getString(data, "url");
  const project = getString(data, "project", "path_with_namespace");

  const blocks: Array<Record<string, unknown>> = [];

  // Card title: "Release {tag}" + optional name
  let cardTitle = `Release ${tag}`;
  if (name && name !== tag) {
    cardTitle += ` \u2014 ${name}`;
  }

  // CardBlock
  const cardBlock: Record<string, unknown> = {
    type: "card",
    id: "gl-release-card",
    title: truncate(cardTitle, MAX_TITLE),
    subtitle: project,
    footerActions: [linkButton("View Release", url)],
  };
  if (description) {
    cardBlock.body = truncate(description, MAX_RELEASE_BODY);
  }
  blocks.push(cardBlock);

  // BadgeGroupBlock for tag
  if (tag) {
    blocks.push({
      type: "badge-group",
      id: "gl-release-badges",
      badges: [{ label: tag, color: GITLAB_ACCENT }],
    });
  }

  const content = `[${project}] Release ${tag}${name && name !== tag ? ` \u2014 ${name}` : ""}`;
  return buildResult(content, blocks, "success");
}

function handleDeployment(
  data: Record<string, unknown>,
): WebhookFormatterResult {
  const status = getString(data, "status");
  const environment = getString(data, "environment");
  const userName = getString(data, "user", "name");
  const sha = getString(data, "sha") || getString(data, "commit_url");
  const deployableUrl = getString(data, "deployable_url");
  const project = getString(data, "project", "path_with_namespace");

  const variant = deploymentVariant(status);

  // Status display text
  let statusText = status;
  if (status === "success") statusText = "Succeeded";
  else if (status === "failed") statusText = "Failed";
  else if (status === "running") statusText = "Running";
  else if (status === "canceled") statusText = "Cancelled";

  const blocks: Array<Record<string, unknown>> = [];

  // AlertBlock
  blocks.push({
    type: "alert",
    id: "gl-deployment-alert",
    severity: pipelineStatusToSeverity(status),
    title: `Deployment ${statusText}`,
    text: environment
      ? `Deployment to **${environment}** ${statusText.toLowerCase()}`
      : `Deployment ${statusText.toLowerCase()}`,
  });

  // SectionBlock
  const fields: string[] = [];
  if (environment) fields.push(`**Environment:** ${environment}`);
  fields.push(`**Status:** ${statusText}`);
  if (userName) fields.push(`**User:** ${userName}`);
  if (sha) fields.push(`**Commit:** ${shortSha(sha)}`);

  if (fields.length > 0) {
    blocks.push({
      type: "section",
      id: "gl-deployment-fields",
      fields,
    });
  }

  // ActionsBlock
  if (deployableUrl) {
    blocks.push({
      type: "actions",
      id: "gl-deployment-actions",
      elements: [linkButton("View Deployment", deployableUrl)],
    });
  }

  const content = `[${project}] Deployment to ${environment || "unknown"} ${statusText.toLowerCase()}`;
  return buildResult(content, blocks, variant);
}

// --- Main formatter ---

export function formatGitlab(
  payload: unknown,
  meta?: FormatterMeta,
): WebhookFormatterResult {
  if (payload == null || typeof payload !== "object") {
    throw new Error("Invalid GitLab payload: expected non-null object");
  }

  const data = payload as Record<string, unknown>;
  const eventType = detectEventType(data, meta);

  switch (eventType) {
    case "push":
      return handlePush(data);
    case "merge_request":
      return handleMergeRequest(data);
    case "issue":
      return handleIssue(data);
    case "note":
      return handleNote(data);
    case "pipeline":
      return handlePipeline(data);
    case "release":
      return handleRelease(data);
    case "deployment":
      return handleDeployment(data);
    default:
      // Unknown event fallback
      return buildResult(
        `Received ${eventType} event from GitLab`,
        [
          {
            type: "alert",
            id: "gl-unknown-alert",
            severity: "info",
            title: `GitLab Event: ${eventType}`,
            text: `Received ${eventType} event`,
          },
        ],
        "info",
      );
  }
}
