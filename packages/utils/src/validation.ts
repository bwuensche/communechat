// Zod validation schemas for API requests

import { z } from "zod";

// Auth schemas
// NOTE: Password fields expect SHA-256 hash (64 hex chars) due to client-side hashing.
// See ADR-006 for security architecture details.
export const registerSchema = z.object({
  email: z.string().email("Invalid email format"),
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(32, "Username must be at most 32 characters")
    .regex(
      /^[a-zA-Z0-9_]+$/,
      "Username can only contain letters, numbers, and underscores",
    ),
  password: z
    .string()
    .length(64, "Invalid password format")
    .regex(/^[a-f0-9]{64}$/, "Invalid password format"),
});

export const loginSchema = z.object({
  email: z.string().email("Invalid email format"),
  password: z
    .string()
    .length(64, "Invalid password format")
    .regex(/^[a-f0-9]{64}$/, "Invalid password format"),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, "Refresh token is required"),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(1, "Verification token is required"),
});

export const resendVerificationSchema = z.object({
  email: z.string().email("Invalid email format"),
});

// Server schemas
export const createServerSchema = z.object({
  name: z
    .string()
    .min(1, "Server name is required")
    .max(100, "Server name must be at most 100 characters")
    .trim(),
  description: z.string().max(500, "Description too long").optional(),
});

export const updateServerSchema = z.object({
  name: z
    .string()
    .min(1, "Server name is required")
    .max(100, "Server name must be at most 100 characters")
    .trim()
    .optional(),
  description: z
    .string()
    .max(500, "Description too long")
    .nullable()
    .optional(),
});

// Invite schemas
export const createInviteSchema = z.object({
  maxUses: z.number().int().positive("Max uses must be positive").optional(),
  expiresIn: z
    .number()
    .int()
    .positive("Expiration must be positive")
    .max(604800, "Max expiration is 7 days (604800 seconds)")
    .optional(),
});

// Category schemas
export const createCategorySchema = z.object({
  name: z
    .string()
    .min(1, "Category name is required")
    .max(64, "Category name must be at most 64 characters")
    .trim(),
  position: z.number().int().min(0).optional(),
});

export const updateCategorySchema = z.object({
  name: z
    .string()
    .min(1, "Category name is required")
    .max(64, "Category name must be at most 64 characters")
    .trim()
    .optional(),
  position: z.number().int().min(0).optional(),
});

// Channel name regex: lowercase letters, numbers, and hyphens only
const channelNameRegex = /^[a-z0-9-]+$/;

export const createChannelSchema = z.object({
  name: z
    .string()
    .min(1, "Channel name is required")
    .max(64, "Channel name must be at most 64 characters")
    .regex(
      channelNameRegex,
      "Channel name can only contain lowercase letters, numbers, and hyphens",
    )
    .transform((val) => val.toLowerCase().replace(/\s+/g, "-")),
  type: z.enum(["text", "voice"]),
  categoryId: z.string().uuid().optional().nullable(),
  topic: z
    .string()
    .max(1024, "Topic must be at most 1024 characters")
    .optional(),
  position: z.number().int().min(0).optional(),
});

export const updateChannelSchema = z.object({
  name: z
    .string()
    .min(1, "Channel name is required")
    .max(64, "Channel name must be at most 64 characters")
    .regex(
      channelNameRegex,
      "Channel name can only contain lowercase letters, numbers, and hyphens",
    )
    .transform((val) => val.toLowerCase().replace(/\s+/g, "-"))
    .optional(),
  topic: z
    .string()
    .max(1024, "Topic must be at most 1024 characters")
    .nullable()
    .optional(),
  categoryId: z.string().uuid().nullable().optional(),
  position: z.number().int().min(0).optional(),
});

export const reorderChannelsSchema = z.object({
  channels: z.array(
    z.object({
      id: z.string().uuid(),
      position: z.number().int().min(0),
      categoryId: z.string().uuid().nullable().optional(),
    }),
  ),
});

// Message schemas (F004)
export const createMessageSchema = z
  .object({
    content: z.string().max(2000, "Message must be at most 2000 characters"),
    fileIds: z
      .array(z.string().uuid())
      .max(10, "Maximum 10 files per message")
      .optional(),
    nonce: z.string().max(64).optional(),
  })
  .refine(
    (data) =>
      data.content.trim().length > 0 ||
      (data.fileIds && data.fileIds.length > 0),
    {
      message: "Message must have either content or file attachments",
      path: ["content"],
    },
  );

export const updateMessageSchema = z.object({
  content: z
    .string()
    .min(1, "Message cannot be empty")
    .max(2000, "Message must be at most 2000 characters"),
});

export const getMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
  authorId: z.string().uuid().optional(),
  around: z.string().uuid().optional(),
});

// Role schemas (F005)
const hexColorRegex = /^#[0-9A-Fa-f]{6}$/;

// 64-bit unsigned max — matches PostgreSQL BIGINT storage
const MAX_PERMISSION_BITMAP = (1n << 64n) - 1n;

const permissionBitmapSchema = z
  .string()
  .refine((val) => {
    try {
      const b = BigInt(val);
      return b >= 0n && b <= MAX_PERMISSION_BITMAP;
    } catch {
      return false;
    }
  }, "Invalid permissions value: must be a non-negative integer within 64-bit range")
  .transform((val) => BigInt(val));

export const createRoleSchema = z.object({
  name: z
    .string()
    .min(1, "Role name is required")
    .max(64, "Role name must be at most 64 characters")
    .trim(),
  color: z
    .string()
    .regex(hexColorRegex, "Color must be a valid hex color (e.g., #FF5733)")
    .optional()
    .nullable(),
  permissions: permissionBitmapSchema.optional(),
});

export const updateRoleSchema = z.object({
  name: z
    .string()
    .min(1, "Role name is required")
    .max(64, "Role name must be at most 64 characters")
    .trim()
    .optional(),
  color: z
    .string()
    .regex(hexColorRegex, "Color must be a valid hex color (e.g., #FF5733)")
    .nullable()
    .optional(),
  permissions: permissionBitmapSchema.optional(),
});

export const reorderRolesSchema = z.object({
  roles: z
    .array(
      z.object({
        id: z.string().uuid(),
        position: z.number().int().min(0),
      }),
    )
    .max(50, "Cannot reorder more than 50 roles at once"),
});

export const updateMemberRolesSchema = z.object({
  roleIds: z
    .array(z.string().uuid())
    .max(50, "Cannot assign more than 50 roles"),
});

export const updateMemberNicknameSchema = z.object({
  nickname: z
    .string()
    .max(32, "Nickname must be at most 32 characters")
    .nullable(),
});

export const getMembersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.string().uuid().optional(),
});

// Member search schema (F036)
export const searchMembersQuerySchema = z.object({
  q: z
    .string()
    .max(32, "Search query must be at most 32 characters")
    .default(""),
  limit: z.coerce.number().int().min(1).max(20).default(8),
  userType: z.enum(["human", "bot", "agent"]).optional(),
});

// Voice schemas (F006)
export const updateVoiceStateSchema = z.object({
  muted: z.boolean().optional(),
  deafened: z.boolean().optional(),
  speaking: z.boolean().optional(),
});

// Presence schemas (F008)
export const updatePresenceSchema = z.object({
  status: z.enum(["online", "idle", "dnd", "offline"]).optional(),
  customStatus: z
    .string()
    .max(128, "Custom status must be at most 128 characters")
    .nullable()
    .optional(),
});

export const batchPresenceSchema = z.object({
  userIds: z
    .array(z.string().uuid("Invalid user ID format"))
    .min(1, "At least one user ID is required")
    .max(100, "Maximum 100 users per batch"),
});

// Shared param schemas
export const serverIdParamSchema = z.object({
  serverId: z.string().uuid("Invalid server ID"),
});

export type ServerIdParamInput = z.infer<typeof serverIdParamSchema>;

// Search schemas (F010)
export const searchMessagesQuerySchema = z.object({
  q: z
    .string()
    .min(2, "Search query must be at least 2 characters")
    .max(1000, "Search query must be at most 1000 characters"),
  channelId: z.string().uuid().optional(),
  authorId: z.string().uuid().optional(),
  before: z
    .string()
    .refine(
      (val) => /^\d{4}-\d{2}-\d{2}$/.test(val) || !isNaN(Date.parse(val)),
      {
        message:
          "before must be a valid date (YYYY-MM-DD) or ISO 8601 datetime",
      },
    )
    .optional(),
  after: z
    .string()
    .refine(
      (val) => /^\d{4}-\d{2}-\d{2}$/.test(val) || !isNaN(Date.parse(val)),
      {
        message: "after must be a valid date (YYYY-MM-DD) or ISO 8601 datetime",
      },
    )
    .optional(),
  hasFile: z.coerce.boolean().optional(),
  hasLink: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

// Type exports
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

export type CreateServerInput = z.infer<typeof createServerSchema>;
export type UpdateServerInput = z.infer<typeof updateServerSchema>;
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateChannelInput = z.infer<typeof createChannelSchema>;
export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;
export type ReorderChannelsInput = z.infer<typeof reorderChannelsSchema>;

export type CreateMessageInput = z.infer<typeof createMessageSchema>;
export type UpdateMessageInput = z.infer<typeof updateMessageSchema>;
export type GetMessagesQueryInput = z.infer<typeof getMessagesQuerySchema>;

export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type ReorderRolesInput = z.infer<typeof reorderRolesSchema>;
export type UpdateMemberRolesInput = z.infer<typeof updateMemberRolesSchema>;
export type UpdateMemberNicknameInput = z.infer<
  typeof updateMemberNicknameSchema
>;
export type GetMembersQueryInput = z.infer<typeof getMembersQuerySchema>;
export type SearchMembersQueryInput = z.infer<typeof searchMembersQuerySchema>;

export type UpdateVoiceStateInput = z.infer<typeof updateVoiceStateSchema>;

export type UpdatePresenceInput = z.infer<typeof updatePresenceSchema>;
export type BatchPresenceInput = z.infer<typeof batchPresenceSchema>;

export type SearchMessagesQueryInput = z.infer<
  typeof searchMessagesQuerySchema
>;

// DM schemas (F013)
export const createDMConversationSchema = z.object({
  participantIds: z
    .array(z.string().uuid())
    .min(1, "At least one participant is required")
    .max(
      9,
      "Maximum 9 other participants allowed (10 total including creator)",
    ),
  name: z
    .string()
    .min(1, "Group name is required")
    .max(100, "Group name must be at most 100 characters")
    .trim()
    .optional(),
});

export const findOrCreateDMSchema = z.object({
  targetUserId: z.string().uuid("Invalid user ID"),
});

export const createDMMessageSchema = z
  .object({
    content: z.string().max(2000, "Message must be at most 2000 characters"),
    nonce: z.string().optional(),
    fileIds: z
      .array(z.string().uuid())
      .max(10, "Maximum 10 files per message")
      .optional(),
  })
  .refine(
    (data) =>
      data.content.trim().length > 0 ||
      (data.fileIds && data.fileIds.length > 0),
    {
      message: "Message must have either content or file attachments",
      path: ["content"],
    },
  );

export const updateDMMessageSchema = z.object({
  content: z
    .string()
    .min(1, "Message cannot be empty")
    .max(2000, "Message must be at most 2000 characters"),
});

export const getDMMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
});

export const getDMConversationsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().uuid().optional(),
});

export const updateDMGroupNameSchema = z.object({
  name: z
    .string()
    .min(1, "Group name is required")
    .max(100, "Group name must be at most 100 characters")
    .trim(),
});

export const addDMParticipantSchema = z.object({
  userId: z.string().uuid("Invalid user ID"),
});

export const userSearchQuerySchema = z.object({
  q: z
    .string()
    .min(3, "Search query must be at least 3 characters")
    .max(32, "Search query must be at most 32 characters"),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

// DM type exports
export type CreateDMConversationInput = z.infer<
  typeof createDMConversationSchema
>;
export type FindOrCreateDMInput = z.infer<typeof findOrCreateDMSchema>;
export type CreateDMMessageInput = z.infer<typeof createDMMessageSchema>;
export type UpdateDMMessageInput = z.infer<typeof updateDMMessageSchema>;
export type GetDMMessagesQueryInput = z.infer<typeof getDMMessagesQuerySchema>;
export type GetDMConversationsQueryInput = z.infer<
  typeof getDMConversationsQuerySchema
>;
export type UpdateDMGroupNameInput = z.infer<typeof updateDMGroupNameSchema>;
export type AddDMParticipantInput = z.infer<typeof addDMParticipantSchema>;
export type UserSearchQueryInput = z.infer<typeof userSearchQuerySchema>;

// Stream schemas (F014)
export const streamQualitySchema = z.enum([
  "720p30",
  "1080p30",
  "1080p60",
  "1440p30",
  "1440p60",
]);

export const startStreamSchema = z.object({
  title: z
    .string()
    .max(100, "Stream title must be at most 100 characters")
    .trim()
    .optional(),
  quality: streamQualitySchema.optional().default("1080p30"),
});

export const streamChatSchema = z.object({
  content: z
    .string()
    .min(1, "Message cannot be empty")
    .max(500, "Message must be at most 500 characters"),
});

export const getStreamChatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

// Stream type exports
export type StreamQualityInput = z.infer<typeof streamQualitySchema>;
export type StartStreamInput = z.infer<typeof startStreamSchema>;
export type StreamChatInput = z.infer<typeof streamChatSchema>;
export type GetStreamChatQueryInput = z.infer<typeof getStreamChatQuerySchema>;

// Plugin schemas (F021b)
export const pluginCategorySchema = z.enum([
  "moderation",
  "fun",
  "utilities",
  "integrations",
  "productivity",
]);

export const listPluginsQuerySchema = z.object({
  category: pluginCategorySchema.optional(),
  search: z
    .string()
    .max(100, "Search query must be at most 100 characters")
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const installPluginSchema = z.object({
  config: z.record(z.unknown()).optional(),
});

export const updateInstalledPluginSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.unknown()).optional(),
});

// Plugin type exports
export type PluginCategoryInput = z.infer<typeof pluginCategorySchema>;
export type ListPluginsQueryInput = z.infer<typeof listPluginsQuerySchema>;
export type InstallPluginInput = z.infer<typeof installPluginSchema>;
export type UpdateInstalledPluginInput = z.infer<
  typeof updateInstalledPluginSchema
>;

// Message streaming schemas (F037)
export const appendStreamContentSchema = z.object({
  content: z.string().max(16000, "Content chunk too large"),
});

export type AppendStreamContentInput = z.infer<
  typeof appendStreamContentSchema
>;

// Plugin storage schemas (F021c)
export const storageKeySchema = z
  .string()
  .min(1, "Storage key is required")
  .max(255, "Storage key must be at most 255 characters");

export const storageValueSchema = z.object({
  value: z.unknown(),
});

export const storageListQuerySchema = z.object({
  prefix: z
    .string()
    .max(255, "Prefix must be at most 255 characters")
    .optional(),
});

// Plugin storage type exports
export type StorageKeyInput = z.infer<typeof storageKeySchema>;
export type StorageValueInput = z.infer<typeof storageValueSchema>;
export type StorageListQueryInput = z.infer<typeof storageListQuerySchema>;

// Agent API schemas (F038)

const agentContextIncludeValues = [
  "pins",
  "files",
  "participants",
  "threads",
] as const;

export const agentContextQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  include: z
    .string()
    .transform((val) => val.split(",").filter(Boolean))
    .pipe(z.array(z.enum(agentContextIncludeValues)))
    .optional(),
  since: z
    .string()
    .datetime({ message: "since must be a valid ISO 8601 datetime" })
    .optional(),
});

export const agentActivityQuerySchema = z.object({
  since: z
    .string()
    .datetime({ message: "since must be a valid ISO 8601 datetime" }),
});

export const agentSearchQuerySchema = z.object({
  q: z
    .string()
    .min(1, "Search query is required")
    .max(1000, "Search query must be at most 1000 characters"),
  channelIds: z
    .string()
    .transform((val) => val.split(",").filter(Boolean))
    .pipe(z.array(z.string().uuid("Invalid channel ID")).max(25))
    .optional(),
  channelNames: z
    .string()
    .transform((val) => val.split(",").filter(Boolean))
    .pipe(z.array(z.string().min(1).max(64)).max(25))
    .optional(),
  from: z.string().max(32).optional(),
  before: z
    .string()
    .refine(
      (val) => /^\d{4}-\d{2}-\d{2}$/.test(val) || !isNaN(Date.parse(val)),
      {
        message:
          "before must be a valid date (YYYY-MM-DD) or ISO 8601 datetime",
      },
    )
    .optional(),
  after: z
    .string()
    .refine(
      (val) => /^\d{4}-\d{2}-\d{2}$/.test(val) || !isNaN(Date.parse(val)),
      {
        message: "after must be a valid date (YYYY-MM-DD) or ISO 8601 datetime",
      },
    )
    .optional(),
  hasFile: z.coerce.boolean().optional(),
  hasLink: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
  includeFacets: z.coerce.boolean().optional(),
  inThread: z.string().uuid("Invalid thread ID").optional(),
});

export const agentMemoryListQuerySchema = z.object({
  prefix: z
    .string()
    .max(255, "Prefix must be at most 255 characters")
    .optional(),
});

export const agentMemoryKeyParamSchema = z.object({
  key: z
    .string()
    .min(1, "Key is required")
    .max(255, "Key must be at most 255 characters"),
});

const MAX_MEMORY_VALUE_SIZE = 64_000; // 64KB

export const agentMemorySetBodySchema = z.object({
  value: z.unknown().refine(
    (v) => {
      try {
        return JSON.stringify(v).length <= MAX_MEMORY_VALUE_SIZE;
      } catch {
        return false;
      }
    },
    {
      message: `Memory value must be at most ${MAX_MEMORY_VALUE_SIZE} bytes when serialized`,
    },
  ),
});

// Agent Thread API schemas (F043)

export const agentThreadListQuerySchema = z.object({
  since: z
    .string()
    .datetime({ message: "since must be a valid ISO 8601 datetime" })
    .optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["active", "archived", "all"]).default("active"),
  channelId: z.string().uuid().optional(),
});

const agentThreadContextIncludeValues = [
  "reactions",
  "attachments",
  "participants",
] as const;

export const agentThreadContextQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  since: z
    .string()
    .datetime({ message: "since must be a valid ISO 8601 datetime" })
    .optional(),
  include: z
    .string()
    .transform((val) => val.split(",").filter(Boolean))
    .pipe(z.array(z.enum(agentThreadContextIncludeValues)))
    .optional(),
});

export const agentThreadActivityQuerySchema = z.object({
  since: z
    .string()
    .datetime({ message: "since must be a valid ISO 8601 datetime" }),
  channelId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const batchMessagesBodySchema = z.object({
  messageIds: z
    .array(z.string().uuid("Invalid message ID"))
    .min(1, "At least one message ID is required")
    .max(50, "Maximum 50 messages per batch"),
});

// Agent Thread API type exports
export type AgentThreadListQueryInput = z.infer<
  typeof agentThreadListQuerySchema
>;
export type AgentThreadContextQueryInput = z.infer<
  typeof agentThreadContextQuerySchema
>;
export type AgentThreadActivityQueryInput = z.infer<
  typeof agentThreadActivityQuerySchema
>;
export type BatchMessagesBodyInput = z.infer<typeof batchMessagesBodySchema>;

// Agent API type exports
export type AgentContextQueryInput = z.infer<typeof agentContextQuerySchema>;
export type AgentActivityQueryInput = z.infer<typeof agentActivityQuerySchema>;
export type AgentSearchQueryInput = z.infer<typeof agentSearchQuerySchema>;
export type AgentMemoryListQueryInput = z.infer<
  typeof agentMemoryListQuerySchema
>;
export type AgentMemoryKeyParamInput = z.infer<
  typeof agentMemoryKeyParamSchema
>;
export type AgentMemorySetBodyInput = z.infer<typeof agentMemorySetBodySchema>;

// Re-export zod for consumers
export { z };
