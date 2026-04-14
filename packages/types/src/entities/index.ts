// Core entity types for Commune

export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  status: PresenceStatus;
  customStatus: string | null;
  showActivityStatus?: "everyone" | "friends" | "nobody";
  // F020: Global admin fields
  isGlobalAdmin?: boolean;
  actorType?: "human" | "agent";
  suspendedAt?: Date | null;
  suspendedUntil?: Date | null;
  emailVerified?: boolean;
  passwordResetRequired?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface Server {
  id: string;
  name: string;
  iconUrl: string | null;
  description: string | null;
  ownerId: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Member {
  userId: string;
  serverId: string;
  nickname: string | null;
  roleIds: string[];
  joinedAt: Date;
}

export interface Role {
  id: string;
  serverId: string;
  name: string;
  color: string | null;
  permissions: bigint;
  position: number;
  isDefault: boolean;
  createdAt: Date;
}

export interface Category {
  id: string;
  serverId: string;
  name: string;
  position: number;
  createdAt: Date;
}

export interface Channel {
  id: string;
  serverId: string;
  categoryId: string | null;
  name: string;
  type: ChannelType;
  topic: string | null;
  position: number;
  createdAt: Date;
}

export type ChannelType = "text" | "voice";

export interface Message {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  threadId: string | null; // F011: set if this is a thread reply
  editedAt: Date | null;
  createdAt: Date;
  linkPreviews?: LinkPreview[]; // F015: link preview metadata
  mentionsUserIds?: string[]; // F036: user IDs mentioned in this message
  mentionsEveryone?: boolean; // F036: whether @everyone was mentioned
  components?: import("../components").ComponentMessage; // GenUI component blocks
  artifactRefs?: import("../agent").ArtifactRef[]; // F058: referenced artifacts
}

// File attachment for messages (F009)
export interface Attachment {
  id: string;
  filename: string;
  size: number;
  url: string;
  contentType: string;
  width?: number;
  height?: number;
  thumbnailUrl?: string;
}

// File record from database
export interface FileEntity {
  id: string;
  uploaderId: string;
  channelId: string | null;
  messageId: string | null;
  filename: string;
  size: number;
  contentType: string;
  s3Key: string;
  width: number | null;
  height: number | null;
  thumbnailKey: string | null;
  createdAt: Date;
}

// Thread entity (F011)
export interface Thread {
  id: string;
  channelId: string;
  parentMessageId: string;
  name: string | null;
  creatorId: string;
  replyCount: number;
  lastReplyAt: Date | null;
  lastReplyAuthorId: string | null;
  archivedAt: Date | null;
  createdAt: Date;
}

// Thread summary for display on parent messages in channel feed
export interface ThreadSummary {
  id: string;
  replyCount: number;
  lastReplyAt: Date | null;
  lastReplyAuthor?: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
}

// Thread with full context for thread panel
export interface ThreadWithPreview extends Thread {
  parentMessage: {
    id: string;
    content: string;
    author: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
  };
  lastReplyAuthor?: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

export interface Invite {
  id: string;
  serverId: string;
  code: string;
  createdBy: string;
  maxUses: number | null;
  uses: number;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface VoiceState {
  userId: string;
  channelId: string;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  joinedAt: Date;
}

export type PresenceStatus = "online" | "idle" | "dnd" | "offline" | "busy";

export interface PresenceActivity {
  type: "voice" | "typing" | "custom";
  details: string; // "In #general", "Typing in #chat"
}

export interface PresenceData {
  status: PresenceStatus;
  customStatus?: string;
  lastSeen: number; // timestamp
  connectedAt?: number; // timestamp
  activity?: PresenceActivity;
  // F045: Agent-specific presence fields
  agentActivity?: string;
  agentActivityDetail?: string;
  agentChannelId?: string;
}

// Permission bits
export const Permissions = {
  VIEW_CHANNELS: 1n << 0n,
  MANAGE_CHANNELS: 1n << 1n,
  MANAGE_ROLES: 1n << 2n,
  MANAGE_SERVER: 1n << 3n,
  SEND_MESSAGES: 1n << 4n,
  MANAGE_MESSAGES: 1n << 5n,
  EMBED_LINKS: 1n << 6n,
  ATTACH_FILES: 1n << 7n,
  MENTION_EVERYONE: 1n << 8n,
  CONNECT: 1n << 9n,
  SPEAK: 1n << 10n,
  MUTE_MEMBERS: 1n << 11n,
  DEAFEN_MEMBERS: 1n << 12n,
  MOVE_MEMBERS: 1n << 13n,
  ADMINISTRATOR: 1n << 14n,
  BAN_MEMBERS: 1n << 15n,
  KICK_MEMBERS: 1n << 16n,
  ADD_REACTIONS: 1n << 17n,
  VIEW_AUDIT_LOG: 1n << 18n,
  USE_SOUNDBOARD: 1n << 19n,
  MANAGE_SOUNDBOARD: 1n << 20n,
  USE_VISUAL_EFFECTS: 1n << 21n,
  VIEW_ARTIFACTS: 1n << 22n,
  UPLOAD_ARTIFACTS: 1n << 23n,
  MANAGE_ARTIFACTS: 1n << 24n,
  // F060: Agent governance permissions
  MANAGE_AGENTS: 1n << 25n,
  ASSIGN_AGENTS: 1n << 26n,
  TRANSFER_AGENT_OWNERSHIP: 1n << 27n,
  // F063: Artifact editor (non-contiguous with VIEW/UPLOAD/MANAGE_ARTIFACTS at bits 22-24; bit 28 is the next available slot after F060)
  EDIT_ARTIFACTS: 1n << 28n,
} as const;

export type Permission = keyof typeof Permissions;

export const DEFAULT_PERMISSIONS =
  Permissions.VIEW_CHANNELS |
  Permissions.SEND_MESSAGES |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.EMBED_LINKS |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS |
  Permissions.USE_SOUNDBOARD |
  Permissions.USE_VISUAL_EFFECTS |
  Permissions.VIEW_ARTIFACTS;

// Channel permission override (F005)
export interface ChannelPermissionOverride {
  channelId: string;
  roleId: string;
  allow: bigint;
  deny: bigint;
}

// Message reaction (F012)
export interface Reaction {
  id: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: Date;
}

// Aggregated reaction summary for display
export interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
  hasReacted: boolean;
}

// =============================================================================
// F013: Direct Messages
// =============================================================================

// DM Conversation entity
export interface DMConversation {
  id: string;
  isGroup: boolean;
  name: string | null; // Only for group DMs
  iconUrl: string | null; // Only for group DMs
  creatorId: string;
  lastMessageAt: Date | null;
  lastMessagePreview: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// DM Participant - user in a conversation
export interface DMParticipant {
  conversationId: string;
  userId: string;
  joinedAt: Date;
  lastReadAt: Date | null;
  mutedUntil: Date | null;
}

// DM Participant with user info (for display)
export interface DMParticipantWithUser extends DMParticipant {
  user: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
    status: PresenceStatus;
  };
}

// DM Conversation with participants (full detail)
export interface DMConversationWithParticipants extends DMConversation {
  participants: DMParticipantWithUser[];
}

// DM Conversation preview (for list)
export interface DMConversationPreview extends DMConversation {
  participants: Array<{
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
    status: PresenceStatus;
  }>;
  unreadCount: number;
}

// DM Message entity
export interface DMMessage {
  id: string;
  conversationId: string;
  authorId: string;
  content: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  linkPreviews?: LinkPreview[]; // F015: link preview metadata
}

// DM Message with author info (for display)
export interface DMMessageWithAuthor extends DMMessage {
  author: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  attachments?: Attachment[];
  reactions?: ReactionSummary[];
  linkPreviews?: LinkPreview[]; // F015: link preview metadata
}

// DM Reaction entity
export interface DMReaction {
  id: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: Date;
}

// =============================================================================
// F015: Link Previews
// =============================================================================

// Link preview metadata extracted from OpenGraph/meta tags
export interface LinkPreview {
  url: string; // The URL that was previewed
  title: string | null; // og:title or <title>
  description: string | null; // og:description or meta description
  image: string | null; // og:image URL
  siteName: string | null; // og:site_name
  favicon: string | null; // Favicon URL
  type: "article" | "video" | "image" | "rich" | "link"; // Simplified og:type
  fetchedAt: number; // Timestamp when preview was fetched
}

// =============================================================================
// F017: Audit Logs
// =============================================================================

// Audit action types - all administrative actions that are logged
export type AuditActionType =
  // Server actions
  | "SERVER_UPDATE"
  | "SERVER_DELETE"
  // Role actions
  | "ROLE_CREATE"
  | "ROLE_UPDATE"
  | "ROLE_DELETE"
  | "ROLES_REORDER"
  // Member actions
  | "MEMBER_JOIN"
  | "MEMBER_LEAVE"
  | "MEMBER_KICK"
  | "MEMBER_BAN"
  | "MEMBER_UNBAN"
  | "MEMBER_ROLES_UPDATE"
  | "MEMBER_NICKNAME_UPDATE"
  // Channel actions
  | "CHANNEL_CREATE"
  | "CHANNEL_UPDATE"
  | "CHANNEL_DELETE"
  // Category actions
  | "CATEGORY_CREATE"
  | "CATEGORY_UPDATE"
  | "CATEGORY_DELETE"
  // Message moderation actions
  | "MESSAGE_DELETE_MOD"
  | "MESSAGES_BULK_DELETE"
  | "MESSAGE_PIN"
  | "MESSAGE_UNPIN"
  // Invite actions
  | "INVITE_CREATE"
  | "INVITE_DELETE"
  // Permission override actions
  | "PERMISSION_OVERRIDE_CREATE"
  | "PERMISSION_OVERRIDE_UPDATE"
  | "PERMISSION_OVERRIDE_DELETE"
  // Webhook actions (F057)
  | "WEBHOOK_CREATE"
  | "WEBHOOK_UPDATE"
  | "WEBHOOK_DELETE"
  | "WEBHOOK_TOKEN_REGENERATE"
  // Agent governance actions (F060)
  | "AGENT_UPDATE"
  | "AGENT_DELETE"
  | "AGENT_OWNERSHIP_TRANSFER"
  | "AGENT_BINDING_CREATE"
  | "AGENT_BINDING_UPDATE"
  | "AGENT_BINDING_DELETE"
  // Artifact editor actions (F063)
  | "ARTIFACT_SAVE"
  | "ARTIFACT_RESTORE";

// Target types for audit log entries
export type AuditTargetType =
  | "server"
  | "role"
  | "member"
  | "channel"
  | "category"
  | "message"
  | "invite"
  | "permission_override"
  | "webhook"
  | "agent"
  | "agent_binding"
  | "artifact"; // F063: artifact editor

// Before/after state for changes
export interface AuditLogChanges {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

// Additional metadata for audit entries
export interface AuditLogMetadata {
  ip?: string;
  userAgent?: string;
  extra?: Record<string, unknown>;
}

// Core audit log entry
export interface AuditLogEntry {
  id: string;
  serverId: string;
  actorId: string | null;
  actionType: AuditActionType;
  targetType: AuditTargetType | null;
  targetId: string | null;
  changes: AuditLogChanges | null;
  reason: string | null;
  metadata: AuditLogMetadata | null;
  createdAt: Date;
}

// Audit log entry with actor details (for display)
export interface AuditLogEntryWithActor extends AuditLogEntry {
  actor: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  target?: {
    id: string;
    name?: string; // For roles, channels, categories
    username?: string; // For members
  };
}
