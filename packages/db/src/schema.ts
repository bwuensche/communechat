// Database schema definitions using Drizzle ORM

import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  boolean,
  index,
  integer,
  smallint,
  bigint,
  bigserial,
  primaryKey,
  foreignKey,
  uniqueIndex,
  jsonb,
  customType,
} from "drizzle-orm/pg-core";
import type { LinkPreview, ComponentMessage, AgentMeta } from "@commune/types";
import { sql } from "drizzle-orm";

// =============================================================================
// F048: Actors table (renamed from users in migration 0035)
// Shared identity for all actor types (human, agent, future: webhook, system)
// All 30+ FK references throughout the schema point to actors.id
// =============================================================================

export const actors = pgTable(
  "actors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    username: varchar("username", { length: 32 }).notNull().unique(),
    displayName: varchar("display_name", { length: 64 }),
    avatarUrl: text("avatar_url"),
    status: varchar("status", { length: 20 }).default("offline"),
    customStatus: varchar("custom_status", { length: 128 }),
    showActivityStatus: varchar("show_activity_status", { length: 10 })
      .notNull()
      .default("everyone"),
    actorType: varchar("actor_type", { length: 10 }).notNull().default("human"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    usernameIdx: index("idx_users_username").on(table.username),
  }),
);

/** @deprecated Use `actors` instead — will be removed in a future release */
export const users = actors;

export type ActorRecord = typeof actors.$inferSelect;
export type NewActor = typeof actors.$inferInsert;
/** @deprecated Use `ActorRecord` instead */
export type UserRecord = ActorRecord;
/** @deprecated Use `NewActor` instead */
export type NewUser = NewActor;

// =============================================================================
// F048: User credentials — auth data for human actors only
// =============================================================================

export const userCredentials = pgTable(
  "user_credentials",
  {
    actorId: uuid("actor_id")
      .primaryKey()
      .references(() => actors.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull().unique(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    emailVerifiedManually: boolean("email_verified_manually").default(false),
    verificationToken: varchar("verification_token", { length: 64 }),
    suspendedAt: timestamp("suspended_at"),
    suspendedUntil: timestamp("suspended_until"),
    passwordResetRequired: boolean("password_reset_required")
      .default(false)
      .notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    emailIdx: index("idx_user_credentials_email").on(table.email),
    verificationTokenIdx: index("idx_user_credentials_verification_token").on(
      table.verificationToken,
    ),
    suspendedIdx: index("idx_user_credentials_suspended").on(table.suspendedAt),
  }),
);

export type UserCredentialRecord = typeof userCredentials.$inferSelect;
export type NewUserCredential = typeof userCredentials.$inferInsert;

// =============================================================================
// F048: Agents — agent-specific data (owner, metadata)
// =============================================================================

export const agents = pgTable(
  "agents",
  {
    actorId: uuid("actor_id")
      .primaryKey()
      .references(() => actors.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => actors.id, { onDelete: "cascade" }),
    agentMeta: jsonb("agent_meta").$type<AgentMeta>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    ownerIdx: index("idx_agents_owner").on(table.ownerId),
  }),
);

export type AgentRecord = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;

// Servers table
export const servers = pgTable(
  "servers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 100 }).notNull(),
    iconUrl: text("icon_url"),
    iconKey: text("icon_key"),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    description: text("description"),
    deletedAt: timestamp("deleted_at"),
    // F045: Agent settings
    agentsEnabled: boolean("agents_enabled").notNull().default(false),
    maxAgentsPerUser: integer("max_agents_per_user").notNull().default(3),
    // F053: Server settings (JSONB for extensible config)
    settings: jsonb("settings").notNull().default({}),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    ownerIdx: index("idx_servers_owner").on(table.ownerId),
    deletedAtIdx: index("idx_servers_deleted").on(table.deletedAt),
  }),
);

export type ServerRecord = typeof servers.$inferSelect;
export type NewServer = typeof servers.$inferInsert;

// Members table (join table: users <-> servers)
export const members = pgTable(
  "members",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    nickname: varchar("nickname", { length: 64 }),
    joinedAt: timestamp("joined_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.serverId] }),
    serverIdx: index("idx_members_server").on(table.serverId),
  }),
);

export type MemberRecord = typeof members.$inferSelect;
export type NewMember = typeof members.$inferInsert;

// Roles table
export const roles = pgTable(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    color: varchar("color", { length: 7 }),
    permissions: bigint("permissions", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
    position: integer("position").notNull().default(0),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    serverIdx: index("idx_roles_server").on(table.serverId),
    defaultRoleUnique: uniqueIndex("idx_roles_one_default_per_server")
      .on(table.serverId)
      .where(sql`${table.isDefault} = TRUE`),
  }),
);

export type RoleRecord = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;

// Member roles (many-to-many: members <-> roles)
export const memberRoles = pgTable(
  "member_roles",
  {
    userId: uuid("user_id").notNull(),
    serverId: uuid("server_id").notNull(),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.serverId, table.roleId] }),
    memberFk: foreignKey({
      columns: [table.userId, table.serverId],
      foreignColumns: [members.userId, members.serverId],
    }).onDelete("cascade"),
  }),
);

export type MemberRoleRecord = typeof memberRoles.$inferSelect;
export type NewMemberRole = typeof memberRoles.$inferInsert;

// Invites table
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 10 }).notNull().unique(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    expiresAt: timestamp("expires_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    codeIdx: index("idx_invites_code").on(table.code),
    serverIdx: index("idx_invites_server").on(table.serverId),
  }),
);

export type InviteRecord = typeof invites.$inferSelect;
export type NewInvite = typeof invites.$inferInsert;

// Categories table
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    serverIdx: index("idx_categories_server").on(table.serverId),
  }),
);

export type CategoryRecord = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;

// Channels table
export const channels = pgTable(
  "channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    name: varchar("name", { length: 64 }).notNull(),
    type: varchar("type", { length: 10 }).notNull(),
    topic: text("topic"),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    serverIdx: index("idx_channels_server").on(table.serverId),
    categoryIdx: index("idx_channels_category").on(table.categoryId),
    // Note: Unique constraint on (server_id, category_id, name) is enforced in service layer
    // because Drizzle doesn't support partial indexes for NULL category_id handling
  }),
);

export type ChannelRecord = typeof channels.$inferSelect;
export type NewChannel = typeof channels.$inferInsert;

// Channel permission overrides (F005)
// Allows per-channel permission modifications for roles
export const channelPermissionOverrides = pgTable(
  "channel_permission_overrides",
  {
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    allow: bigint("allow", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
    deny: bigint("deny", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.channelId, table.roleId] }),
    channelIdx: index("idx_channel_overrides_channel").on(table.channelId),
  }),
);

export type ChannelPermissionOverrideRecord =
  typeof channelPermissionOverrides.$inferSelect;
export type NewChannelPermissionOverride =
  typeof channelPermissionOverrides.$inferInsert;

// Category permission overrides (F065)
// Parallel to channelPermissionOverrides — allows admins to grant/deny the
// four artifact permission bits at category scope.
export const categoryPermissionOverrides = pgTable(
  "category_permission_overrides",
  {
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    allow: bigint("allow", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
    deny: bigint("deny", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.categoryId, table.roleId] }),
    categoryIdx: index("idx_category_overrides_category").on(table.categoryId),
  }),
);

export type CategoryPermissionOverrideRecord =
  typeof categoryPermissionOverrides.$inferSelect;
export type NewCategoryPermissionOverride =
  typeof categoryPermissionOverrides.$inferInsert;

// User global permission bitmap (F047)
// Stores platform-level effective permissions per user
export const userGlobalPermissions = pgTable(
  "user_global_permissions",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" })
      .primaryKey(),
    permissions: bigint("permissions", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
    computedAt: timestamp("computed_at").defaultNow().notNull(),
  },
  (table) => ({
    permissionsIdx: index("idx_user_global_permissions_permissions").on(
      table.permissions,
    ),
  }),
);

export type UserGlobalPermissionRecord =
  typeof userGlobalPermissions.$inferSelect;
export type NewUserGlobalPermission = typeof userGlobalPermissions.$inferInsert;

// Member server-scoped effective permission bitmap (F047)
// Precomputed from @everyone + assigned roles (+ global overlays where applicable)
export const memberServerPermissions = pgTable(
  "member_server_permissions",
  {
    userId: uuid("user_id").notNull(),
    serverId: uuid("server_id").notNull(),
    permissions: bigint("permissions", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
    computedAt: timestamp("computed_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.serverId] }),
    memberFk: foreignKey({
      columns: [table.userId, table.serverId],
      foreignColumns: [members.userId, members.serverId],
    }).onDelete("cascade"),
    serverUserIdx: index("idx_member_server_permissions_server_user").on(
      table.serverId,
      table.userId,
    ),
  }),
);

export type MemberServerPermissionRecord =
  typeof memberServerPermissions.$inferSelect;
export type NewMemberServerPermission =
  typeof memberServerPermissions.$inferInsert;

// Member channel-scoped effective permission bitmap (F047)
// Sparse projection: stores rows where channel overrides affect effective permissions
export const memberChannelPermissions = pgTable(
  "member_channel_permissions",
  {
    userId: uuid("user_id").notNull(),
    serverId: uuid("server_id").notNull(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    permissions: bigint("permissions", { mode: "bigint" })
      .notNull()
      .default(sql`'0'`),
    computedAt: timestamp("computed_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.channelId] }),
    memberFk: foreignKey({
      columns: [table.userId, table.serverId],
      foreignColumns: [members.userId, members.serverId],
    }).onDelete("cascade"),
    channelUserIdx: index("idx_member_channel_permissions_channel_user").on(
      table.channelId,
      table.userId,
    ),
    serverUserIdx: index("idx_member_channel_permissions_server_user").on(
      table.serverId,
      table.userId,
    ),
  }),
);

export type MemberChannelPermissionRecord =
  typeof memberChannelPermissions.$inferSelect;
export type NewMemberChannelPermission =
  typeof memberChannelPermissions.$inferInsert;

// Messages table (F004)
// NOTE: threadId is added for F011 (Threads) - null for channel messages, set for thread replies
// NOTE: pinnedAt/pinnedBy are added for F016 (Pinned Messages) - tracks pinned message metadata
// NOTE: mentionsUserIds/mentionsEveryone are added for F036 (Unread Indicators & Mentions)
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    content: text("content").notNull(),
    threadId: uuid("thread_id"), // F011: null for channel messages, set for thread replies
    linkPreviews: jsonb("link_previews").$type<LinkPreview[]>(), // F015: link preview metadata
    components: jsonb("components").$type<ComponentMessage>(), // GenUI: structured interactive UI blocks
    // F036: Mention tracking for unread indicators
    mentionsUserIds: jsonb("mentions_user_ids")
      .$type<string[]>()
      .default([])
      .notNull(),
    mentionsEveryone: boolean("mentions_everyone").default(false).notNull(),
    pinnedAt: timestamp("pinned_at"), // F016: null = not pinned, timestamp = when pinned
    pinnedBy: uuid("pinned_by").references(() => users.id, {
      onDelete: "set null",
    }), // F016: who pinned it
    editedAt: timestamp("edited_at"),
    deletedAt: timestamp("deleted_at"), // Soft delete
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    channelIdx: index("idx_messages_channel").on(table.channelId),
    channelCreatedIdx: index("idx_messages_channel_created").on(
      table.channelId,
      table.createdAt,
    ),
    authorIdx: index("idx_messages_author").on(table.authorId),
    threadIdx: index("idx_messages_thread").on(table.threadId), // F011
    threadCreatedIdx: index("idx_messages_thread_created").on(
      // F011
      table.threadId,
      table.createdAt,
    ),
    channelPinnedIdx: index("idx_messages_channel_pinned").on(
      // F016: for fetching pinned messages per channel
      table.channelId,
      table.pinnedAt,
    ),
    // NOTE: GIN full-text search index (F010) must be created via raw SQL migration:
    // CREATE INDEX idx_messages_content_search ON messages USING gin(to_tsvector('english', content));
    // NOTE: GIN index for mentions (F036) must be created via raw SQL migration:
    // CREATE INDEX idx_messages_mentions ON messages USING gin(mentions_user_ids);
  }),
);

export type MessageRecord = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;

// Files table (F009) - file attachments for messages
// NOTE: F013 adds dmConversationId and dmMessageId for DM file attachments
export const files = pgTable(
  "files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    uploaderId: uuid("uploader_id")
      .notNull()
      .references(() => users.id),
    channelId: uuid("channel_id").references(() => channels.id, {
      onDelete: "set null",
    }),
    messageId: uuid("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    // F013: DM file attachment support
    dmConversationId: uuid("dm_conversation_id"), // FK added after dmConversations defined
    dmMessageId: uuid("dm_message_id"), // FK added after dmMessages defined
    filename: varchar("filename", { length: 255 }).notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    s3Key: varchar("s3_key", { length: 255 }).notNull(),
    width: integer("width"),
    height: integer("height"),
    thumbnailKey: varchar("thumbnail_key", { length: 255 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    messageIdx: index("idx_files_message").on(table.messageId),
    channelIdx: index("idx_files_channel").on(table.channelId),
    uploaderIdx: index("idx_files_uploader").on(table.uploaderId),
    dmConversationIdx: index("idx_files_dm_conversation").on(
      table.dmConversationId,
    ), // F013
    dmMessageIdx: index("idx_files_dm_message").on(table.dmMessageId), // F013
  }),
);

export type FileRecord = typeof files.$inferSelect;
export type NewFile = typeof files.$inferInsert;

// Threads table (F011) - threaded conversations from messages
export const threads = pgTable(
  "threads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    parentMessageId: uuid("parent_message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => users.id),
    replyCount: integer("reply_count").notNull().default(0),
    lastReplyAt: timestamp("last_reply_at"),
    lastReplyAuthorId: uuid("last_reply_author_id").references(() => users.id),
    archivedAt: timestamp("archived_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    channelIdx: index("idx_threads_channel").on(table.channelId),
    parentMessageIdx: uniqueIndex("idx_threads_parent_message").on(
      table.parentMessageId,
    ),
    lastReplyIdx: index("idx_threads_last_reply").on(table.lastReplyAt),
    creatorIdx: index("idx_threads_creator").on(table.creatorId),
    channelActivityIdx: index("idx_threads_channel_activity").on(
      table.channelId,
      table.lastReplyAt,
      table.id,
    ),
    updatedIdx: index("idx_threads_updated").on(table.updatedAt),
  }),
);

export type ThreadRecord = typeof threads.$inferSelect;
export type NewThread = typeof threads.$inferInsert;

// Message reactions table (F012)
export const messageReactions = pgTable(
  "message_reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    messageIdx: index("idx_reactions_message").on(table.messageId),
    messageEmojiIdx: index("idx_reactions_message_emoji").on(
      table.messageId,
      table.emoji,
    ),
    uniqueReaction: uniqueIndex("unique_user_message").on(
      table.messageId,
      table.userId,
    ),
  }),
);

export type MessageReactionRecord = typeof messageReactions.$inferSelect;
export type NewMessageReaction = typeof messageReactions.$inferInsert;

// =============================================================================
// F013: Direct Messages
// =============================================================================

// DM Conversations table - supports both 1:1 and group DMs (2-10 participants)
export const dmConversations = pgTable(
  "dm_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    isGroup: boolean("is_group").notNull().default(false),
    name: varchar("name", { length: 100 }), // Only for group DMs
    iconUrl: text("icon_url"), // Only for group DMs
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => users.id),
    lastMessageAt: timestamp("last_message_at"),
    lastMessagePreview: varchar("last_message_preview", { length: 100 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    lastMessageIdx: index("idx_dm_conversations_last_message").on(
      table.lastMessageAt,
    ),
    creatorIdx: index("idx_dm_conversations_creator").on(table.creatorId),
  }),
);

export type DMConversationRecord = typeof dmConversations.$inferSelect;
export type NewDMConversation = typeof dmConversations.$inferInsert;

// DM Participants table - tracks who is in each conversation
export const dmParticipants = pgTable(
  "dm_participants",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => dmConversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at").defaultNow().notNull(),
    lastReadAt: timestamp("last_read_at"), // For unread indicators
    mutedUntil: timestamp("muted_until"), // Optional mute notifications
  },
  (table) => ({
    pk: primaryKey({ columns: [table.conversationId, table.userId] }),
    userIdx: index("idx_dm_participants_user").on(table.userId),
  }),
);

export type DMParticipantRecord = typeof dmParticipants.$inferSelect;
export type NewDMParticipant = typeof dmParticipants.$inferInsert;

// DM Messages table - messages within DM conversations
export const dmMessages = pgTable(
  "dm_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => dmConversations.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    content: text("content").notNull(),
    linkPreviews: jsonb("link_previews").$type<LinkPreview[]>(), // F015: link preview metadata
    editedAt: timestamp("edited_at"),
    deletedAt: timestamp("deleted_at"), // Soft delete
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    conversationIdx: index("idx_dm_messages_conversation").on(
      table.conversationId,
    ),
    conversationCreatedIdx: index("idx_dm_messages_conversation_created").on(
      table.conversationId,
      table.createdAt,
    ),
    authorIdx: index("idx_dm_messages_author").on(table.authorId),
  }),
);

export type DMMessageRecord = typeof dmMessages.$inferSelect;
export type NewDMMessage = typeof dmMessages.$inferInsert;

// DM Message Reactions table - emoji reactions on DM messages
export const dmMessageReactions = pgTable(
  "dm_message_reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => dmMessages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    emoji: varchar("emoji", { length: 32 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    messageIdx: index("idx_dm_reactions_message").on(table.messageId),
    messageEmojiIdx: index("idx_dm_reactions_message_emoji").on(
      table.messageId,
      table.emoji,
    ),
    uniqueReaction: uniqueIndex("unique_dm_user_message").on(
      table.messageId,
      table.userId,
    ),
  }),
);

export type DMMessageReactionRecord = typeof dmMessageReactions.$inferSelect;
export type NewDMMessageReaction = typeof dmMessageReactions.$inferInsert;

// =============================================================================
// F017: Audit Logs
// =============================================================================

// Type for JSONB changes field (before/after state)
export interface AuditLogChanges {
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

// Type for JSONB metadata field
export interface AuditLogMetadata {
  ip?: string;
  userAgent?: string;
  extra?: Record<string, unknown>;
}

// Audit logs table - tracks administrative actions for moderation review
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actionType: varchar("action_type", { length: 50 }).notNull(),
    targetType: varchar("target_type", { length: 30 }),
    targetId: uuid("target_id"),
    changes: jsonb("changes").$type<AuditLogChanges>(),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<AuditLogMetadata>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    serverCreatedIdx: index("idx_audit_logs_server_created").on(
      table.serverId,
      table.createdAt,
    ),
    actorIdx: index("idx_audit_logs_actor").on(table.actorId),
    actionIdx: index("idx_audit_logs_action").on(
      table.serverId,
      table.actionType,
    ),
    targetIdx: index("idx_audit_logs_target").on(
      table.targetType,
      table.targetId,
    ),
  }),
);

export type AuditLogRecord = typeof auditLogs.$inferSelect;
export type NewAuditLog = typeof auditLogs.$inferInsert;

// =============================================================================
// F020: Global Admin System
// =============================================================================

// Global admins table - tracks who has global admin privileges
export const globalAdmins = pgTable(
  "global_admins",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    grantedBy: uuid("granted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    grantedAt: timestamp("granted_at").notNull().defaultNow(),
    revokedAt: timestamp("revoked_at"), // NULL = still admin, set = revoked at this time
    reason: text("reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    revokedIdx: index("idx_global_admins_revoked").on(table.revokedAt),
  }),
);

export type GlobalAdminRecord = typeof globalAdmins.$inferSelect;
export type NewGlobalAdmin = typeof globalAdmins.$inferInsert;

// User suspensions table - tracks user bans/suspensions
export const userSuspensions = pgTable(
  "user_suspensions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    suspendedBy: uuid("suspended_by")
      .notNull()
      .references(() => globalAdmins.userId),
    reason: text("reason").notNull(),
    expiresAt: timestamp("expires_at"), // NULL = permanent suspension
    createdAt: timestamp("created_at").notNull().defaultNow(),
    liftedAt: timestamp("lifted_at"), // When suspension was lifted (NULL = still suspended)
    liftedBy: uuid("lifted_by").references(() => globalAdmins.userId),
  },
  (table) => ({
    userIdx: index("idx_user_suspensions_user").on(
      table.userId,
      table.liftedAt,
    ),
    createdIdx: index("idx_user_suspensions_created").on(table.createdAt),
  }),
);

export type UserSuspensionRecord = typeof userSuspensions.$inferSelect;
export type NewUserSuspension = typeof userSuspensions.$inferInsert;

// Global activity logs table - audit trail for global admin actions
export const globalActivityLogs = pgTable(
  "global_activity_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actionType: varchar("action_type", { length: 50 }).notNull(), // e.g., 'USER_SUSPENDED', 'ADMIN_GRANTED'
    targetType: varchar("target_type", { length: 30 }), // 'user', 'server', 'system', etc.
    targetId: uuid("target_id"),
    changes: jsonb("changes").$type<Record<string, unknown>>(), // What changed
    metadata: jsonb("metadata").$type<Record<string, unknown>>(), // Additional context
    ipAddress: varchar("ip_address", { length: 45 }), // IPv4 or IPv6
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    actorIdx: index("idx_global_activity_logs_actor").on(
      table.actorId,
      table.createdAt,
    ),
    targetIdx: index("idx_global_activity_logs_target").on(
      table.targetType,
      table.targetId,
      table.createdAt,
    ),
    actionIdx: index("idx_global_activity_logs_action").on(
      table.actionType,
      table.createdAt,
    ),
    createdIdx: index("idx_global_activity_logs_created").on(table.createdAt),
  }),
);

export type GlobalActivityLogRecord = typeof globalActivityLogs.$inferSelect;
export type NewGlobalActivityLog = typeof globalActivityLogs.$inferInsert;

// User login history table - track login attempts for activity monitoring
export const userLoginHistory = pgTable(
  "user_login_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ipAddress: varchar("ip_address", { length: 45 }).notNull(), // IPv4 or IPv6
    userAgent: text("user_agent"),
    success: boolean("success").notNull(),
    failureReason: text("failure_reason"), // e.g., 'INVALID_CREDENTIALS', 'ACCOUNT_SUSPENDED'
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index("idx_user_login_history_user").on(
      table.userId,
      table.createdAt,
    ),
    createdIdx: index("idx_user_login_history_created").on(table.createdAt),
  }),
);

export type UserLoginHistoryRecord = typeof userLoginHistory.$inferSelect;
export type NewUserLoginHistory = typeof userLoginHistory.$inferInsert;

// =============================================================================
// F027: Soundboard
// =============================================================================

// Server sounds table - audio clips uploaded to server soundboards
export const serverSounds = pgTable(
  "server_sounds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    filename: varchar("filename", { length: 255 }).notNull(),
    s3Key: varchar("s3_key", { length: 255 }).notNull(),
    duration: integer("duration").notNull(), // milliseconds
    size: integer("size").notNull(), // bytes
    contentType: varchar("content_type", { length: 100 }).notNull(),
    uploaderId: uuid("uploader_id")
      .notNull()
      .references(() => users.id),
    volume: integer("volume").notNull().default(70), // default playback volume 0-100
    playCount: integer("play_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    serverIdx: index("idx_server_sounds_server").on(table.serverId),
    serverNameIdx: index("idx_server_sounds_server_name").on(
      table.serverId,
      table.name,
    ),
    uploaderIdx: index("idx_server_sounds_uploader").on(table.uploaderId),
  }),
);

export type ServerSoundRecord = typeof serverSounds.$inferSelect;
export type NewServerSound = typeof serverSounds.$inferInsert;

// User sound favorites table - tracks user's favorite sounds per server
export const userSoundFavorites = pgTable(
  "user_sound_favorites",
  {
    soundId: uuid("sound_id")
      .notNull()
      .references(() => serverSounds.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.soundId, table.userId] }),
    userServerIdx: index("idx_user_sound_favorites_user_server").on(
      table.userId,
      table.serverId,
    ),
  }),
);

export type UserSoundFavoriteRecord = typeof userSoundFavorites.$inferSelect;
export type NewUserSoundFavorite = typeof userSoundFavorites.$inferInsert;

// =============================================================================
// F031: Bug Report and Feature Request System
// =============================================================================

// Type for feedback report type
export type FeedbackType = "bug" | "feature";

// Type for feedback status workflow
export type FeedbackStatus =
  | "open"
  | "in_review"
  | "planned"
  | "in_progress"
  | "resolved"
  | "wont_fix";

// Type for bug severity
export type BugSeverity = "critical" | "high" | "medium" | "low";

// Type for system info JSONB
export interface FeedbackSystemInfo {
  userAgent?: string;
  platform?: string;
  screenWidth?: number;
  screenHeight?: number;
  currentUrl?: string;
  timestamp?: string;
}

// Feedback reports table - stores bug reports and feature requests
export const feedbackReports = pgTable(
  "feedback_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 20 }).notNull().$type<FeedbackType>(),
    status: varchar("status", { length: 20 })
      .notNull()
      .default("open")
      .$type<FeedbackStatus>(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description").notNull(),
    // Bug-specific fields
    stepsToReproduce: text("steps_to_reproduce"),
    expectedBehavior: text("expected_behavior"),
    actualBehavior: text("actual_behavior"),
    severity: varchar("severity", { length: 20 }).$type<BugSeverity>(),
    // Feature-specific fields
    useCase: text("use_case"),
    prioritySuggestion: varchar("priority_suggestion", {
      length: 20,
    }).$type<BugSeverity>(),
    // System context (captured automatically)
    systemInfo: jsonb("system_info").$type<FeedbackSystemInfo>(),
    // Admin workflow fields
    assigneeId: uuid("assignee_id").references(() => users.id, {
      onDelete: "set null",
    }),
    adminNotes: text("admin_notes"),
    resolution: text("resolution"),
    // Timestamps
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => ({
    statusIdx: index("idx_feedback_reports_status").on(
      table.status,
      table.createdAt,
    ),
    typeIdx: index("idx_feedback_reports_type").on(table.type, table.status),
    reporterIdx: index("idx_feedback_reports_reporter").on(table.reporterId),
    assigneeIdx: index("idx_feedback_reports_assignee").on(table.assigneeId),
    createdIdx: index("idx_feedback_reports_created").on(table.createdAt),
  }),
);

export type FeedbackReportRecord = typeof feedbackReports.$inferSelect;
export type NewFeedbackReport = typeof feedbackReports.$inferInsert;

// Feedback attachments table - file attachments for reports
export const feedbackAttachments = pgTable(
  "feedback_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => feedbackReports.id, { onDelete: "cascade" }),
    uploaderId: uuid("uploader_id")
      .notNull()
      .references(() => users.id),
    filename: varchar("filename", { length: 255 }).notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    s3Key: varchar("s3_key", { length: 255 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    reportIdx: index("idx_feedback_attachments_report").on(table.reportId),
  }),
);

export type FeedbackAttachmentRecord = typeof feedbackAttachments.$inferSelect;
export type NewFeedbackAttachment = typeof feedbackAttachments.$inferInsert;

// =============================================================================
// F035: Channel Read State (Unread Messages Separator)
// =============================================================================

// Channel read state table - tracks per-user read position in channels
export const channelReadState = pgTable(
  "channel_read_state",
  {
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at").notNull().defaultNow(),
    lastReadMessageId: uuid("last_read_message_id").references(
      () => messages.id,
      { onDelete: "set null" },
    ),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.channelId, table.userId] }),
    userIdx: index("idx_channel_read_state_user").on(table.userId),
    channelIdx: index("idx_channel_read_state_channel").on(table.channelId),
  }),
);

export type ChannelReadStateRecord = typeof channelReadState.$inferSelect;
export type NewChannelReadState = typeof channelReadState.$inferInsert;

// =============================================================================
// F038: Agent Memory Store
// =============================================================================

// Agent memory table - persistent key-value storage per agent user.
export const agentMemory = pgTable(
  "agent_memory",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 255 }).notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    updatedAt: timestamp("updated_at").defaultNow(),
  },
  (table) => ({
    userKeyUnique: uniqueIndex("unique_agent_memory_key").on(
      table.userId,
      table.key,
    ),
    userIdx: index("idx_agent_memory_user_id").on(table.userId),
    // NOTE: Prefix index (varchar_pattern_ops) must be created via raw SQL migration
    // CREATE INDEX idx_agent_memory_prefix ON agent_memory (user_id, key varchar_pattern_ops);
  }),
);

export type AgentMemoryRecord = typeof agentMemory.$inferSelect;
export type NewAgentMemory = typeof agentMemory.$inferInsert;

// =============================================================================
// F045: Native Agent Integration
// =============================================================================

// API tokens table - SHA-256 hashed tokens with prefix index for O(1) lookup
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    tokenPrefix: varchar("token_prefix", { length: 12 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at"),
    expiresAt: timestamp("expires_at"),
    revokedAt: timestamp("revoked_at"),
  },
  (table) => ({
    // Partial index: only index non-revoked tokens for O(1) prefix lookup
    prefixIdx: index("idx_api_tokens_prefix")
      .on(table.tokenPrefix)
      .where(sql`${table.revokedAt} IS NULL`),
    userIdx: index("idx_api_tokens_user").on(table.userId),
  }),
);

export type ApiTokenRecord = typeof apiTokens.$inferSelect;
export type NewApiToken = typeof apiTokens.$inferInsert;

// Activity events table - append-only log for agent activity feed
export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    eventType: varchar("event_type", { length: 50 }).notNull(),
    description: text("description"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    userCreatedIdx: index("idx_activity_events_user").on(
      table.userId,
      table.createdAt,
    ),
    serverCreatedIdx: index("idx_activity_events_server").on(
      table.serverId,
      table.createdAt,
    ),
  }),
);

export type ActivityEventRecord = typeof activityEvents.$inferSelect;
export type NewActivityEvent = typeof activityEvents.$inferInsert;

// Artifacts table - agent-produced documents (HTML, markdown, JSON, image, text, whiteboard).
// F066: 'whiteboard' is realtime CRDT-backed; collaboration_mode defaults to 'realtime' for that
// type at the application layer. Other types remain 'solo' (F063 lock-based editing).
export const artifacts = pgTable(
  "artifacts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id").references(() => channels.id, {
      onDelete: "set null",
    }),
    // F065: category scope. Mutually exclusive with channelId — the SQL CHECK
    // `artifacts_scope_exclusive` rejects rows with both set. Both null = server scope.
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    type: varchar("type", { length: 20 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    summary: varchar("summary", { length: 500 }),
    content: text("content").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    pinned: boolean("pinned").notNull().default(false),
    // F063/ARCH-013: Lock-enforcement mode. Phase A always "solo"; Phase B will flip to "realtime" per-artifact for CRDT collaboration.
    collaborationMode: varchar("collaboration_mode", { length: 20 })
      .notNull()
      .default("solo"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    authorCreatedIdx: index("idx_artifacts_author").on(
      table.authorId,
      table.createdAt,
    ),
    serverCreatedIdx: index("idx_artifacts_server").on(
      table.serverId,
      table.createdAt,
    ),
    channelCreatedIdx: index("idx_artifacts_channel").on(
      table.channelId,
      table.createdAt,
    ),
    categoryCreatedIdx: index("idx_artifacts_category").on(
      table.categoryId,
      table.createdAt,
    ),
  }),
);

export type ArtifactRecord = typeof artifacts.$inferSelect;
export type NewArtifact = typeof artifacts.$inferInsert;

// F063: Artifact version snapshots. Rolling cap per artifact is the server's
// `artifactRetentionCap` setting (default 50, range 5–500). Oldest version is
// pruned on insert once the cap is hit. Restore is copy-forward (non-destructive).
export const artifactVersions = pgTable(
  "artifact_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    artifactId: uuid("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    // 1-based, sequential per artifact, monotonically increasing. Holes may exist when older versions are pruned.
    versionNumber: integer("version_number").notNull(),
    content: text("content").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    summary: varchar("summary", { length: 500 }),
    // Actor who saved this version (human user or agent)
    editorId: uuid("editor_id")
      .notNull()
      .references(() => actors.id, { onDelete: "cascade" }),
    // F063 security I-004: optional client-supplied nonce for retry idempotency (reuses the F062 pattern).
    // When present, duplicate saves with the same (artifact_id, save_nonce) return the originally stored row.
    saveNonce: uuid("save_nonce"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    // One version_number per artifact — catches concurrent-insert races at the DB layer.
    uniqueVersionPerArtifact: uniqueIndex("artifact_versions_unique_number").on(
      table.artifactId,
      table.versionNumber,
    ),
    // Partial unique index for saveNonce idempotency — only enforced when nonce is present.
    uniqueSaveNonce: uniqueIndex("artifact_versions_unique_save_nonce")
      .on(table.artifactId, table.saveNonce)
      .where(sql`save_nonce IS NOT NULL`),
    // Hot path: list versions for an artifact, newest first.
    artifactCreatedIdx: index("idx_artifact_versions_artifact_created").on(
      table.artifactId,
      table.createdAt,
    ),
  }),
);

export type ArtifactVersionRecord = typeof artifactVersions.$inferSelect;
export type NewArtifactVersion = typeof artifactVersions.$inferInsert;

// F058: Message ↔ Artifact reference junction table
export const messageArtifactRefs = pgTable(
  "message_artifact_refs",
  {
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    artifactId: uuid("artifact_id")
      .notNull()
      .references(() => artifacts.id, { onDelete: "cascade" }),
    position: smallint("position").notNull().default(0),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.messageId, table.artifactId] }),
    artifactIdx: index("idx_message_artifact_refs_artifact").on(
      table.artifactId,
    ),
  }),
);

export type MessageArtifactRefRecord = typeof messageArtifactRefs.$inferSelect;
export type NewMessageArtifactRef = typeof messageArtifactRefs.$inferInsert;

// =============================================================================
// F051: Vector Search (Embeddings)
// =============================================================================

/** Configured embedding dimensions — must match the DB column (see migration 0039) */
export const EMBEDDING_DIMENSIONS = parseInt(
  process.env.EMBEDDING_DIMENSIONS || "768",
  10,
);

// Custom pgvector type for Drizzle ORM
const vector = customType<{
  data: number[];
  driverParam: string;
  config: { dimensions: number };
}>({
  dataType(config) {
    return `vector(${config?.dimensions ?? 768})`;
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: unknown): number[] {
    if (typeof value === "string") {
      return value.slice(1, -1).split(",").map(Number);
    }
    return value as number[];
  },
});

export const embeddings = pgTable(
  "embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceType: varchar("source_type", { length: 20 }).notNull(),
    sourceId: uuid("source_id").notNull(),
    chunkIndex: integer("chunk_index").notNull().default(0),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    embedding: vector("embedding", {
      dimensions: EMBEDDING_DIMENSIONS,
    }).notNull(),
    model: varchar("model", { length: 50 })
      .notNull()
      .default("nomic-embed-text"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    sourceIdx: index("idx_embeddings_source").on(
      table.sourceType,
      table.sourceId,
    ),
    uniqueSourceChunk: uniqueIndex(
      "embeddings_source_type_source_id_chunk_index_key",
    ).on(table.sourceType, table.sourceId, table.chunkIndex),
  }),
);

export type EmbeddingRecord = typeof embeddings.$inferSelect;
export type NewEmbedding = typeof embeddings.$inferInsert;

// =============================================================================
// F053: Platform Settings (single-row global config)
// =============================================================================

export const platformSettings = pgTable("platform_settings", {
  id: varchar("id", { length: 20 }).primaryKey().default("global"),
  settings: jsonb("settings").notNull().default({}),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type PlatformSettingsRecord = typeof platformSettings.$inferSelect;

// =============================================================================
// F057: Inbound Webhooks
// =============================================================================

export const webhooks = pgTable(
  "webhooks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => actors.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 64 }).notNull(),
    tokenHash: varchar("token_hash", { length: 128 }).notNull(),
    tokenPrefix: varchar("token_prefix", { length: 12 }).notNull(),
    webhookType: varchar("webhook_type", { length: 20 })
      .notNull()
      .default("generic"),
    createdById: uuid("created_by_id")
      .notNull()
      .references(() => actors.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp("deleted_at"),
  },
  (table) => ({
    serverIdx: index("idx_webhooks_server")
      .on(table.serverId)
      .where(sql`${table.deletedAt} IS NULL`),
    channelIdx: index("idx_webhooks_channel")
      .on(table.channelId)
      .where(sql`${table.deletedAt} IS NULL`),
    tokenPrefixIdx: index("idx_webhooks_token_prefix")
      .on(table.tokenPrefix)
      .where(sql`${table.deletedAt} IS NULL`),
  }),
);

export type WebhookRecord = typeof webhooks.$inferSelect;
export type NewWebhook = typeof webhooks.$inferInsert;

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    webhookId: uuid("webhook_id")
      .notNull()
      .references(() => webhooks.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 10 }).notNull(),
    statusCode: integer("status_code"),
    requestBody: text("request_body"),
    errorMessage: text("error_message"),
    messageId: uuid("message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    durationMs: integer("duration_ms"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    webhookCreatedIdx: index("idx_webhook_deliveries_webhook").on(
      table.webhookId,
      table.createdAt,
    ),
  }),
);

export type WebhookDeliveryRecord = typeof webhookDeliveries.$inferSelect;
export type NewWebhookDelivery = typeof webhookDeliveries.$inferInsert;

// =============================================================================
// F060: Agent Bindings — agent-to-conversation mapping for OpenClaw governance
// =============================================================================

export const agentBindings = pgTable(
  "agent_bindings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => actors.id, { onDelete: "cascade" }),
    targetType: varchar("target_type", { length: 10 }).notNull(),
    targetId: uuid("target_id").notNull(),
    priority: integer("priority").notNull().default(0),
    enabled: boolean("enabled").notNull().default(true),
    requireMentionOverride: boolean("require_mention_override"),
    createdById: uuid("created_by_id")
      .notNull()
      .references(() => actors.id),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => ({
    uniqueBinding: uniqueIndex("idx_agent_bindings_unique").on(
      table.serverId,
      table.agentId,
      table.targetId,
    ),
    serverIdx: index("idx_agent_bindings_server").on(table.serverId),
    targetIdx: index("idx_agent_bindings_target").on(
      table.targetType,
      table.targetId,
    ),
    agentIdx: index("idx_agent_bindings_agent").on(table.agentId),
  }),
);

export type AgentBindingRecord = typeof agentBindings.$inferSelect;
export type NewAgentBinding = typeof agentBindings.$inferInsert;

// =============================================================================
// F062: Message nonce idempotency dedup table
// Retried POSTs that carry the same (scope_type, scope_id, author_id, nonce)
// triple return the originally stored message row instead of inserting a duplicate.
// See docs/features/f062-message-nonce-idempotency.md for the full contract.
// message_id is polymorphic (points into messages.id OR dm_messages.id depending
// on scope_type) and is therefore NOT a foreign key — the cleanup job in
// apps/gateway/src/jobs/cleanup-old-message-nonces.ts handles orphan sweep.
// =============================================================================

export const messageNonces = pgTable(
  "message_nonces",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    // "channel" | "dm" | "thread" — matches the SQL CHECK constraint
    scopeType: varchar("scope_type", { length: 16 }).notNull(),
    scopeId: uuid("scope_id").notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => actors.id, { onDelete: "cascade" }),
    nonce: varchar("nonce", { length: 64 }).notNull(),
    messageId: uuid("message_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    uniqueNonce: uniqueIndex("message_nonces_unique").on(
      table.scopeType,
      table.scopeId,
      table.authorId,
      table.nonce,
    ),
    createdAtIdx: index("message_nonces_created_at_idx").on(table.createdAt),
  }),
);

export type MessageNonceRecord = typeof messageNonces.$inferSelect;
export type NewMessageNonce = typeof messageNonces.$inferInsert;
