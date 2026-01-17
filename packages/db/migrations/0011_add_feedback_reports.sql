-- =============================================================================
-- F031: Bug Report and Feature Request System
-- =============================================================================

-- Feedback reports table - stores bug reports and feature requests
CREATE TABLE IF NOT EXISTS "feedback_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "reporter_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "type" varchar(20) NOT NULL CHECK ("type" IN ('bug', 'feature')),
  "status" varchar(20) NOT NULL DEFAULT 'open' CHECK ("status" IN ('open', 'in_review', 'planned', 'in_progress', 'resolved', 'wont_fix')),
  "title" varchar(255) NOT NULL,
  "description" text NOT NULL,
  -- Bug-specific fields
  "steps_to_reproduce" text,
  "expected_behavior" text,
  "actual_behavior" text,
  "severity" varchar(20) CHECK ("severity" IN ('critical', 'high', 'medium', 'low')),
  -- Feature-specific fields
  "use_case" text,
  "priority_suggestion" varchar(20) CHECK ("priority_suggestion" IN ('critical', 'high', 'medium', 'low')),
  -- System context (captured automatically)
  "system_info" jsonb,
  -- Admin workflow fields
  "assignee_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "admin_notes" text,
  "resolution" text,
  -- Timestamps
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  "resolved_at" timestamp
);

-- Feedback attachments table - file attachments for reports
CREATE TABLE IF NOT EXISTS "feedback_attachments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "report_id" uuid NOT NULL REFERENCES "feedback_reports"("id") ON DELETE CASCADE,
  "uploader_id" uuid NOT NULL REFERENCES "users"("id"),
  "filename" varchar(255) NOT NULL,
  "size" bigint NOT NULL,
  "content_type" varchar(100) NOT NULL,
  "s3_key" varchar(255) NOT NULL,
  "created_at" timestamp NOT NULL DEFAULT now()
);

-- Indexes for efficient queries
CREATE INDEX IF NOT EXISTS "idx_feedback_reports_status" ON "feedback_reports" ("status", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_feedback_reports_type" ON "feedback_reports" ("type", "status");
CREATE INDEX IF NOT EXISTS "idx_feedback_reports_reporter" ON "feedback_reports" ("reporter_id");
CREATE INDEX IF NOT EXISTS "idx_feedback_reports_assignee" ON "feedback_reports" ("assignee_id");
CREATE INDEX IF NOT EXISTS "idx_feedback_reports_created" ON "feedback_reports" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_feedback_attachments_report" ON "feedback_attachments" ("report_id");
