// Zod validation schemas for API requests

import { z } from 'zod';

// Auth schemas
export const registerSchema = z.object({
  email: z.string().email('Invalid email format'),
  username: z
    .string()
    .min(3, 'Username must be at least 3 characters')
    .max(32, 'Username must be at most 32 characters')
    .regex(
      /^[a-zA-Z0-9_]+$/,
      'Username can only contain letters, numbers, and underscores'
    ),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email format'),
  password: z.string().min(1, 'Password is required'),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(1, 'Verification token is required'),
});

export const resendVerificationSchema = z.object({
  email: z.string().email('Invalid email format'),
});

// Server schemas
export const createServerSchema = z.object({
  name: z
    .string()
    .min(1, 'Server name is required')
    .max(100, 'Server name must be at most 100 characters')
    .trim(),
  description: z.string().max(500, 'Description too long').optional(),
});

export const updateServerSchema = z.object({
  name: z
    .string()
    .min(1, 'Server name is required')
    .max(100, 'Server name must be at most 100 characters')
    .trim()
    .optional(),
  description: z.string().max(500, 'Description too long').nullable().optional(),
});

// Invite schemas
export const createInviteSchema = z.object({
  maxUses: z
    .number()
    .int()
    .positive('Max uses must be positive')
    .optional(),
  expiresIn: z
    .number()
    .int()
    .positive('Expiration must be positive')
    .max(604800, 'Max expiration is 7 days (604800 seconds)')
    .optional(),
});

// Category schemas
export const createCategorySchema = z.object({
  name: z
    .string()
    .min(1, 'Category name is required')
    .max(64, 'Category name must be at most 64 characters')
    .trim(),
  position: z.number().int().min(0).optional(),
});

export const updateCategorySchema = z.object({
  name: z
    .string()
    .min(1, 'Category name is required')
    .max(64, 'Category name must be at most 64 characters')
    .trim()
    .optional(),
  position: z.number().int().min(0).optional(),
});

// Channel name regex: lowercase letters, numbers, and hyphens only
const channelNameRegex = /^[a-z0-9-]+$/;

export const createChannelSchema = z.object({
  name: z
    .string()
    .min(1, 'Channel name is required')
    .max(64, 'Channel name must be at most 64 characters')
    .regex(
      channelNameRegex,
      'Channel name can only contain lowercase letters, numbers, and hyphens'
    )
    .transform((val) => val.toLowerCase().replace(/\s+/g, '-')),
  type: z.enum(['text', 'voice']),
  categoryId: z.string().uuid().optional().nullable(),
  topic: z.string().max(1024, 'Topic must be at most 1024 characters').optional(),
  position: z.number().int().min(0).optional(),
});

export const updateChannelSchema = z.object({
  name: z
    .string()
    .min(1, 'Channel name is required')
    .max(64, 'Channel name must be at most 64 characters')
    .regex(
      channelNameRegex,
      'Channel name can only contain lowercase letters, numbers, and hyphens'
    )
    .transform((val) => val.toLowerCase().replace(/\s+/g, '-'))
    .optional(),
  topic: z.string().max(1024, 'Topic must be at most 1024 characters').nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  position: z.number().int().min(0).optional(),
});

export const reorderChannelsSchema = z.object({
  channels: z.array(
    z.object({
      id: z.string().uuid(),
      position: z.number().int().min(0),
      categoryId: z.string().uuid().nullable().optional(),
    })
  ),
});

// Message schemas (F004)
export const createMessageSchema = z.object({
  content: z
    .string()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message must be at most 2000 characters'),
});

export const updateMessageSchema = z.object({
  content: z
    .string()
    .min(1, 'Message cannot be empty')
    .max(2000, 'Message must be at most 2000 characters'),
});

export const getMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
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

// Re-export zod for consumers
export { z };
