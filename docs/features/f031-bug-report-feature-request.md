# Feature: Bug Report and Feature Request System

**ID**: F031 | **Status**: ✅ Complete | **Priority**: P1 | **Size**: M

## What

A user feedback system that allows users to submit bug reports or feature requests from anywhere in the app. Submissions include type-specific fields (steps to reproduce for bugs, use case for features), system info capture, and optional file attachments. Global admins can view, filter, and manage all submissions through a dedicated admin dashboard with status workflow management.

## Why

- Streamlines bug reporting with contextual information capture
- Enables structured feature request collection
- Provides admins with centralized feedback management
- Facilitates triage and prioritization with status workflows
- Improves product development by gathering user insights

## Acceptance Criteria

- [x] Users can open feedback modal from floating button (bottom-right corner)
- [x] Users can toggle between Bug Report and Feature Request types
- [x] Bug reports include: title, description, severity, steps to reproduce, expected/actual behavior
- [x] Feature requests include: title, description, use case, priority suggestion
- [x] System info auto-captured on submission (browser, OS, screen size, current URL)
- [x] File attachments supported (screenshots, logs) with drag-drop upload UI
- [x] Attachment display in admin detail view with image lightbox
- [x] Export functionality for Claude Code (Markdown) or JSON format
- [x] Global admins can view all reports in Admin > Reports page
- [x] Admins can filter by type, status, severity, and search by title
- [x] Status workflow: open → in_review → planned → in_progress → resolved | wont_fix
- [x] Admins can assign reports, add notes, and mark resolution
- [x] Slide-over panel for detailed report view and editing
- [x] Delete capability with confirmation modal

## Technical Approach

### Components Affected

| Component                                                                        | Change | Details                                          |
| -------------------------------------------------------------------------------- | ------ | ------------------------------------------------ |
| `packages/db/migrations/0011_add_feedback_reports.sql`                           | New    | Database tables for reports and attachments      |
| `packages/db/src/schema.ts`                                                      | Modify | Drizzle schema definitions                       |
| `packages/types/src/feedback/index.ts`                                           | New    | TypeScript types and interfaces                  |
| `apps/gateway/src/services/feedback-service.ts`                                  | New    | CRUD operations with Result pattern              |
| `apps/gateway/src/routes/feedback-routes.ts`                                     | New    | User and admin API endpoints                     |
| `apps/web/src/stores/feedback.ts`                                                | New    | User feedback submission store with file staging |
| `apps/web/src/stores/adminFeedback.ts`                                           | New    | Admin feedback management store                  |
| `apps/web/src/components/FeedbackModal/`                                         | New    | Submission modal component                       |
| `apps/web/src/components/FeedbackModal/FeedbackAttachmentUploader.tsx`           | New    | Drag-drop file uploader                          |
| `apps/web/src/components/FeedbackTrigger/`                                       | New    | Floating trigger button                          |
| `apps/web/src/pages/Admin/Reports.tsx`                                           | New    | Admin reports dashboard                          |
| `apps/web/src/components/Admin/ReportDetailSlideOver/`                           | New    | Detail view slide-over                           |
| `apps/web/src/components/Admin/ReportDetailSlideOver/FeedbackAttachmentItem.tsx` | New    | Attachment display with lightbox                 |
| `apps/web/src/components/Admin/ExportReportsModal/`                              | New    | Export options modal                             |
| `apps/web/src/components/Admin/AdminLayout.tsx`                                  | Modify | Add Reports nav item                             |
| `apps/web/src/App.tsx`                                                           | Modify | Add route and feedback components                |

### Interface Contract

```typescript
// Types
type FeedbackType = 'bug' | 'feature';
type FeedbackStatus = 'open' | 'in_review' | 'planned' | 'in_progress' | 'resolved' | 'wont_fix';
type BugSeverity = 'critical' | 'high' | 'medium' | 'low';

// API Endpoints - User
POST   /api/v1/feedback           // Submit report
GET    /api/v1/feedback/mine      // List own submissions
GET    /api/v1/feedback/:id       // Get report details
POST   /api/v1/feedback/:reportId/attachments  // Upload attachment
DELETE /api/v1/feedback/attachments/:attachmentId  // Delete attachment

// API Endpoints - Admin
GET    /api/v1/admin/feedback           // List all reports (filtered)
GET    /api/v1/admin/feedback/stats     // Summary statistics
GET    /api/v1/admin/feedback/assignees // Available assignees
GET    /api/v1/admin/feedback/export    // Export reports (markdown/json)
GET    /api/v1/admin/feedback/:id       // Report details
PATCH  /api/v1/admin/feedback/:id       // Update status/assignee/notes
DELETE /api/v1/admin/feedback/:id       // Delete report

// Service functions
createBugReport(reporterId, data): Result<FeedbackReport>
createFeatureRequest(reporterId, data): Result<FeedbackReport>
listReports(filters): Result<{ reports, total }>
updateReport(adminId, reportId, data): Result<FeedbackReport>
getStats(): Result<FeedbackStats>
addAttachment(userId, reportId, filename, size, contentType, s3Key): Result<FeedbackAttachment>
deleteAttachment(userId, attachmentId): Result<{ s3Key: string }>
exportReports(adminId, filters): Result<string>  // Returns markdown or JSON
```

### Data Changes

New tables:

```sql
-- feedback_reports table
CREATE TABLE feedback_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type VARCHAR(20) NOT NULL CHECK (type IN ('bug', 'feature')),
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  steps_to_reproduce TEXT,
  expected_behavior TEXT,
  actual_behavior TEXT,
  severity VARCHAR(20),
  use_case TEXT,
  priority_suggestion VARCHAR(20),
  system_info JSONB,
  assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
  admin_notes TEXT,
  resolution TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMP
);

-- feedback_attachments table
CREATE TABLE feedback_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES feedback_reports(id) ON DELETE CASCADE,
  uploader_id UUID NOT NULL REFERENCES users(id),
  filename VARCHAR(255) NOT NULL,
  size BIGINT NOT NULL,
  content_type VARCHAR(100) NOT NULL,
  s3_key VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_feedback_reports_status ON feedback_reports(status, created_at DESC);
CREATE INDEX idx_feedback_reports_type ON feedback_reports(type, status);
CREATE INDEX idx_feedback_reports_reporter ON feedback_reports(reporter_id);
CREATE INDEX idx_feedback_attachments_report ON feedback_attachments(report_id);
```

## Test Cases

| Scenario               | Given                | When                       | Then                                   |
| ---------------------- | -------------------- | -------------------------- | -------------------------------------- |
| Submit bug report      | Authenticated user   | Fill form and submit       | Report created with status 'open'      |
| Submit feature request | Authenticated user   | Fill form with use case    | Report created as 'feature' type       |
| System info capture    | User opens modal     | Submits any report         | Browser, OS, screen size, URL captured |
| Admin filters reports  | Reports exist        | Filter by type='bug'       | Only bug reports shown                 |
| Admin updates status   | Report is 'open'     | Change to 'in_review'      | Status updated, timestamp recorded     |
| Admin assigns report   | Report unassigned    | Select assignee            | assignee_id updated                    |
| Admin deletes report   | Report exists        | Confirm delete             | Report and attachments removed         |
| User views own reports | User has submissions | Navigate to /feedback/mine | Only own reports listed                |

## Dependencies

- **Requires**: F001 (Auth), F009 (File Uploads), F020 (Global Admin)
- **Blocks**: None

## Implementation Notes

### Rate Limiting

- User submissions: 5 reports per hour per user
- Prevents spam while allowing legitimate reports

### System Info Capture

Automatically captured on submission:

- Browser: navigator.userAgent
- Platform: navigator.platform
- Screen: window.innerWidth x window.innerHeight
- URL: window.location.href

### Status Workflow

```
open → in_review → planned → in_progress → resolved
                                        ↘ wont_fix
```

### Design

- Floating trigger button: bottom-right corner, always visible
- Modal: centered overlay with type toggle, form validation
- Admin table: sortable columns, status badges with colors
- Slide-over: right-side panel for detailed view/edit
- All styling uses design system tokens (no hardcoded values)

## Open Questions

None - Feature complete.
