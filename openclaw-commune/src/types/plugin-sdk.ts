/**
 * Local type stubs mirroring the OpenClaw Plugin SDK interfaces.
 * These allow the plugin to compile standalone without depending on the OpenClaw monorepo.
 */

// ─── Logger ──────────────────────────────────────────────────────────

export interface Logger {
  debug(msg: string, meta?: Record<string, unknown>): void;
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

// ─── Plugin API (provided by OpenClaw runtime) ──────────────────────

export interface PluginAPI {
  registerChannel(plugin: ChannelPlugin): void;
  registerTool(tool: ToolDefinition): void;
  registerService(name: string, service: unknown): void;
  getConfig<T = unknown>(path: string): T | undefined;
  logger: Logger;
}

// ─── Account & Config ───────────────────────────────────────────────

export interface AccountConfig {
  token: string;
  baseUrl: string;
  enabled: boolean;
}

// ─── Send / Receive ─────────────────────────────────────────────────

export interface SendOptions {
  target: MessageTarget;
  content: string;
  fileIds?: string[];
  nonce?: string;
  components?: unknown[];
  threadId?: string;
}

export interface MessageTarget {
  type: "channel" | "dm" | "thread";
  id: string;
  /** Server ID, required for channel targets */
  serverId?: string;
  /** For DM targets, the recipient user ID */
  userId?: string;
}

export interface SendResult {
  messageId: string;
  channelId: string;
  timestamp: string;
}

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
}

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  url: string;
}

// ─── Streaming ──────────────────────────────────────────────────────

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

// ─── Threading ──────────────────────────────────────────────────────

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

// ─── Directory ──────────────────────────────────────────────────────

export interface Peer {
  id: string;
  username: string;
  displayName?: string;
  avatarUrl?: string;
  status?: "online" | "offline" | "idle" | "dnd";
}

export interface Group {
  id: string;
  name: string;
  type: "server" | "channel" | "dm";
  memberCount?: number;
  parentId?: string;
}

export interface DirectoryParams {
  serverId?: string;
  limit?: number;
  cursor?: string;
}

// ─── Actions ────────────────────────────────────────────────────────

export interface ReactionOptions {
  messageId: string;
  emoji: string;
}

export interface EditMessageOptions {
  messageId: string;
  content: string;
  components?: unknown[];
}

// ─── Artifacts ──────────────────────────────────────────────────────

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

// ─── Effects ────────────────────────────────────────────────────────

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

// ─── Voice (stub) ───────────────────────────────────────────────────

export interface VoiceOptions {
  channelId: string;
}

// ─── Tools ──────────────────────────────────────────────────────────

export interface ToolParameter {
  type: string;
  description: string;
  enum?: string[];
  required?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, ToolParameter>;
  execute(params: Record<string, unknown>): Promise<ToolResult>;
}

export interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

// ─── Channel Plugin (the main contract) ─────────────────────────────

export interface ChannelPluginCapabilities {
  text: boolean;
  media: boolean;
  threads: boolean;
  reactions: boolean;
  streaming: boolean;
  genui: boolean;
  voice: boolean;
  artifacts: boolean;
  effects: boolean;
}

export interface ChannelPlugin {
  id: string;
  meta: {
    name: string;
    description: string;
    icon?: string;
  };
  capabilities: ChannelPluginCapabilities;

  /** Lifecycle */
  connect(accountId: string): Promise<void>;
  disconnect(accountId: string): Promise<void>;

  /** Outbound messaging */
  sendText(options: SendOptions): Promise<SendResult>;
  sendMedia(options: SendOptions & { files: File[] }): Promise<SendResult>;

  /** Streaming */
  startStream(options: StreamOptions): Promise<StreamHandle>;

  /** Threading */
  createThread(options: CreateThreadOptions): Promise<ThreadResult>;
  replyToThread(options: ReplyToThreadOptions): Promise<SendResult>;

  /** Directory */
  self(accountId: string): Promise<Peer>;
  listPeers(params: DirectoryParams): Promise<Peer[]>;
  listGroups(params: DirectoryParams): Promise<Group[]>;

  /** Actions */
  addReaction(options: ReactionOptions): Promise<void>;
  removeReaction(options: ReactionOptions): Promise<void>;
  editMessage(options: EditMessageOptions): Promise<void>;
  deleteMessage(messageId: string): Promise<void>;
  pinMessage(messageId: string): Promise<void>;
  unpinMessage(messageId: string): Promise<void>;

  /** Event handler registration */
  onMessage(handler: (msg: InboundMessage) => void): void;
}
