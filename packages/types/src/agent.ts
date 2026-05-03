// F038: Agent-Tailored API Types

// ============ Compact Types (LLM-optimized) ============

/** Compact message format for agent consumption — no full author objects or UUIDs for authors */
export interface CompactMessage {
  id: string;
  content: string;
  authorName: string;
  authorId: string;
  createdAt: string; // ISO 8601
  editedAt?: string | null;
  threadCount?: number;
}

/** Compact participant summary */
export interface CompactParticipant {
  name: string;
  id: string;
  messageCount: number;
  lastMessageAt: string; // ISO 8601
}

/** Compact pinned message */
export interface CompactPin {
  id: string;
  content: string;
  authorName: string;
  pinnedAt: string;
}

/** Compact file attachment info */
export interface CompactFile {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  createdAt: string;
  uploaderName: string;
}

// ============ Agent Context API ============

/** Options for the Agent Context API */
export interface AgentContextOptions {
  /** Max messages to return (default 50) */
  limit?: number;
  /** What to include in the response */
  include?: AgentContextInclude[];
  /** Only return data since this timestamp (ISO 8601) */
  since?: string;
}

export type AgentContextInclude = "pins" | "files" | "participants" | "threads";

/** Response from the Agent Context API */
export interface AgentContextResponse {
  channel: {
    id: string;
    name: string;
    topic: string | null;
    type: string;
  };
  messages: CompactMessage[];
  /** Included if 'pins' in include */
  pins?: CompactPin[];
  /** Included if 'participants' in include */
  participants?: CompactParticipant[];
  /** Included if 'files' in include */
  recentFiles?: CompactFile[];
}

// ============ Cross-Channel Search API ============

/** Search mode for cross-channel search */
export type SearchMode = "keyword" | "semantic" | "hybrid";

/** Search options for agent cross-channel search */
export interface AgentSearchOptions {
  q: string;
  /** Search mode: keyword (FTS only), semantic (vector only), hybrid (both with RRF) */
  mode?: SearchMode;
  /** Filter to specific channel IDs */
  channelIds?: string[];
  /** Resolve channel names to IDs (alternative to channelIds) */
  channelNames?: string[];
  /** Username to filter by (resolved to userId) */
  from?: string;
  /** ISO 8601 date (YYYY-MM-DD) or datetime (YYYY-MM-DDTHH:mm:ssZ) — messages before this */
  before?: string;
  /** ISO 8601 date (YYYY-MM-DD) or datetime (YYYY-MM-DDTHH:mm:ssZ) — messages after this */
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
  limit?: number;
  offset?: number;
  /** Include faceted counts */
  includeFacets?: boolean;
  /** Filter to messages in a specific thread (F043) */
  inThread?: string;
}

/** Individual search result for agent */
export interface AgentSearchResult {
  message: CompactMessage;
  channelName: string;
  /** Plain text highlights (no HTML) */
  highlights: string[];
  /** Cosine similarity score (0-1, only present in semantic/hybrid mode) */
  similarity?: number;
  /** Result source type */
  resultType?: "message" | "artifact";
}

/** Search facet counts */
export interface SearchFacets {
  byChannel: Array<{ name: string; count: number }>;
  byAuthor: Array<{ name: string; count: number }>;
}

/** Response from agent search endpoint */
export interface AgentSearchResponse {
  total: number;
  results: AgentSearchResult[];
  facets?: SearchFacets;
}

// ============ Channel Activity API ============

/** Response from channel activity endpoint */
export interface ChannelActivityResponse {
  messageCount: number;
  participants: Array<{ name: string; id: string }>;
  hasMentions: boolean;
}

// ============ Agent Memory Store ============

/** A single agent memory entry */
export interface AgentMemoryEntry {
  key: string;
  value: unknown;
  createdAt: string;
  updatedAt: string;
}

/** Response from listing agent memory keys */
export interface AgentMemoryListResponse {
  keys: string[];
}

// ============ F045: Native Agent Integration ============

/** Actor type discriminator */
export type ActorType = "human" | "agent";

/** @deprecated Use `ActorType` instead */
export type UserType = ActorType;

/** Agent metadata stored as JSONB in agents table */
export interface AgentMeta {
  description?: string;
  capabilities?: string[];
}

/** Agent profile (public view) */
export interface AgentProfile {
  id: string;
  username: string;
  displayName: string | null;
  actorType: ActorType;
  ownerId: string;
  ownerUsername: string | null;
  ownerDisplayName: string | null;
  agentMeta: AgentMeta | null;
  avatarUrl: string | null;
  createdAt: string;
}

/** Response from agent creation -- includes one-time API token */
export interface AgentCreateResponse {
  agent: AgentProfile;
  token: ApiTokenCreateResponse;
}

/** Server agent settings */
export interface AgentServerSettings {
  agentsEnabled: boolean;
  maxAgentsPerUser: number;
}

/** API token scope */
export type ApiTokenScope =
  | "agent:status"
  | "agent:artifacts"
  | "messages:send"
  | "messages:read"
  | "channels:read"
  | "ws:connect"
  // F060: Governance scopes
  | "agents:manage"
  | "channels:manage"
  | "roles:manage"
  | "members:manage"
  | "server:manage"
  | "audit:read";

/** API token (public view — never includes full token or hash) */
export interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

/** Response from token creation — full token shown exactly once */
export interface ApiTokenCreateResponse {
  token: string;
  id: string;
  name: string;
  prefix: string;
  scopes: ApiTokenScope[];
  createdAt: string;
  expiresAt: string | null;
}

/** Artifact types */
export type ArtifactType =
  | "html"
  | "markdown"
  | "json"
  | "image"
  | "text"
  | "whiteboard";

/**
 * F066: max decoded size of a single Yjs update payload sent over the wire as
 * `artifact:wb_op`. Far below the 256 KB raw WS message ceiling but generous
 * enough for any single tldraw mutation. Shared so frontend, gateway, and CLI
 * agree on the rejection threshold.
 */
export const MAX_WB_UPDATE_BYTES = 64 * 1024;

/**
 * F066: Snapshot envelope persisted in `artifacts.content` for whiteboard
 * artifacts. `yjsState` is the authoritative CRDT state for resuming live
 * collaboration; `scene` is the rendered tldraw store JSON used for SSR
 * previews, agent inspection, and disaster recovery if the Yjs blob is
 * corrupt. When a board exceeds the 5 MB content cap, `scene` is dropped
 * but `yjsState` is preserved.
 */
export interface WhiteboardContentEnvelope {
  v: 1;
  yjsState: string;
  scene?: Record<string, unknown>;
  snapshotAt: string;
}

/**
 * F064: upload size cap for artifact file uploads. Matches the inline
 * `artifacts.content` 5 MB ceiling. Exported so the gateway route, the
 * web drop-zone, and the CLI share a single source of truth.
 */
export const MAX_ARTIFACT_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * F064: MIME types accepted by `POST /api/v1/artifacts/upload`. Shared
 * between the gateway route validator and the web client's drop-zone so
 * UI and server agree on what's uploadable.
 */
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
 * F064: Infer an `ArtifactType` from a file's reported MIME type and
 * filename. Returns `null` when the file is not a supported artifact source.
 *
 * MIME is consulted first; extension is the fallback when the browser
 * reports a generic type (e.g. `application/octet-stream`). This mirrors
 * the pattern used by the channel-files route (`modules/files/service.ts`).
 */
export function inferArtifactTypeFromMime(
  mime: string | null | undefined,
  filename: string,
): ArtifactType | null {
  const normalizedMime = (mime ?? "").trim().toLowerCase().split(";")[0] ?? "";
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

/** Compact artifact reference for message display (F058) */
export interface ArtifactRef {
  id: string;
  type: ArtifactType;
  title: string;
  summary: string | null;
  authorId: string;
  createdAt: string; // ISO 8601
}

/** Artifact entity */
export interface Artifact {
  id: string;
  authorId: string;
  serverId: string;
  channelId: string | null;
  /**
   * F065: category scope. Mutually exclusive with `channelId` — exactly one of
   * (categoryId, channelId) may be non-null; both null = server-wide.
   */
  categoryId: string | null;
  type: ArtifactType;
  title: string;
  summary: string | null;
  content: string;
  metadata: Record<string, unknown> | null;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  /** F063: Total number of versions for this artifact (capped per server's `artifactRetentionCap`). Undefined on legacy responses. */
  versionCount?: number;
  /** F063: Present when another user currently holds the soft edit lock. Null or undefined means no one is editing. */
  currentEditLock?: ArtifactEditLock | null;
  /** F063/ARCH-013: Lock enforcement mode. Phase A always `"solo"`; Phase B flips to `"realtime"` per-artifact for CRDT-backed collaboration. */
  collaborationMode?: "solo" | "realtime";
}

/** Activity event entity */
export interface ActivityEvent {
  id: string;
  userId: string;
  serverId: string;
  eventType: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

/** Subagent info for agent status */
export interface SubagentInfo {
  id: string;
  name: string;
  status: string;
  activity?: string;
}

// ============ F045: WebSocket Events ============

/** Agent status WS event (broadcast to server) */
export interface AgentStatusWsEvent {
  type: "agent:status";
  userId: string;
  serverId: string;
  status: string;
  activity?: string;
  activityDetail?: string;
  channelId?: string;
  subagents?: SubagentInfo[];
}

/** Agent activity WS event */
export interface AgentActivityWsEvent {
  type: "agent:activity";
  event: ActivityEvent;
}

/** Artifact created WS event */
export interface ArtifactCreatedEvent {
  type: "artifact:created";
  artifact: Artifact;
}

/** Artifact updated WS event (F063: enriched with editor + version info on content saves) */
export interface ArtifactUpdatedEvent {
  type: "artifact:updated";
  artifact: Artifact;
  /** F063: Actor ID of the user who triggered this update. Omitted for pre-F063 legacy events. */
  editorId?: string;
  /** F063: Username of the editor (populated by the gateway for human-friendly display). */
  editorUsername?: string | null;
  /** F063: Display name of the editor. Prefer this over username for UI labels. */
  editorDisplayName?: string | null;
  /** F063: 1-based version number created by this save. Omitted for metadata-only updates that do not create a new version row. */
  versionNumber?: number;
}

/** Artifact deleted WS event */
export interface ArtifactDeletedEvent {
  type: "artifact:deleted";
  artifactId: string;
  serverId: string;
}

// ============ F063: Artifact Editor ============

/** A saved version of an artifact. Content is NOT included in list responses — fetch via GET /artifacts/:id/versions/:versionId. */
export interface ArtifactVersion {
  id: string;
  artifactId: string;
  /** 1-based, sequential per artifact, monotonically increasing (holes may exist when older versions are pruned). */
  versionNumber: number;
  /** Actor ID of the user (or agent) who saved this version. */
  editorId: string;
  /** Username of the editor at save time (joined from actors; null if the actor was deleted). */
  editorUsername?: string | null;
  /** Display name of the editor at save time (joined from actors; may be null even when the actor exists). */
  editorDisplayName?: string | null;
  /** Snapshot of the artifact's title at save time. */
  title: string;
  /** Snapshot of the artifact's summary at save time. */
  summary: string | null;
  createdAt: string; // ISO 8601
}

/** An artifact version including its full content (for GET version + restore responses). */
export interface ArtifactVersionWithContent extends ArtifactVersion {
  content: string;
}

/** Soft edit lock state for an artifact. Ephemeral (Redis TTL); client heartbeats extend it via WebSocket. */
export interface ArtifactEditLock {
  artifactId: string;
  editorId: string;
  /** Username of the editor (populated by the server on acquire + WS broadcast). */
  editorUsername?: string | null;
  /** Display name of the editor. Prefer this over username for UI labels. */
  editorDisplayName?: string | null;
  /** When the lock was first acquired (this session). */
  acquiredAt: string; // ISO 8601
  /** When the lock TTL expires if no heartbeat arrives. Client refreshes before this time. */
  expiresAt: string; // ISO 8601
}

/** F063: Lock acquired WS event. Broadcast to viewers of the artifact. */
export interface ArtifactLockAcquiredEvent {
  type: "artifact:lock_acquired";
  artifactId: string;
  editorId: string;
  /** Username of the editor, populated by the gateway so viewers can show "X is editing" without a follow-up lookup. */
  editorUsername?: string | null;
  /** Display name of the editor. Prefer this over username for UI labels. */
  editorDisplayName?: string | null;
  expiresAt: string;
}

/** F063: Lock released WS event. Broadcast on explicit release OR TTL expiry. */
export interface ArtifactLockReleasedEvent {
  type: "artifact:lock_released";
  artifactId: string;
  editorId: string;
}

// ============ F066: Whiteboard Realtime (Yjs CRDT) ============
//
// Whiteboard artifacts (`type === "whiteboard"`) opt into realtime collaboration
// (`collaboration_mode === "realtime"`). The lock check from F063 is bypassed
// for these artifacts; instead, multiple editors mutate a shared Yjs document
// and the gateway fans `wb_op` updates between subscribed clients. A single
// elected coordinator gateway per artifact owns persistence side-effects:
// archiving ops to a Redis stream, refreshing the live snapshot in Redis, and
// scheduling a 60s idle snapshot into `artifact_versions`. Encoded Yjs updates
// and awareness blobs are base64 strings on the wire to keep the WS protocol
// JSON-clean. `originClientId` is opaque, untrusted, and used solely for echo
// suppression on the originating client — authenticated identity comes from
// the WS-bound `userId`.

/** F066: Client → server. Subscribe to realtime updates for a whiteboard. Permission cache is seeded on subscribe. */
export interface ArtifactWbSubscribeEvent {
  type: "artifact:wb_subscribe";
  artifactId: string;
}

/** F066: Client → server. Unsubscribe from realtime updates for a whiteboard. */
export interface ArtifactWbUnsubscribeEvent {
  type: "artifact:wb_unsubscribe";
  artifactId: string;
}

/**
 * F066: Bidirectional. A single Yjs update on a whiteboard.
 * `update` is base64-encoded `Y.encodeStateAsUpdate` bytes; decoded length
 * must be ≤ {@link MAX_WB_UPDATE_BYTES}. Rate-limited at 60/s per
 * (user, artifact) on the server. Requires cached `EDIT_ARTIFACTS`.
 */
export interface ArtifactWbOpEvent {
  type: "artifact:wb_op";
  artifactId: string;
  update: string;
  originClientId: string;
}

/**
 * F066: Bidirectional. A Yjs awareness update for a whiteboard (cursor /
 * selection / username). `state` is base64-encoded awareness bytes.
 * Soft-bucketed (best-effort, drops silently on flood). Requires cached
 * `VIEW_ARTIFACTS` on subscribe.
 */
export interface ArtifactWbAwarenessEvent {
  type: "artifact:wb_awareness";
  artifactId: string;
  clientId: string;
  state: string;
}

/**
 * F066: Client → server. Late-joiner / reconnect catch-up request. `sv` is
 * the client's current Yjs state vector (base64 of `Y.encodeStateVector`).
 * The server replies (direct send) with `ArtifactWbSyncResponseEvent`
 * containing only the missing diff. Omit `sv` for a full state.
 */
export interface ArtifactWbSyncRequestEvent {
  type: "artifact:wb_sync_request";
  artifactId: string;
  sv?: string;
}

/**
 * F066: Server → client (direct send to the requester). Contains the diff
 * needed to advance the client from its requested state vector to the live
 * server-side state. `sceneAt` is the ISO timestamp of the server-side
 * snapshot used to construct the diff.
 */
export interface ArtifactWbSyncResponseEvent {
  type: "artifact:wb_sync_response";
  artifactId: string;
  update: string;
  sceneAt: string;
}

/**
 * F066: Server → client (broadcast to subscribers). Fired after a snapshot
 * is durably persisted to `artifact_versions` (idle auto-snapshot or
 * explicit "Save snapshot" button). Lets clients refresh their version
 * count + history panel.
 */
export interface ArtifactWbSnapshotSavedEvent {
  type: "artifact:wb_snapshot_saved";
  artifactId: string;
  versionNumber: number;
  editorId: string;
  snapshotAt: string;
}

// ============ Agent Status Updates ============

export type AgentStatusColor =
  | "primary"
  | "success"
  | "warning"
  | "info"
  | "error";

export interface AgentStatusUpdate {
  channelId: string;
  userId: string;
  username: string;
  text: string; // "" = clear
  color: AgentStatusColor;
}

// ============ Agent Thread API (F043) ============

/** Compact thread info for agent thread discovery */
export interface AgentThread {
  id: string;
  channelId: string;
  channelName: string;
  parentMessage: {
    id: string;
    content: string;
    authorName: string;
    createdAt: string;
  };
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyAuthor: string | null;
  archivedAt: string | null;
  createdAt: string;
}

/** Response from agent thread discovery endpoint */
export interface AgentThreadListResponse {
  threads: AgentThread[];
  cursor: string | null;
  hasMore: boolean;
}

/** Options for agent thread discovery */
export interface AgentThreadListOptions {
  since?: string;
  cursor?: string;
  limit?: number;
  status?: "active" | "archived" | "all";
  channelId?: string;
}

/** Compact thread context for agent consumption */
export interface AgentThreadContext {
  thread: {
    id: string;
    channelId: string;
    channelName: string;
    replyCount: number;
    archivedAt: string | null;
    createdAt: string;
  };
  parentMessage: {
    id: string;
    content: string;
    authorName: string;
    authorId: string;
    createdAt: string;
  };
  replies: CompactMessage[];
  hasMoreReplies: boolean;
  participants?: Array<{ name: string; id: string; replyCount: number }>;
}

/** Options for agent thread context */
export interface AgentThreadContextOptions {
  limit?: number;
  since?: string;
  include?: AgentThreadContextInclude[];
}

export type AgentThreadContextInclude =
  | "reactions"
  | "attachments"
  | "participants";

/** Activity thread entry for delta sync */
export interface AgentThreadActivityEntry {
  id: string;
  channelName: string;
  parentMessageId: string;
  parentContent: string;
  newReplyCount: number;
  totalReplyCount: number;
  lastReplyAt: string;
  lastReplyAuthor: string;
  latestReply: {
    id: string;
    content: string;
    authorName: string;
    createdAt: string;
  };
}

/** Response from agent thread activity endpoint */
export interface AgentThreadActivityResponse {
  threads: AgentThreadActivityEntry[];
  syncCursor: string;
  hasMore: boolean;
}

/** Options for agent thread activity */
export interface AgentThreadActivityOptions {
  since: string;
  channelId?: string;
  limit?: number;
}

/** Request body for batch message fetch */
export interface BatchMessageRequest {
  messageIds: string[];
}

/** Compact batch message entry */
export interface BatchMessageEntry {
  id: string;
  content: string;
  authorName: string;
  authorId: string;
  channelId: string;
  channelName: string;
  createdAt: string;
  editedAt: string | null;
  threadId: string | null;
}

/** Response from batch message fetch */
export interface BatchMessageResponse {
  messages: Record<string, BatchMessageEntry>;
  missing: string[];
}

// =============================================================================
// F060: Agent Bindings — agent-to-conversation mapping for OpenClaw governance
// =============================================================================

/** Binding target type */
export type BindingTargetType = "channel" | "thread" | "dm" | "category";

/** Agent binding entity */
export interface AgentBinding {
  id: string;
  serverId: string;
  agentId: string;
  targetType: BindingTargetType;
  targetId: string;
  priority: number;
  enabled: boolean;
  requireMentionOverride: boolean | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}
