// F020: Global Admin System - Types and Interfaces

import type { User } from "../entities";

// ============================================================================
// Data Types (from database)
// ============================================================================

export interface GlobalAdmin {
  userId: string;
  grantedBy: string | null;
  grantedAt: Date;
  revokedAt: Date | null;
  reason: string | null;
  createdAt: Date;
}

export interface UserSuspension {
  id: string;
  userId: string;
  suspendedBy: string;
  reason: string;
  expiresAt: Date | null; // null = permanent
  createdAt: Date;
  liftedAt: Date | null;
  liftedBy: string | null;
}

export interface GlobalActivityLog {
  id: string;
  actorId: string;
  actionType: string;
  targetType: string | null;
  targetId: string | null;
  changes: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface UserLoginHistory {
  id: string;
  userId: string;
  ipAddress: string;
  userAgent: string | null;
  success: boolean;
  failureReason: string | null;
  createdAt: Date;
}

// ============================================================================
// API Request/Response Types
// ============================================================================

// User Management
export interface CreateUserRequest {
  email: string;
  username: string;
  password: string;
  grantGlobalAdmin?: boolean;
}

export interface SuspendUserRequest {
  reason: string;
  expiresAt?: Date; // null = permanent
}

export interface UnsuspendUserRequest {
  reason?: string;
}

export interface ForcePasswordResetRequest {
  reason?: string;
}

export interface GrantGlobalAdminRequest {
  reason?: string;
}

export interface RevokeGlobalAdminRequest {
  reason?: string;
}

// List/Search Responses
export interface UserFilter {
  search?: string; // Search by username or email
  verified?: boolean; // Filter by email verified status
  suspended?: boolean; // Filter by suspension status
  admin?: boolean; // Filter by global admin status
  limit?: number;
  offset?: number;
}

export interface UserListResponse {
  users: UserWithActivity[];
  total: number;
  hasMore: boolean;
}

export interface UserWithActivity {
  user: User;
  isGlobalAdmin: boolean;
  userType: "human" | "bot" | "agent";
  suspendedAt: Date | null;
  suspendedUntil: Date | null;
  lastLoginAt: Date | null;
  loginCount: number;
  serverCount: number;
}

export interface UserDetailResponse {
  user: User;
  isGlobalAdmin: boolean;
  suspension: UserSuspension | null;
  activity: UserActivity;
  servers: ServerSummary[];
}

// Activity & Stats
export interface UserActivity {
  loginHistory: UserLoginHistory[];
  suspensionHistory: UserSuspension[];
  createdAt: Date;
  lastLoginAt: Date | null;
}

export interface ServerSummary {
  id: string;
  name: string;
  iconUrl: string | null;
  ownerId: string;
  ownerName: string;
  memberCount: number;
  channelCount: number;
  createdAt: Date;
}

export interface PlatformStats {
  totalUsers: number;
  activeUsers: {
    today: number;
    week: number;
    month: number;
  };
  totalServers: number;
  totalChannels: number;
  totalMessages: number;
  globalAdminCount: number;
  suspendedUserCount: number;
  emailVerifiedCount: number;
  registrationsToday: number;
  newServersToday: number;
}

export interface GrowthMetrics {
  date: Date;
  newUsers: number;
  newServers: number;
  activeUsers: number;
}

export interface ActivityLogFilter {
  actionType?: string;
  actorId?: string;
  targetType?: string;
  targetId?: string;
  dateFrom?: Date;
  dateTo?: Date;
  limit?: number;
  offset?: number;
}

export interface ActivityLogResponse {
  logs: GlobalActivityLog[];
  total: number;
  hasMore: boolean;
}

// ============================================================================
// Admin Action Types (for logging)
// ============================================================================

export enum AdminActionType {
  // User management
  USER_CREATED = "USER_CREATED",
  USER_SUSPENDED = "USER_SUSPENDED",
  USER_UNSUSPENDED = "USER_UNSUSPENDED",
  USER_EMAIL_VERIFIED = "USER_EMAIL_VERIFIED",
  USER_PASSWORD_RESET_FORCED = "USER_PASSWORD_RESET_FORCED",
  USER_DELETED = "USER_DELETED",

  // Bot status management
  USER_BOT_STATUS_CHANGED = "USER_BOT_STATUS_CHANGED",

  // Admin management
  ADMIN_GRANTED = "ADMIN_GRANTED",
  ADMIN_REVOKED = "ADMIN_REVOKED",

  // System
  SYSTEM_SETTING_CHANGED = "SYSTEM_SETTING_CHANGED",
}

// ============================================================================
// Error Types
// ============================================================================

export type AdminErrorCode =
  | "NOT_GLOBAL_ADMIN"
  | "USER_NOT_FOUND"
  | "LAST_ADMIN_CANNOT_BE_REVOKED"
  | "USER_ALREADY_ADMIN"
  | "USER_ALREADY_SUSPENDED"
  | "USER_NOT_SUSPENDED"
  | "EMAIL_ALREADY_VERIFIED"
  | "INVALID_EMAIL"
  | "USERNAME_EXISTS"
  | "EMAIL_EXISTS"
  | "PERMISSION_DENIED"
  | "INVALID_REQUEST";

export interface AdminError {
  code: AdminErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type AdminResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: AdminError };

// ============================================================================
// Context Types (for middleware)
// ============================================================================

export interface AdminContext {
  userId: string;
  isGlobalAdmin: boolean;
  ipAddress: string | null;
  userAgent: string | null;
}
