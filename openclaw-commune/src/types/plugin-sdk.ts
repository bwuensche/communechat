/**
 * Local type stubs mirroring the OpenClaw Plugin SDK interfaces (v2026.3.14).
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

export interface PluginAPI {
  id: string;
  config: Record<string, unknown>;
  logger: Logger;
  runtime: PluginRuntime;

  registerChannel(opts: { plugin: ChannelPlugin }): void;
  registerTool(tool: AgentToolDefinition): void;
  registerService(svc: ServiceDefinition): void;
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
  replyToId?: string | null;
  threadId?: string | number | null;
  accountId?: string | null;
  deps?: unknown;
  silent?: boolean;
}

export interface ChannelOutboundAdapter {
  deliveryMode: "direct" | "gateway" | "hybrid";
  chunker?: ((text: string, limit: number) => string[]) | null;
  textChunkLimit?: number;
  resolveTarget?(params: {
    cfg?: OpenClawConfig;
    to?: string;
    accountId?: string | null;
  }): { ok: true; to: string } | { ok: false; error: Error };
  sendText?(ctx: ChannelOutboundContext): Promise<OutboundDeliveryResult>;
  sendMedia?(ctx: ChannelOutboundContext): Promise<OutboundDeliveryResult>;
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
  setStatus: (next: Partial<ChannelAccountSnapshot>) => void;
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

export interface ChannelMessageActionAdapter {
  listActions?(params: { cfg: OpenClawConfig }): ChannelMessageActionName[];
  handleAction?(ctx: ChannelMessageActionContext): Promise<AgentToolResult>;
}

// ─── Agent Prompt Adapter ───────────────────────────────────────────

export interface ChannelAgentPromptAdapter {
  messageToolHints?(params: {
    cfg: OpenClawConfig;
    accountId?: string | null;
  }): string[];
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

// ─── Channel Plugin (the main contract) ─────────────────────────────

export interface ChannelPlugin<ResolvedAccount = unknown> {
  id: string;
  meta: ChannelMeta;
  capabilities: ChannelCapabilities;

  // Reload trigger
  reload?: { configPrefixes: string[] };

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
  channelId: string;
  type: ArtifactType;
  title: string;
  content: string;
  summary?: string;
  metadata?: Record<string, unknown>;
}

export interface Artifact {
  id: string;
  type: ArtifactType;
  title: string;
  content: string;
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListArtifactsOptions {
  serverId: string;
  channelId?: string;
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
  createdAt: string;
}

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
