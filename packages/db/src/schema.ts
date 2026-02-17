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
  bigint,
  primaryKey,
  foreignKey,
  uniqueIndex,
  jsonb,
} from "drizzle-orm/pg-core";
import type { LinkPreview, ComponentMessage, AgentMeta } from "@commune/types";
import { sql } from "drizzle-orm";

// Users table
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 255 }).notNull().unique(),
    username: varchar("username", { length: 32 }).notNull().unique(),
    displayName: varchar("display_name", { length: 64 }),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    avatarUrl: text("avatar_url"),
    status: varchar("status", { length: 20 }).default("offline"),
    customStatus: varchar("custom_status", { length: 128 }),
    showActivityStatus: varchar("show_activity_status", { length: 10 })
      .notNull()
      .default("everyone"),
    // F045: Native Agent Integration (is_bot removed in migration 0029, replaced by user_type)
    userType: varchar("user_type", { length: 10 }).notNull().default("human"),
    ownerId: uuid("owner_id"),
    agentMeta: jsonb("agent_meta").$type<AgentMeta>(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    emailVerifiedManually: boolean("email_verified_manually").default(false), // F020: admin verified email
    verificationToken: varchar("verification_token", { length: 64 }),
    // F020: Global admin system fields
    suspendedAt: timestamp("suspended_at"), // When user was suspended
    suspendedUntil: timestamp("suspended_until"), // When suspension expires (null = permanent)
    passwordResetRequired: boolean("password_reset_required").default(false), // F020: force password reset
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    emailIdx: index("idx_users_email").on(table.email),
    usernameIdx: index("idx_users_username").on(table.username),
    ownerFk: foreignKey({
      columns: [table.ownerId],
      foreignColumns: [table.id],
      name: "users_owner_id_fkey",
    }).onDelete("cascade"),
    verificationTokenIdx: index("idx_users_verification_token").on(
      table.verificationToken,
    ),
    suspendedIdx: index("idx_users_suspended").on(table.suspendedAt), // F020
  }),
);

// Type exports for use in application code
export type UserRecord = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

// Servers table
export const servers = pgTable(
  "servers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 100 }).notNull(),
    iconUrl: text("icon_url"),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    description: text("description"),
    deletedAt: timestamp("deleted_at"),
    // F045: Agent settings
    agentsEnabled: boolean("agents_enabled").notNull().default(false),
    maxAgentsPerUser: integer("max_agents_per_user").notNull().default(3),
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
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "set null" }),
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
// F020: Plugin System
// =============================================================================

// Plugin permission keys for the permissions JSONB field
export type PluginPermissionKey =
  | "readMessages"
  | "sendMessages"
  | "manageMessages"
  | "manageRoles"
  | "manageChannels"
  | "readMemberList"
  | "readPresence"
  | "joinVoice"
  | "useStorage";

// Plugin categories for marketplace browsing
export type PluginCategory =
  | "moderation"
  | "fun"
  | "utilities"
  | "integrations"
  | "productivity";

// Plugins table - marketplace catalog of available plugins
export const plugins = pgTable(
  "plugins",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 64 }).notNull().unique(),
    description: text("description").notNull(),
    version: varchar("version", { length: 32 }).notNull(),
    author: varchar("author", { length: 64 }).notNull(),
    iconUrl: text("icon_url"),
    permissions: jsonb("permissions").$type<PluginPermissionKey[]>().notNull(),
    entryPoint: text("entry_point").notNull().unique(),
    category: varchar("category", { length: 32 })
      .notNull()
      .$type<PluginCategory>(),
    downloadCount: integer("download_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    nameIdx: index("idx_plugins_name").on(table.name),
    categoryIdx: index("idx_plugins_category").on(table.category),
    downloadCountIdx: index("idx_plugins_download_count").on(
      table.downloadCount,
    ),
  }),
);

export type PluginRecord = typeof plugins.$inferSelect;
export type NewPlugin = typeof plugins.$inferInsert;

// Installed plugins table - plugins installed per server
export const installedPlugins = pgTable(
  "installed_plugins",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pluginId: uuid("plugin_id")
      .notNull()
      .references(() => plugins.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    config: jsonb("config").$type<Record<string, unknown>>().default({}),
    installedBy: uuid("installed_by")
      .notNull()
      .references(() => users.id, { onDelete: "set null" }),
    installedAt: timestamp("installed_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    pluginServerUnique: uniqueIndex("unique_plugin_server").on(
      table.pluginId,
      table.serverId,
    ),
    serverIdx: index("idx_installed_plugins_server").on(table.serverId),
    pluginIdx: index("idx_installed_plugins_plugin").on(table.pluginId),
    enabledIdx: index("idx_installed_plugins_enabled").on(
      table.serverId,
      table.enabled,
    ),
  }),
);

export type InstalledPluginRecord = typeof installedPlugins.$inferSelect;
export type NewInstalledPlugin = typeof installedPlugins.$inferInsert;

// Plugin storage table - key-value storage per plugin installation
export const pluginStorage = pgTable(
  "plugin_storage",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    installedPluginId: uuid("installed_plugin_id")
      .notNull()
      .references(() => installedPlugins.id, { onDelete: "cascade" }),
    key: varchar("key", { length: 255 }).notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    installKeyUnique: uniqueIndex("unique_installed_plugin_key").on(
      table.installedPluginId,
      table.key,
    ),
    installedPluginIdx: index("idx_plugin_storage_installed").on(
      table.installedPluginId,
    ),
  }),
);

export type PluginStorageRecord = typeof pluginStorage.$inferSelect;
export type NewPluginStorage = typeof pluginStorage.$inferInsert;

// Plugin commands table - persists slash command metadata for durability
export interface PluginCommandOptionRecord {
  name: string;
  description: string;
  type: "string" | "number" | "boolean" | "user" | "channel";
  required: boolean;
}

export const pluginCommands = pgTable(
  "plugin_commands",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    installedPluginId: uuid("installed_plugin_id")
      .notNull()
      .references(() => installedPlugins.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 32 }).notNull(),
    description: varchar("description", { length: 100 }).notNull().default(""),
    options: jsonb("options")
      .$type<PluginCommandOptionRecord[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    pluginCommandNameUnique: uniqueIndex("unique_plugin_command_name").on(
      table.installedPluginId,
      table.name,
    ),
    serverIdx: index("idx_plugin_commands_server").on(table.serverId),
    installedPluginIdx: index("idx_plugin_commands_installed").on(
      table.installedPluginId,
    ),
  }),
);

export type PluginCommandRecord = typeof pluginCommands.$inferSelect;
export type NewPluginCommand = typeof pluginCommands.$inferInsert;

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
// F029: Bomberman Game System
// =============================================================================

// Cell types for game map grid
export type GameCellType = 0 | 1 | 2 | 3; // 0=empty, 1=indestructible, 2=destructible, 3=spawn

// Spawn point position
export interface SpawnPoint {
  x: number;
  y: number;
}

// Game settings stored in sessions
export interface BombermanGameSettings {
  initialBombs: number;
  initialRange: number;
  timeLimit: number; // seconds, 0 = unlimited
  suddenDeath: boolean;
  maxPlayers: number;
}

// Game maps table - stores preset and custom map layouts
export const gameMaps = pgTable(
  "bomberman_maps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 64 }).notNull(),
    gameType: varchar("game_type", { length: 32 })
      .notNull()
      .default("bomberman"),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    cells: jsonb("cells").$type<GameCellType[][]>().notNull(),
    spawnPoints: jsonb("spawn_points").$type<SpawnPoint[]>().notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    isPublic: boolean("is_public").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    serverId: uuid("server_id").references(() => servers.id, {
      onDelete: "cascade",
    }),
    playCount: integer("play_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    typeIdx: index("idx_bomberman_maps_type").on(
      table.gameType,
      table.isPublic,
    ),
    serverIdx: index("idx_bomberman_maps_server").on(table.serverId),
    defaultIdx: index("idx_bomberman_maps_default").on(
      table.isDefault,
      table.gameType,
    ),
  }),
);

export type GameMapRecord = typeof gameMaps.$inferSelect;
export type NewGameMap = typeof gameMaps.$inferInsert;

// Game sessions table - historical record of completed games
export const gameSessions = pgTable(
  "bomberman_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    gameType: varchar("game_type", { length: 32 })
      .notNull()
      .default("bomberman"),
    mapId: uuid("map_id").references(() => gameMaps.id, {
      onDelete: "set null",
    }),
    hostId: uuid("host_id")
      .notNull()
      .references(() => users.id),
    winnerId: uuid("winner_id").references(() => users.id),
    status: varchar("status", { length: 20 }).notNull().default("completed"),
    settings: jsonb("settings").$type<BombermanGameSettings>().notNull(),
    playerCount: integer("player_count").notNull().default(0),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at"),
    endedAt: timestamp("ended_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    serverIdx: index("idx_bomberman_sessions_server").on(
      table.serverId,
      table.createdAt,
    ),
    channelIdx: index("idx_bomberman_sessions_channel").on(
      table.channelId,
      table.createdAt,
    ),
    hostIdx: index("idx_bomberman_sessions_host").on(table.hostId),
  }),
);

export type GameSessionRecord = typeof gameSessions.$inferSelect;
export type NewGameSession = typeof gameSessions.$inferInsert;

// Game session players table - per-match player statistics
export const gameSessionPlayers = pgTable(
  "bomberman_session_players",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => gameSessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    placement: integer("placement"),
    kills: integer("kills").notNull().default(0),
    deaths: integer("deaths").notNull().default(0),
    bombsPlaced: integer("bombs_placed").notNull().default(0),
    powerupsCollected: integer("powerups_collected").notNull().default(0),
    blocksDestroyed: integer("blocks_destroyed").notNull().default(0),
    survivalTimeMs: integer("survival_time_ms"),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.sessionId, table.userId] }),
    userIdx: index("idx_bomberman_session_players_user").on(table.userId),
  }),
);

export type GameSessionPlayerRecord = typeof gameSessionPlayers.$inferSelect;
export type NewGameSessionPlayer = typeof gameSessionPlayers.$inferInsert;

// Player stats table - aggregated leaderboard data per server
export const gamePlayerStats = pgTable(
  "bomberman_player_stats",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    gameType: varchar("game_type", { length: 32 })
      .notNull()
      .default("bomberman"),
    gamesPlayed: integer("games_played").notNull().default(0),
    wins: integer("wins").notNull().default(0),
    totalKills: integer("total_kills").notNull().default(0),
    totalDeaths: integer("total_deaths").notNull().default(0),
    totalBombs: integer("total_bombs").notNull().default(0),
    totalPowerups: integer("total_powerups").notNull().default(0),
    winStreak: integer("win_streak").notNull().default(0),
    bestWinStreak: integer("best_win_streak").notNull().default(0),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.serverId, table.gameType] }),
    serverWinsIdx: index("idx_bomberman_player_stats_server_wins").on(
      table.serverId,
      table.wins,
    ),
    serverGamesIdx: index("idx_bomberman_player_stats_server_games").on(
      table.serverId,
      table.gamesPlayed,
    ),
  }),
);

export type GamePlayerStatsRecord = typeof gamePlayerStats.$inferSelect;
export type NewGamePlayerStats = typeof gamePlayerStats.$inferInsert;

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
// F024a: Bot Framework (Webhook-Based)
// =============================================================================

// Bot trigger configuration stored as JSONB
export interface BotTriggersConfig {
  onMention: boolean;
  keywords?: string[];
}

// Bots table - registered bots per server
export const bots = pgTable(
  "bots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    serverId: uuid("server_id")
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    name: varchar("name", { length: 64 }).notNull(),
    avatarUrl: text("avatar_url"),
    webhookUrl: text("webhook_url").notNull(),
    webhookSecret: varchar("webhook_secret", { length: 128 }).notNull(),
    description: text("description"),
    enabled: boolean("enabled").notNull().default(true),
    config: jsonb("config").$type<{ triggers: BotTriggersConfig }>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    serverIdx: index("idx_bots_server").on(table.serverId),
    serverNameIdx: uniqueIndex("idx_bots_server_name").on(
      table.serverId,
      table.name,
    ),
    userIdx: index("idx_bots_user").on(table.userId),
    serverEnabledIdx: index("idx_bots_server_enabled").on(
      table.serverId,
      table.enabled,
    ),
  }),
);

export type BotRecord = typeof bots.$inferSelect;
export type NewBot = typeof bots.$inferInsert;

// Bot invocations table - logs of webhook calls for debugging
export const botInvocations = pgTable(
  "bot_invocations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    botId: uuid("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    triggerMessageId: uuid("trigger_message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    responseMessageId: uuid("response_message_id").references(
      () => messages.id,
      { onDelete: "set null" },
    ),
    triggerType: varchar("trigger_type", { length: 32 }).notNull(),
    webhookStatus: integer("webhook_status"),
    webhookDurationMs: integer("webhook_duration_ms"),
    error: text("error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    botCreatedIdx: index("idx_bot_invocations_bot_created").on(
      table.botId,
      table.createdAt,
    ),
  }),
);

export type BotInvocationRecord = typeof botInvocations.$inferSelect;
export type NewBotInvocation = typeof botInvocations.$inferInsert;

// =============================================================================
// F038: Agent Memory Store
// =============================================================================

// Agent memory table - persistent key-value storage per agent/bot user (users.user_type IN ('bot','agent'))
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

// Artifacts table - agent-produced documents (HTML, markdown, JSON, image, text)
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
    type: varchar("type", { length: 20 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    summary: varchar("summary", { length: 500 }),
    content: text("content").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    pinned: boolean("pinned").notNull().default(false),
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
  }),
);

export type ArtifactRecord = typeof artifacts.$inferSelect;
export type NewArtifact = typeof artifacts.$inferInsert;
