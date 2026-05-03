/**
 * Local type stubs mirroring the OpenClaw Plugin SDK interfaces (v2026.4.11).
 *
 * These allow the plugin to compile standalone without depending on the
 * OpenClaw monorepo. Modeled after:
 *   - src/channels/plugins/types.plugin.ts
 *   - src/channels/plugins/types.adapters.ts
 *   - src/channels/plugins/types.core.ts
 *   - extensions/discord/src/channel.ts
 */

import type { TSchema } from "@sinclair/typebox";

// ─── Logger ──────────────────────────────────────────────────────────

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

// ─── Plugin API (provided by OpenClaw runtime) ──────────────────────

export interface PluginRuntime {
  channel: Record<string, unknown>;
  [key: string]: unknown;
}

export type PluginRegistrationMode =
  | "full"
  | "setup-only"
  | "setup-runtime"
  | "cli-metadata";

export type InternalHookHandler = (
  event: unknown,
  ctx: unknown,
) => unknown | Promise<unknown>;

export interface OpenClawPluginHookOptions {
  priority?: number;
}

export interface PluginAPI {
  id: string;
  config: Record<string, unknown>;
  pluginConfig?: Record<string, unknown>;
  logger: Logger;
  runtime: PluginRuntime;
  registrationMode: PluginRegistrationMode;
  rootDir?: string;
  version?: string;

  registerChannel(opts: { plugin: ChannelPlugin }): void;
  registerTool(tool: AgentToolDefinition): void;
  registerService(svc: ServiceDefinition): void;
  registerHook(
    events: string | string[],
    handler: InternalHookHandler,
    opts?: OpenClawPluginHookOptions,
  ): void;
  registerHttpRoute?(route: GatewayRouteDefinition): void;
  registerGatewayMethod?(method: unknown): void;
  registerGatewayRoute?(route: GatewayRouteDefinition): void;
  registerCli?(
    builder: (args: { program: unknown }) => void,
    opts: { commands: string[] },
  ): void;
  registerCommand?(cmd: CommandDefinition): void;
  on?(
    event: string,
    handler: (...args: unknown[]) => unknown,
    opts?: { priority?: number },
  ): void;
}

export interface ServiceDefinition {
  id: string;
  start: () => void | Promise<void>;
  stop: () => void | Promise<void>;
}

export interface GatewayRouteDefinition {
  method: string;
  path: string;
  auth?: "token" | "none" | "password";
  handler: (req: unknown, res: unknown) => Promise<void>;
}

export interface CommandDefinition {
  name: string;
  description: string;
  acceptsArgs?: boolean;
  requireAuth?: boolean;
  handler: (ctx: Record<string, unknown>) => { text: string };
}

// ─── Agent Tool (TypeBox-based) ─────────────────────────────────────

export interface AgentToolDefinition {
  name: string;
  description: string;
  parameters: TSchema;
  optional?: boolean;
  execute(
    id: string,
    params: Record<string, unknown>,
  ): Promise<AgentToolResult>;
}

export interface AgentToolResult {
  content: Array<
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: string }
  >;
}

// ─── OpenClaw Config (generic) ──────────────────────────────────────

export type OpenClawConfig = Record<string, unknown>;

// ─── Account & Config ───────────────────────────────────────────────

export interface AccountConfig {
  token: string;
  baseUrl: string;
  enabled: boolean;
  name?: string;
  accountId?: string;
  tokenSource?: string;
}

// ─── Channel Meta ───────────────────────────────────────────────────

export type ChatType = "direct" | "channel" | "thread";

export interface ChannelMeta {
  id: string;
  label: string;
  selectionLabel: string;
  docsPath: string;
  docsLabel?: string;
  blurb: string;
  order?: number;
  aliases?: string[];
  detailLabel?: string;
  systemImage?: string;
  preferOver?: string[];
}

// ─── Channel Capabilities ───────────────────────────────────────────

export interface ChannelCapabilities {
  chatTypes: Array<ChatType | "thread">;
  polls?: boolean;
  reactions?: boolean;
  threads?: boolean;
  media?: boolean;
  nativeCommands?: boolean;
  edit?: boolean;
  unsend?: boolean;
  reply?: boolean;
  effects?: boolean;
  groupManagement?: boolean;
  blockStreaming?: boolean;
}

// ─── Channel Account Snapshot ───────────────────────────────────────

export interface ChannelAccountSnapshot {
  accountId: string;
  name?: string;
  enabled?: boolean;
  configured?: boolean;
  running?: boolean;
  connected?: boolean;
  reconnectAttempts?: number;
  lastConnectedAt?: number | null;
  lastDisconnect?:
    | string
    | { at: number; status?: number; error?: string }
    | null;
  lastEventAt?: number | null;
  lastError?: string | null;
  lastStartAt?: number | null;
  lastStopAt?: number | null;
  tokenSource?: string;
  baseUrl?: string;
  linked?: boolean;
  restartPending?: boolean;
  healthState?: string;
  lastInboundAt?: number | null;
  lastOutboundAt?: number | null;
  lastMessageAt?: number | null;
  busy?: boolean;
  activeRuns?: number;
  lastRunActivityAt?: number | null;
  mode?: string;
  dmPolicy?: string;
  allowFrom?: unknown[];
  [key: string]: unknown;
}

// ─── Config Adapter ─────────────────────────────────────────────────

export interface ChannelConfigAdapter<ResolvedAccount = unknown> {
  listAccountIds(cfg: OpenClawConfig): string[];
  resolveAccount(
    cfg: OpenClawConfig,
    accountId?: string | null,
  ): ResolvedAccount;
  inspectAccount?(cfg: OpenClawConfig, accountId?: string | null): unknown;
  defaultAccountId?(cfg: OpenClawConfig): string;
  isConfigured?(account: ResolvedAccount, cfg: OpenClawConfig): boolean;
  describeAccount?(
    account: ResolvedAccount,
    cfg: OpenClawConfig,
  ): ChannelAccountSnapshot;
}

// ─── Outbound Adapter ───────────────────────────────────────────────

export interface OutboundDeliveryResult {
  ok: boolean;
  channel?: string;
  messageId?: string;
  error?: string;
  [key: string]: unknown;
}

export interface ChannelOutboundContext {
  cfg: OpenClawConfig;
  to: string;
  text: string;
  mediaUrl?: string;
  mediaLocalRoots?: readonly string[];
  audioAsVoice?: boolean;
  mediaAccess?: unknown;
  mediaReadFile?: (filePath: string) => Promise<Buffer>;
  gifPlayback?: boolean;
  forceDocument?: boolean;
  replyToId?: string | null;
  threadId?: string | number | null;
  accountId?: string | null;
  deps?: unknown;
  silent?: boolean;
  gatewayClientScopes?: readonly string[];
}

export type ChannelOutboundPayloadHint =
  | { kind: "approval-pending"; approvalKind: "exec" | "plugin" }
  | { kind: "approval-resolved"; approvalKind: "exec" | "plugin" };

export type ChannelOutboundTargetRef = {
  channel: string;
  to: string;
  accountId?: string | null;
  threadId?: string | number | null;
};

export interface ChannelOutboundAdapter {
  deliveryMode: "direct" | "gateway" | "hybrid";
  chunker?: ((text: string, limit: number) => string[]) | null;
  textChunkLimit?: number;
  shouldTreatDeliveredTextAsVisible?(params: {
    kind: "tool" | "block" | "final";
    text?: string;
  }): boolean;
  chunkerMode?: "text" | "markdown";
  sanitizeText?: (params: { text: string; payload: ReplyPayload }) => string;
  normalizePayload?: (params: { payload: ReplyPayload }) => ReplyPayload | null;
  shouldSkipPlainTextSanitization?: (params: {
    payload: ReplyPayload;
  }) => boolean;
  shouldSuppressLocalPayloadPrompt?: (params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    payload: ReplyPayload;
    hint?: ChannelOutboundPayloadHint;
  }) => boolean;
  beforeDeliverPayload?: (params: {
    cfg: OpenClawConfig;
    target: ChannelOutboundTargetRef;
    payload: ReplyPayload;
    hint?: ChannelOutboundPayloadHint;
  }) => Promise<void> | void;
  targetsMatchForReplySuppression?: (params: {
    originTarget: string;
    targetKey: string;
    targetThreadId?: string;
  }) => boolean;
  resolveTarget?(params: {
    cfg?: OpenClawConfig;
    to?: string;
    accountId?: string | null;
  }): { ok: true; to: string } | { ok: false; error: Error };
  sendText?(ctx: ChannelOutboundContext): Promise<OutboundDeliveryResult>;
  sendMedia?(ctx: ChannelOutboundContext): Promise<OutboundDeliveryResult>;
  sendPayload?(
    ctx: ChannelOutboundContext & { payload: ReplyPayload },
  ): Promise<OutboundDeliveryResult>;
}

// ─── Gateway Adapter ────────────────────────────────────────────────

export interface ChannelGatewayContext<ResolvedAccount = unknown> {
  cfg: OpenClawConfig;
  accountId: string;
  account: ResolvedAccount;
  runtime: unknown;
  abortSignal: AbortSignal;
  log?: ChannelLogSink;
  getStatus: () => ChannelAccountSnapshot;
  setStatus: (next: ChannelAccountSnapshot) => void;
  channelRuntime?: unknown;
}

export interface ChannelGatewayAdapter<ResolvedAccount = unknown> {
  startAccount?(ctx: ChannelGatewayContext<ResolvedAccount>): Promise<unknown>;
  stopAccount?(ctx: ChannelGatewayContext<ResolvedAccount>): Promise<void>;
}

export interface ChannelLogSink {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
  debug?(msg: string): void;
}

// ─── Security Adapter ───────────────────────────────────────────────

export interface ChannelSecurityDmPolicy {
  policy: string;
  allowFrom?: Array<string | number> | null;
  policyPath?: string;
  allowFromPath: string;
  approveHint: string;
  normalizeEntry?: (raw: string) => string;
}

export interface ChannelSecurityContext<ResolvedAccount = unknown> {
  cfg: OpenClawConfig;
  accountId?: string | null;
  account: ResolvedAccount;
}

export interface ChannelSecurityAdapter<ResolvedAccount = unknown> {
  resolveDmPolicy?(
    ctx: ChannelSecurityContext<ResolvedAccount>,
  ): ChannelSecurityDmPolicy | null;
  collectWarnings?(
    ctx: ChannelSecurityContext<ResolvedAccount>,
  ): string[] | Promise<string[]>;
}

// ─── Streaming Adapter ──────────────────────────────────────────────

export interface ChannelStreamingAdapter {
  blockStreamingCoalesceDefaults?: {
    minChars: number;
    idleMs: number;
  };
}

// ─── Threading Adapter ──────────────────────────────────────────────

export interface ChannelThreadingAdapter {
  resolveReplyToMode?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    chatType?: string | null;
  }): "off" | "first" | "all";
}

// ─── Directory Adapter ──────────────────────────────────────────────

export interface ChannelDirectoryEntry {
  kind: "user" | "group" | "channel";
  id: string;
  name?: string;
  handle?: string;
  avatarUrl?: string;
  rank?: number;
  raw?: unknown;
}

export interface ChannelDirectoryListParams {
  cfg: OpenClawConfig;
  accountId?: string | null;
  query?: string | null;
  limit?: number | null;
  runtime: unknown;
}

export interface ChannelDirectoryAdapter {
  self?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    runtime: unknown;
  }): Promise<ChannelDirectoryEntry | null>;
  listPeers?(
    params: ChannelDirectoryListParams,
  ): Promise<ChannelDirectoryEntry[]>;
  listPeersLive?(
    params: ChannelDirectoryListParams,
  ): Promise<ChannelDirectoryEntry[]>;
  listGroups?(
    params: ChannelDirectoryListParams,
  ): Promise<ChannelDirectoryEntry[]>;
  listGroupsLive?(
    params: ChannelDirectoryListParams,
  ): Promise<ChannelDirectoryEntry[]>;
}

// ─── Messaging Adapter ──────────────────────────────────────────────

export interface ChannelMessagingAdapter {
  normalizeTarget?(raw: string): string | undefined;
  targetResolver?: {
    looksLikeId?(raw: string, normalized?: string): boolean;
    hint?: string;
  };
}

// ─── Actions Adapter ────────────────────────────────────────────────

export type ChannelMessageActionName =
  | "send"
  | "reply"
  | "edit"
  | "delete"
  | "react"
  | "unreact"
  | "pin"
  | "unpin"
  | "sendWithEffect"
  | "thread-create"
  | "thread-list"
  | "thread-reply"
  | "sendAttachment"
  | "search"
  | "list-pins";

export interface ChannelMessageActionContext {
  channel: string;
  action: ChannelMessageActionName;
  cfg: OpenClawConfig;
  params: Record<string, unknown>;
  accountId?: string | null;
  dryRun?: boolean;
}

export type ChannelMessageCapability =
  | "interactive"
  | "buttons"
  | "cards"
  | "components"
  | "blocks";

export interface ChannelMessageToolSchemaContribution {
  properties: Record<string, TSchema>;
  visibility?: "current-channel" | "all-configured";
}

export interface ChannelMessageToolDiscovery {
  actions?: readonly ChannelMessageActionName[] | null;
  capabilities?: readonly ChannelMessageCapability[] | null;
  schema?:
    | ChannelMessageToolSchemaContribution
    | ChannelMessageToolSchemaContribution[]
    | null;
}

export interface ChannelMessageActionDiscoveryContext {
  cfg: OpenClawConfig;
  currentChannelId?: string | null;
  currentChannelProvider?: string | null;
  currentThreadTs?: string | null;
  currentMessageId?: string | number | null;
}

export interface ChannelMessageActionAdapter {
  describeMessageTool(
    params: ChannelMessageActionDiscoveryContext,
  ): ChannelMessageToolDiscovery | null | undefined;
  supportsAction?(params: { action: ChannelMessageActionName }): boolean;
  handleAction?(ctx: ChannelMessageActionContext): Promise<AgentToolResult>;
}

// ─── Agent Prompt Adapter ───────────────────────────────────────────

export interface ChannelAgentPromptAdapter {
  messageToolHints?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
  }): string[];
  messageToolCapabilities?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
  }): string[] | undefined;
  reactionGuidance?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
  }): { level: "minimal" | "extensive"; channelLabel?: string } | undefined;
}

// ─── Groups Adapter ─────────────────────────────────────────────────

export interface ChannelGroupContext {
  cfg: OpenClawConfig;
  groupId?: string | null;
  groupChannel?: string | null;
  groupSpace?: string | null;
  accountId?: string | null;
  senderId?: string | null;
}

export interface ChannelGroupAdapter {
  resolveRequireMention?(params: ChannelGroupContext): boolean | undefined;
}

// ─── Status Adapter ─────────────────────────────────────────────────

export interface ChannelStatusAdapter<ResolvedAccount = unknown> {
  defaultRuntime?: ChannelAccountSnapshot;
  collectStatusIssues?(accounts: ChannelAccountSnapshot[]): Array<{
    channel: string;
    accountId: string;
    kind: string;
    message: string;
    fix?: string;
  }>;
  buildChannelSummary?(params: {
    account: ResolvedAccount;
    cfg: OpenClawConfig;
    snapshot: ChannelAccountSnapshot;
  }): Record<string, unknown>;
  probeAccount?(params: {
    account: ResolvedAccount;
    timeoutMs: number;
    cfg: OpenClawConfig;
  }): Promise<unknown>;
  buildAccountSnapshot?(params: {
    account: ResolvedAccount;
    cfg: OpenClawConfig;
    runtime?: ChannelAccountSnapshot;
    probe?: unknown;
  }): ChannelAccountSnapshot;
}

// ─── Setup Adapter ──────────────────────────────────────────────────

export interface ChannelSetupAdapter {
  applyAccountConfig(params: {
    cfg: OpenClawConfig;
    accountId: string;
    input: Record<string, unknown>;
  }): OpenClawConfig;
  validateInput?(params: {
    cfg: OpenClawConfig;
    accountId: string;
    input: Record<string, unknown>;
  }): string | null;
}

// ─── Pairing Adapter ────────────────────────────────────────────────

export interface ChannelPairingAdapter {
  idLabel: string;
  normalizeAllowEntry?(entry: string): string;
  notifyApproval?(params: { cfg: OpenClawConfig; id: string }): Promise<void>;
}

// ─── Conversation Binding Support ──────────────────────────────────

export interface ChannelConversationBindingSupport {
  supportsCurrentConversationBinding?: boolean;
}

// ─── Config Schema ─────────────────────────────────────────────────

export interface ChannelConfigRuntimeIssue {
  path?: Array<string | number>;
  message?: string;
  code?: string;
  [key: string]: unknown;
}

export type ChannelConfigRuntimeParseResult =
  | { success: true; data: unknown }
  | { success: false; issues: ChannelConfigRuntimeIssue[] };

export interface ChannelConfigRuntimeSchema {
  safeParse: (value: unknown) => ChannelConfigRuntimeParseResult;
}

export interface ChannelConfigUiHint {
  label?: string;
  help?: string;
  advanced?: boolean;
  secret?: boolean;
}

export interface ChannelConfigSchema {
  schema: Record<string, unknown>;
  uiHints?: Record<string, ChannelConfigUiHint>;
  runtime?: ChannelConfigRuntimeSchema;
}

// ─── Channel Plugin (the main contract) ─────────────────────────────

export interface ChannelPlugin<ResolvedAccount = unknown> {
  id: string;
  meta: ChannelMeta;
  capabilities: ChannelCapabilities;

  // Reload trigger
  reload?: { configPrefixes: string[] };

  // Config schema (optional runtime validation)
  configSchema?: ChannelConfigSchema;

  // Config adapter (required)
  config: ChannelConfigAdapter<ResolvedAccount>;

  // Optional adapters
  setup?: ChannelSetupAdapter;
  pairing?: ChannelPairingAdapter;
  security?: ChannelSecurityAdapter<ResolvedAccount>;
  groups?: ChannelGroupAdapter;
  outbound?: ChannelOutboundAdapter;
  gateway?: ChannelGatewayAdapter<ResolvedAccount>;
  streaming?: ChannelStreamingAdapter;
  threading?: ChannelThreadingAdapter;
  messaging?: ChannelMessagingAdapter;
  agentPrompt?: ChannelAgentPromptAdapter;
  directory?: ChannelDirectoryAdapter;
  actions?: ChannelMessageActionAdapter;
  status?: ChannelStatusAdapter<ResolvedAccount>;
  conversationBindings?: ChannelConversationBindingSupport;
  approvalCapability?: ChannelApprovalAdapter;
}

// ─── Approval System ───────────────────────────────────────────────

export interface ChannelApprovalForwardTarget {
  channel: string;
  to: string;
  accountId?: string | null;
  threadId?: string | number | null;
  source?: "session" | "target";
}

export interface ChannelApprovalDeliveryAdapter {
  hasConfiguredDmRoute?(params: { cfg: OpenClawConfig }): boolean;
  shouldSuppressForwardingFallback?(params: {
    cfg: OpenClawConfig;
    target: ChannelApprovalForwardTarget;
    request: ExecApprovalRequest;
  }): boolean;
}

export type ChannelActionAvailabilityState =
  | { kind: "enabled" }
  | { kind: "disabled" }
  | { kind: "unsupported" };

export type ChannelApprovalKind = "exec" | "plugin";

export type ChannelApprovalNativeSurface = "origin" | "approver-dm";

export interface ChannelApprovalNativeTarget {
  to: string;
  threadId?: string | number | null;
}

export type ChannelApprovalNativeDeliveryPreference =
  | ChannelApprovalNativeSurface
  | "both";

export interface ChannelApprovalNativeDeliveryCapabilities {
  enabled: boolean;
  preferredSurface: ChannelApprovalNativeDeliveryPreference;
  supportsOriginSurface: boolean;
  supportsApproverDmSurface: boolean;
  notifyOriginWhenDmOnly?: boolean;
}

export type ChannelApprovalNativeRequest =
  | ExecApprovalRequest
  | PluginApprovalRequest;

export interface ChannelApprovalNativeAdapter {
  describeDeliveryCapabilities(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeDeliveryCapabilities;
  resolveOriginTarget?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }):
    | ChannelApprovalNativeTarget
    | null
    | Promise<ChannelApprovalNativeTarget | null>;
  resolveApproverDmTargets?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
    approvalKind: ChannelApprovalKind;
    request: ChannelApprovalNativeRequest;
  }): ChannelApprovalNativeTarget[] | Promise<ChannelApprovalNativeTarget[]>;
}

export interface ExecApprovalRequestPayload {
  command: string;
  commandPreview?: string | null;
  commandArgv?: string[];
  envKeys?: string[];
  cwd?: string | null;
  host?: string | null;
  security?: string | null;
  ask?: string | null;
  agentId?: string | null;
  sessionKey?: string | null;
  turnSourceChannel?: string | null;
  turnSourceTo?: string | null;
  turnSourceAccountId?: string | null;
  turnSourceThreadId?: string | number | null;
}

export interface ExecApprovalRequest {
  id: string;
  request: ExecApprovalRequestPayload;
  createdAtMs: number;
  expiresAtMs: number;
}

export type ExecApprovalDecision = "allow-once" | "allow-always" | "deny";

export interface ExecApprovalResolved {
  id: string;
  decision: ExecApprovalDecision;
  resolvedBy?: string | null;
  ts: number;
  request?: ExecApprovalRequestPayload;
}

export interface PluginApprovalRequestPayload {
  pluginId?: string | null;
  title: string;
  description: string;
  severity?: "info" | "warning" | "critical" | null;
  toolName?: string | null;
  toolCallId?: string | null;
  agentId?: string | null;
  sessionKey?: string | null;
  turnSourceChannel?: string | null;
  turnSourceTo?: string | null;
  turnSourceAccountId?: string | null;
  turnSourceThreadId?: string | number | null;
}

export interface PluginApprovalRequest {
  id: string;
  request: PluginApprovalRequestPayload;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface PluginApprovalResolved {
  id: string;
  decision: ExecApprovalDecision;
  resolvedBy?: string | null;
  ts: number;
  request?: PluginApprovalRequestPayload;
}

export interface ReplyPayload {
  text: string;
  components?: {
    container?: { variant?: string; [key: string]: unknown };
    blocks: unknown[];
    [key: string]: unknown;
  };
}

export interface ChannelApprovalRenderAdapter {
  exec?: {
    buildPendingPayload?(params: {
      cfg: OpenClawConfig;
      request: ExecApprovalRequest;
      target: ChannelApprovalForwardTarget;
      nowMs: number;
    }): ReplyPayload | null;
    buildResolvedPayload?(params: {
      cfg: OpenClawConfig;
      resolved: ExecApprovalResolved;
      target: ChannelApprovalForwardTarget;
    }): ReplyPayload | null;
  };
  plugin?: {
    buildPendingPayload?(params: {
      cfg: OpenClawConfig;
      request: PluginApprovalRequest;
      target: ChannelApprovalForwardTarget;
      nowMs: number;
    }): ReplyPayload | null;
    buildResolvedPayload?(params: {
      cfg: OpenClawConfig;
      resolved: PluginApprovalResolved;
      target: ChannelApprovalForwardTarget;
    }): ReplyPayload | null;
  };
}

export interface ChannelApprovalAdapter {
  delivery?: ChannelApprovalDeliveryAdapter;
  render?: ChannelApprovalRenderAdapter;
  native?: ChannelApprovalNativeAdapter;
}

// ─── Commune-specific types (not part of SDK) ───────────────────────

export interface InboundMessage {
  id: string;
  channelId: string;
  serverId?: string;
  threadId?: string;
  authorId: string;
  authorName: string;
  content: string;
  timestamp: string;
  isDM: boolean;
  isThread: boolean;
  mentionsAgent: boolean;
  attachments?: Attachment[];
  replyTo?: string;
  nonce?: string;
  /** True if this message represents a reaction event. */
  isReaction?: boolean;
  /** True if reaction was added, false if removed. Only set when isReaction is true. */
  reactionAdded?: boolean;
  /** True if this is a component interaction (button click, select, etc.) */
  isComponentInteraction?: boolean;
  /** The action identifier from the component element */
  interactionAction?: string;
  /** The kind of interaction */
  interactionKind?:
    | "button"
    | "select"
    | "modal-submit"
    | "text-input"
    | "checkbox"
    | "button-group";
  /** Values from select/button-group interactions */
  interactionValues?: string[];
  /** Fields from modal-submit interactions */
  interactionFields?: Record<string, string>;
  /** The original message ID that contained the component */
  interactionMessageId?: string;
}

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
}

export type ArtifactType = "html" | "markdown" | "json" | "image" | "text";

export interface CreateArtifactOptions {
  serverId: string;
  /** F065: channel scope. Mutually exclusive with `categoryId`. */
  channelId?: string;
  /** F065: category scope. Mutually exclusive with `channelId`. */
  categoryId?: string;
  type: ArtifactType;
  title: string;
  content: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}

// ─── F064: file-upload artifact path ────────────────────────────────
//
// Mirrored from packages/types/src/agent.ts per the plugin's
// standalone-compile contract (see meta-version.ts header). Keep this
// block in sync with that file when F064 evolves (new MIME types, etc.).

/** F064: MIME types accepted by `POST /api/v1/artifacts/upload`. */
export const SUPPORTED_UPLOAD_MIME_TYPES: readonly string[] = [
  "text/markdown",
  "text/html",
  "application/json",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
];

/**
 * F064: lower-case, strip parameters, trim. Shared between MIME lookup
 * and the client-side allowlist check in `uploadArtifactFile`.
 */
export function normalizeMimeType(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase().split(";")[0] ?? "";
}

/**
 * F064: infer an `ArtifactType` from a file's reported MIME and filename.
 * Returns `null` for unsupported inputs. MIME is consulted first; filename
 * extension is the fallback when the runtime reports a generic MIME.
 */
export function inferArtifactTypeFromMime(
  mime: string | null | undefined,
  filename: string,
): ArtifactType | null {
  const normalizedMime = normalizeMimeType(mime);
  const ext = filename.includes(".")
    ? "." + filename.split(".").pop()!.toLowerCase()
    : "";

  if (
    normalizedMime === "text/markdown" ||
    ext === ".md" ||
    ext === ".markdown"
  ) {
    return "markdown";
  }
  if (normalizedMime === "text/html" || ext === ".html" || ext === ".htm") {
    return "html";
  }
  if (normalizedMime === "application/json" || ext === ".json") {
    return "json";
  }
  if (normalizedMime === "text/plain" || ext === ".txt") {
    return "text";
  }
  if (
    normalizedMime.startsWith("image/") ||
    ext === ".png" ||
    ext === ".jpg" ||
    ext === ".jpeg" ||
    ext === ".gif" ||
    ext === ".webp" ||
    ext === ".svg"
  ) {
    return "image";
  }
  return null;
}

/**
 * F064: OpenClaw-native file-input shape carried into the plugin. The
 * runtime decodes `base64EncodedContent` into bytes, wraps in a Blob, and
 * posts to `/api/v1/artifacts/upload` as multipart form data.
 */
export interface UploadArtifactFileOptions {
  serverId: string;
  /** F065: channel scope. Mutually exclusive with `categoryId`. */
  channelId?: string;
  /** F065: category scope. Mutually exclusive with `channelId`. */
  categoryId?: string;
  title?: string;
  summary?: string;
  file: {
    mimeType: string;
    base64EncodedContent: string;
    filename: string;
  };
}

export interface Artifact {
  id: string;
  type: ArtifactType;
  title: string;
  content: string;
  summary?: string;
  /** F065: channel scope. Exactly one of `channelId`/`categoryId` may be set; both null = server-wide. */
  channelId?: string | null;
  /** F065: category scope. Mutually exclusive with `channelId`. */
  categoryId?: string | null;
  createdAt: string;
  updatedAt: string;
  /** F063: monotonically-increasing version count (undefined for pre-F063 reads). */
  versionCount?: number;
  /** F063: collaboration mode — currently always "solo" for Phase A. */
  collaborationMode?: "solo" | "live";
}

export interface ListArtifactsOptions {
  serverId: string;
  /** F065: filter by channel scope. Mutually exclusive with `categoryId`. */
  channelId?: string;
  /** F065: filter by category scope. Mutually exclusive with `channelId`. */
  categoryId?: string;
  search?: string;
  type?: ArtifactType;
  limit?: number;
}

export interface ArtifactSummary {
  id: string;
  type: ArtifactType;
  title: string;
  summary?: string;
  authorId: string;
  channelId: string | null;
  /** F065: category scope. Mutually exclusive with `channelId`. */
  categoryId: string | null;
  createdAt: string;
}

// ─── F063: Artifact editing (update/versions/lock) ──────────────────

/**
 * Structured changes for PUT /artifacts/:id. Every field is optional;
 * the save path rejects an empty payload server-side. Set `content` to
 * trigger a new `artifact_versions` row; metadata-only saves do not.
 */
export interface UpdateArtifactChanges {
  title?: string;
  summary?: string;
  content?: string;
  metadata?: Record<string, unknown>;
  pinned?: boolean;
}

/**
 * One row from GET /artifacts/:id/versions — metadata only, no content.
 */
export interface ArtifactVersion {
  id: string;
  artifactId: string;
  versionNumber: number;
  authorId: string;
  createdAt: string;
  title?: string;
  summary?: string;
  contentBytes?: number;
}

/**
 * GET /artifacts/:id/versions/:versionId response — version metadata plus
 * the full historical content snapshot.
 */
export interface ArtifactVersionWithContent extends ArtifactVersion {
  content: string;
}

/**
 * Current soft-lock holder, as returned by POST /artifacts/:id/lock and
 * observed in `artifact:lock_acquired` WS events.
 */
export interface ArtifactEditLock {
  artifactId: string;
  editorId: string;
  acquiredAt: string;
  /** Milliseconds until the Redis lock key expires. */
  pttl: number;
}

/**
 * WS event payloads — piggyback on the `server:{serverId}:messages` channel.
 * Discriminated by `type`.
 */
export interface ArtifactLockAcquiredEvent {
  type: "artifact:lock_acquired";
  artifactId: string;
  serverId?: string;
  channelId?: string | null;
  /** F065: category scope if the artifact is category-scoped. Mutually exclusive with `channelId`. */
  categoryId?: string | null;
  editorId: string;
  acquiredAt: string;
  pttl: number;
}

export interface ArtifactLockReleasedEvent {
  type: "artifact:lock_released";
  artifactId: string;
  serverId?: string;
  channelId?: string | null;
  /** F065: category scope if the artifact is category-scoped. Mutually exclusive with `channelId`. */
  categoryId?: string | null;
  editorId: string;
}

export interface ArtifactUpdatedEvent {
  type: "artifact:updated";
  artifactId: string;
  serverId?: string;
  channelId?: string | null;
  /** F065: category scope if the artifact is category-scoped. Mutually exclusive with `channelId`. */
  categoryId?: string | null;
  versionNumber: number;
  updatedAt: string;
  editorId: string;
  contentChanged: boolean;
}

export type ArtifactEvent =
  | ArtifactLockAcquiredEvent
  | ArtifactLockReleasedEvent
  | ArtifactUpdatedEvent;

export type EffectType =
  | "fireworks"
  | "hearts"
  | "thumbsUp"
  | "confetti"
  | "sparkles"
  | "spaghettiMonster"
  | "whaleAndPetunias"
  | "timeToPause"
  | "sparta"
  | "neversleeps";

// ─── Internal helpers ───────────────────────────────────────────────

export interface MessageTarget {
  type: "channel" | "dm" | "thread";
  id: string;
  serverId?: string;
  userId?: string;
}

export interface SendOptions {
  target: MessageTarget;
  content: string;
  fileIds?: string[];
  artifactIds?: string[]; // F058: reference existing artifacts
  nonce?: string;
  components?: unknown[];
  threadId?: string;
}

export interface SendResult {
  messageId: string;
  channelId: string;
  timestamp: string;
}

export interface StreamHandle {
  streamId: string;
  messageId: string;
  pushChunk(text: string): Promise<void>;
  pushComponent(component: ComponentEvent): Promise<void>;
  end(options?: { components?: unknown[] }): Promise<void>;
  abort(): Promise<void>;
}

export interface ComponentEvent {
  type:
    | "component:start"
    | "block:add"
    | "block:delta"
    | "block:end"
    | "component:end";
  data?: Record<string, unknown>;
}

export interface StreamOptions {
  target: MessageTarget;
  mode?: "rest" | "sse";
}

export interface ThreadResult {
  threadId: string;
  messageId: string;
}

export interface CreateThreadOptions {
  channelId: string;
  messageId: string;
  content: string;
  name?: string;
  fileIds?: string[];
}

export interface ReplyToThreadOptions {
  threadId: string;
  content: string;
  fileIds?: string[];
}

export interface ListThreadsOptions {
  channelId: string;
  limit?: number;
  includeArchived?: boolean;
}

export interface ThreadSummary {
  id: string;
  parentMessageId: string;
  channelId: string;
  replyCount: number;
  lastReplyAt: string | null;
  title?: string;
}

export interface ReactionOptions {
  messageId: string;
  emoji: string;
}

export interface EditMessageOptions {
  messageId: string;
  content: string;
  components?: unknown[];
}

export interface DirectoryParams {
  serverId?: string;
  limit?: number;
  cursor?: string;
}

export interface VoiceOptions {
  channelId: string;
}

// ─── ACP (Agent Communication Protocol) Types ───────────────────────

/**
 * Specification for a configured ACP binding that maps a Commune conversation
 * to a dedicated agent session.
 */
export interface ConfiguredAcpBindingSpec {
  channel: string;
  accountId: string;
  conversationId: string;
  parentConversationId?: string;
  agentId: string;
  acpAgentId?: string;
  mode: "persistent" | "oneshot";
  cwd?: string;
  backend?: string;
  label?: string;
}

/**
 * ACP binding configuration entry from the top-level `bindings[]` array
 * in openclaw.json.
 */
export interface AcpBindingConfig {
  type: "acp";
  agentId: string;
  match: {
    channel: "commune";
    accountId: string;
    peer: { kind: "channel" | "dm" | "thread"; id: string };
  };
  acp?: {
    mode?: "persistent" | "oneshot";
    label?: string;
    cwd?: string;
    backend?: string;
  };
}

/** Successful ACP binding resolution — conversation is bound to an ACP session. */
export interface AcpBindingRoute {
  bound: true;
  sessionKey: string;
  agentId: string;
  accountId: string;
  label?: string;
  spec: ConfiguredAcpBindingSpec;
}

/** No ACP binding matched for this conversation. */
export interface AcpBindingRouteNone {
  bound: false;
}

export type AcpBindingResult = AcpBindingRoute | AcpBindingRouteNone;
