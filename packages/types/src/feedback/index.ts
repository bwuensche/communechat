// F031: Bug Report and Feature Request System - Types and Interfaces

import type { User } from "../entities";

// ============================================================================
// Core Types
// ============================================================================

export type FeedbackType = "bug" | "feature";

export type FeedbackStatus =
  | "open"
  | "in_review"
  | "planned"
  | "in_progress"
  | "resolved"
  | "wont_fix";

export type BugSeverity = "critical" | "high" | "medium" | "low";

// ============================================================================
// Data Types (from database)
// ============================================================================

export interface FeedbackSystemInfo {
  userAgent?: string;
  platform?: string;
  screenWidth?: number;
  screenHeight?: number;
  currentUrl?: string;
  timestamp?: string;
}

export interface FeedbackReport {
  id: string;
  reporterId: string;
  type: FeedbackType;
  status: FeedbackStatus;
  title: string;
  description: string;
  // Bug-specific fields
  stepsToReproduce: string | null;
  expectedBehavior: string | null;
  actualBehavior: string | null;
  severity: BugSeverity | null;
  // Feature-specific fields
  useCase: string | null;
  prioritySuggestion: BugSeverity | null;
  // System context
  systemInfo: FeedbackSystemInfo | null;
  // Admin workflow fields
  assigneeId: string | null;
  adminNotes: string | null;
  resolution: string | null;
  // Timestamps
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
}

export interface FeedbackAttachment {
  id: string;
  reportId: string;
  uploaderId: string;
  filename: string;
  size: number;
  contentType: string;
  s3Key: string;
  createdAt: Date;
}

// ============================================================================
// API Request Types
// ============================================================================

export interface CreateBugReportRequest {
  title: string;
  description: string;
  severity: BugSeverity;
  stepsToReproduce?: string;
  expectedBehavior?: string;
  actualBehavior?: string;
  systemInfo?: FeedbackSystemInfo;
}

export interface CreateFeatureRequestRequest {
  title: string;
  description: string;
  useCase?: string;
  prioritySuggestion?: BugSeverity;
  systemInfo?: FeedbackSystemInfo;
}

export type CreateFeedbackReportRequest =
  | ({ type: "bug" } & CreateBugReportRequest)
  | ({ type: "feature" } & CreateFeatureRequestRequest);

export interface UpdateFeedbackReportRequest {
  status?: FeedbackStatus;
  assigneeId?: string | null;
  adminNotes?: string;
  resolution?: string;
}

export interface FeedbackReportFilter {
  type?: FeedbackType;
  status?: FeedbackStatus;
  severity?: BugSeverity;
  assigneeId?: string;
  reporterId?: string;
  search?: string;
  limit?: number;
  offset?: number;
  sortBy?: "created_at" | "updated_at" | "status";
  sortOrder?: "asc" | "desc";
}

// ============================================================================
// API Response Types
// ============================================================================

export interface FeedbackReportWithDetails extends FeedbackReport {
  reporter: Pick<User, "id" | "username" | "displayName" | "avatarUrl">;
  assignee: Pick<User, "id" | "username" | "displayName" | "avatarUrl"> | null;
  attachments: FeedbackAttachment[];
}

export interface FeedbackReportListItem extends FeedbackReport {
  reporter: Pick<User, "id" | "username" | "displayName" | "avatarUrl">;
  assignee: Pick<User, "id" | "username" | "displayName" | "avatarUrl"> | null;
  attachmentCount: number;
}

export interface FeedbackReportListResponse {
  reports: FeedbackReportListItem[];
  total: number;
  hasMore: boolean;
}

export interface FeedbackStats {
  total: number;
  byType: {
    bug: number;
    feature: number;
  };
  byStatus: {
    open: number;
    in_review: number;
    planned: number;
    in_progress: number;
    resolved: number;
    wont_fix: number;
  };
  bySeverity: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    unset: number;
  };
  recentActivity: {
    submittedThisWeek: number;
    resolvedThisWeek: number;
  };
}

// ============================================================================
// Error Types
// ============================================================================

export type FeedbackErrorCode =
  | "REPORT_NOT_FOUND"
  | "ATTACHMENT_NOT_FOUND"
  | "NOT_AUTHORIZED"
  | "INVALID_REPORT_TYPE"
  | "INVALID_STATUS"
  | "INVALID_SEVERITY"
  | "RATE_LIMITED"
  | "FILE_TOO_LARGE"
  | "INVALID_FILE_TYPE"
  | "MAX_ATTACHMENTS_REACHED"
  | "PERMISSION_DENIED"
  | "DATABASE_ERROR";

export interface FeedbackError {
  code: FeedbackErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type FeedbackResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: FeedbackError };

// ============================================================================
// Attachment Upload Types
// ============================================================================

export interface UploadAttachmentRequest {
  reportId: string;
  filename: string;
  contentType: string;
}

export interface UploadAttachmentResponse {
  attachment: FeedbackAttachment;
  uploadUrl: string;
}

// ============================================================================
// Constants
// ============================================================================

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: "Open",
  in_review: "In Review",
  planned: "Planned",
  in_progress: "In Progress",
  resolved: "Resolved",
  wont_fix: "Won't Fix",
};

export const BUG_SEVERITY_LABELS: Record<BugSeverity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  bug: "Bug Report",
  feature: "Feature Request",
};

// Max attachments per report
export const MAX_ATTACHMENTS_PER_REPORT = 5;

// Max file size (5MB)
export const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;

// Allowed attachment types
export const ALLOWED_ATTACHMENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
];
