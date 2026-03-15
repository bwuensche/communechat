// Integration tests for Feedback / Bug Reports (F031)
// Tests submission, retrieval, admin listing, and admin status updates

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import { globalAdmins } from "@commune/db";
import type { UserRecord } from "@commune/db";
import { sql } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

// Response types
interface FeedbackReport {
  id: string;
  reporterId: string;
  type: "bug" | "feature";
  status: string;
  title: string;
  description: string;
  severity: string | null;
  stepsToReproduce: string | null;
  expectedBehavior: string | null;
  actualBehavior: string | null;
  useCase: string | null;
  prioritySuggestion: string | null;
  systemInfo: Record<string, unknown> | null;
  adminNotes: string | null;
  resolution: string | null;
  assigneeId: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface FeedbackReportWithDetails extends FeedbackReport {
  reporter: { id: string; username: string };
  assignee: { id: string; username: string } | null;
  attachments: unknown[];
}

interface FeedbackListResponse {
  reports: FeedbackReport[];
  total: number;
  hasMore: boolean;
}

interface ErrorResponse {
  code: string;
  message: string;
}

// Helper to grant global admin directly in the database
async function makeGlobalAdmin(userId: string): Promise<void> {
  await testDb.insert(globalAdmins).values({
    userId,
    reason: "Test admin",
    grantedAt: new Date(),
  });
}

describe("Feedback / Bug Reports (F031)", () => {
  let client: TestAuthClient;
  let reporter: { user: UserRecord; email: string; password: string };
  let otherUser: { user: UserRecord; email: string; password: string };
  let admin: { user: UserRecord; email: string; password: string };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    // truncateAllTables references "users" but table was renamed to "actors" (migration 0035)
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(sql.raw(`TRUNCATE TABLE "feedback_reports" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);
    client.clearAllCookies();

    // Create test users
    reporter = await createTestUser({
      email: "fbreporter@test.commune.local",
      username: "fbreporter",
      emailVerified: true,
    });

    otherUser = await createTestUser({
      email: "fbother@test.commune.local",
      username: "fbother",
      emailVerified: true,
    });

    admin = await createTestUser({
      email: "fbadmin@test.commune.local",
      username: "fbadmin",
      emailVerified: true,
    });

    await makeGlobalAdmin(admin.user.id);
  });

  // =========================================================================
  // POST /api/v1/feedback — Create feedback
  // =========================================================================

  describe("POST /api/v1/feedback", () => {
    it("should create a bug report", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Login button is broken",
        description: "Clicking the login button does nothing on Firefox",
        severity: "high",
        stepsToReproduce: "1. Open Firefox\n2. Click login",
        expectedBehavior: "Should open login modal",
        actualBehavior: "Nothing happens",
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as FeedbackReport;
      expect(data.id).toBeDefined();
      expect(data.type).toBe("bug");
      expect(data.status).toBe("open");
      expect(data.title).toBe("Login button is broken");
      expect(data.severity).toBe("high");
      expect(data.reporterId).toBe(reporter.user.id);
    });

    it("should create a feature request", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "feature",
        title: "Add dark mode support",
        description: "It would be great to have a dark mode toggle in settings",
        useCase: "Working late at night with less eye strain",
        prioritySuggestion: "medium",
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as FeedbackReport;
      expect(data.id).toBeDefined();
      expect(data.type).toBe("feature");
      expect(data.status).toBe("open");
      expect(data.title).toBe("Add dark mode support");
      expect(data.useCase).toBe("Working late at night with less eye strain");
    });

    it("should create a bug report with system info", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Crash on page load",
        description: "The page crashes immediately after loading the dashboard",
        severity: "critical",
        systemInfo: {
          userAgent: "Mozilla/5.0",
          platform: "macOS",
          screenWidth: 1920,
          screenHeight: 1080,
          currentUrl: "/dashboard",
        },
      });

      expect(response.status).toBe(201);

      const data = (await response.json()) as FeedbackReport;
      expect(data.systemInfo).toBeDefined();
    });

    it("should reject missing title", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        description: "Something is broken but no title",
        severity: "low",
      });

      expect(response.status).toBe(400);
    });

    it("should reject title that is too short", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Hi",
        description: "Something is broken with a very short title",
        severity: "low",
      });

      expect(response.status).toBe(400);
    });

    it("should reject missing description", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Missing description report",
        severity: "low",
      });

      expect(response.status).toBe(400);
    });

    it("should reject invalid type", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "complaint",
        title: "Invalid type feedback",
        description: "This type should not be accepted by the API",
        severity: "low",
      });

      expect(response.status).toBe(400);
    });

    it("should reject bug report without severity", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Bug without severity field",
        description: "This bug report is missing the required severity field",
      });

      expect(response.status).toBe(400);
    });

    it("should require authentication", async () => {
      // Do not login
      const response = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Unauthenticated report attempt",
        description: "This should fail because we are not logged in",
        severity: "low",
      });

      expect([401, 403]).toContain(response.status);
    });
  });

  // =========================================================================
  // GET /api/v1/feedback/:id — Get own feedback
  // =========================================================================

  describe("GET /api/v1/feedback/:id", () => {
    it("should return own feedback report with details", async () => {
      await client.login(reporter.email, reporter.password);

      // Create a report first
      const createRes = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Retrievable bug report",
        description: "This report should be retrievable by its ID",
        severity: "medium",
      });
      const created = (await createRes.json()) as FeedbackReport;

      // Retrieve it
      const response = await client.get(`/api/v1/feedback/${created.id}`);

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackReportWithDetails;
      expect(data.id).toBe(created.id);
      expect(data.title).toBe("Retrievable bug report");
      expect(data.reporter).toBeDefined();
      expect(data.reporter.id).toBe(reporter.user.id);
      expect(data.attachments).toBeDefined();
      expect(Array.isArray(data.attachments)).toBe(true);
    });

    it("should return 404 for nonexistent report", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.get(
        "/api/v1/feedback/00000000-0000-0000-0000-000000000000",
      );

      expect(response.status).toBe(404);
    });

    it("should deny access to another user's report", async () => {
      // Reporter creates a report
      await client.login(reporter.email, reporter.password);
      const createRes = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Private bug report",
        description: "Only the reporter should be able to see this report",
        severity: "low",
      });
      const created = (await createRes.json()) as FeedbackReport;

      // Other user tries to access it
      client.clearAllCookies();
      await client.login(otherUser.email, otherUser.password);

      const response = await client.get(`/api/v1/feedback/${created.id}`);

      expect(response.status).toBe(403);
    });

    it("should allow admin to view any report", async () => {
      // Reporter creates a report
      await client.login(reporter.email, reporter.password);
      const createRes = await client.post("/api/v1/feedback", {
        type: "feature",
        title: "Feature visible to admin",
        description: "Admins should be able to view any feedback report",
      });
      const created = (await createRes.json()) as FeedbackReport;

      // Admin views it
      client.clearAllCookies();
      await client.login(admin.email, admin.password);

      const response = await client.get(`/api/v1/feedback/${created.id}`);

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackReportWithDetails;
      expect(data.id).toBe(created.id);
    });
  });

  // =========================================================================
  // GET /api/v1/feedback/mine — List own reports
  // =========================================================================

  describe("GET /api/v1/feedback/mine", () => {
    it("should list only the authenticated user's reports", async () => {
      // Reporter creates two reports
      await client.login(reporter.email, reporter.password);
      await client.post("/api/v1/feedback", {
        type: "bug",
        title: "First bug from reporter",
        description: "This is the first bug report from the reporter user",
        severity: "low",
      });
      await client.post("/api/v1/feedback", {
        type: "feature",
        title: "Feature from reporter",
        description: "This is a feature request from the reporter user",
      });

      // Other user creates a report
      client.clearAllCookies();
      await client.login(otherUser.email, otherUser.password);
      await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Bug from other user",
        description: "This bug report belongs to the other test user",
        severity: "high",
      });

      // Reporter lists their own
      client.clearAllCookies();
      await client.login(reporter.email, reporter.password);
      const response = await client.get("/api/v1/feedback/mine");

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackListResponse;
      expect(data.total).toBe(2);
      expect(data.reports.length).toBe(2);
    });

    it("should support pagination", async () => {
      await client.login(reporter.email, reporter.password);

      // Create 3 reports
      for (let i = 0; i < 3; i++) {
        await client.post("/api/v1/feedback", {
          type: "bug",
          title: `Paginated bug report number ${i + 1}`,
          description: `Bug report ${i + 1} for testing pagination support`,
          severity: "low",
        });
      }

      const response = await client.get(
        "/api/v1/feedback/mine?limit=2&offset=0",
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackListResponse;
      expect(data.reports.length).toBe(2);
      expect(data.total).toBe(3);
      expect(data.hasMore).toBe(true);
    });
  });

  // =========================================================================
  // GET /api/v1/admin/feedback — Admin listing
  // =========================================================================

  describe("GET /api/v1/admin/feedback", () => {
    it("should list all reports for global admin", async () => {
      // Create reports from different users
      await client.login(reporter.email, reporter.password);
      await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Reporter's bug for admin view",
        description: "This bug report should be visible in the admin listing",
        severity: "high",
      });

      client.clearAllCookies();
      await client.login(otherUser.email, otherUser.password);
      await client.post("/api/v1/feedback", {
        type: "feature",
        title: "Other user's feature for admin",
        description: "Feature request that admin should see in listing",
      });

      // Admin lists all
      client.clearAllCookies();
      await client.login(admin.email, admin.password);

      const response = await client.get("/api/v1/admin/feedback");

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackListResponse;
      expect(data.total).toBe(2);
      expect(data.reports.length).toBe(2);
    });

    it("should filter by type", async () => {
      await client.login(reporter.email, reporter.password);
      await client.post("/api/v1/feedback", {
        type: "bug",
        title: "A bug for type filtering",
        description: "This report should appear when filtering by type=bug",
        severity: "low",
      });
      await client.post("/api/v1/feedback", {
        type: "feature",
        title: "A feature for type filtering",
        description: "This report should not appear when filtering by type=bug",
      });

      client.clearAllCookies();
      await client.login(admin.email, admin.password);

      const response = await client.get("/api/v1/admin/feedback?type=bug");

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackListResponse;
      expect(data.total).toBe(1);
      expect(data.reports[0]!.type).toBe("bug");
    });

    it("should reject non-admin access", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.get("/api/v1/admin/feedback");

      expect(response.status).toBe(403);
    });

    it("should require authentication", async () => {
      const response = await client.get("/api/v1/admin/feedback");

      expect([401, 403]).toContain(response.status);
    });
  });

  // =========================================================================
  // PATCH /api/v1/admin/feedback/:id — Admin status update
  // =========================================================================

  describe("PATCH /api/v1/admin/feedback/:id", () => {
    let reportId: string;

    beforeEach(async () => {
      // Create a report to update
      await client.login(reporter.email, reporter.password);
      const createRes = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Bug to be updated by admin",
        description: "This bug report will be updated by the admin in tests",
        severity: "medium",
      });
      const created = (await createRes.json()) as FeedbackReport;
      reportId = created.id;
      client.clearAllCookies();
    });

    it("should update status as admin", async () => {
      await client.login(admin.email, admin.password);

      const response = await client.patch(
        `/api/v1/admin/feedback/${reportId}`,
        {
          status: "in_review",
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackReport;
      expect(data.status).toBe("in_review");
    });

    it("should set resolvedAt when resolving", async () => {
      await client.login(admin.email, admin.password);

      const response = await client.patch(
        `/api/v1/admin/feedback/${reportId}`,
        {
          status: "resolved",
          resolution: "Fixed in latest release",
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackReport;
      expect(data.status).toBe("resolved");
      expect(data.resolvedAt).not.toBeNull();
      expect(data.resolution).toBe("Fixed in latest release");
    });

    it("should clear resolvedAt when moving back from resolved", async () => {
      await client.login(admin.email, admin.password);

      // First resolve
      await client.patch(`/api/v1/admin/feedback/${reportId}`, {
        status: "resolved",
      });

      // Then reopen
      const response = await client.patch(
        `/api/v1/admin/feedback/${reportId}`,
        {
          status: "open",
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackReport;
      expect(data.status).toBe("open");
      expect(data.resolvedAt).toBeNull();
    });

    it("should update admin notes", async () => {
      await client.login(admin.email, admin.password);

      const response = await client.patch(
        `/api/v1/admin/feedback/${reportId}`,
        {
          adminNotes: "Investigating this issue with the frontend team",
        },
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as FeedbackReport;
      expect(data.adminNotes).toBe(
        "Investigating this issue with the frontend team",
      );
    });

    it("should return 404 for nonexistent report", async () => {
      await client.login(admin.email, admin.password);

      const response = await client.patch(
        "/api/v1/admin/feedback/00000000-0000-0000-0000-000000000000",
        { status: "in_review" },
      );

      expect(response.status).toBe(404);
    });

    it("should reject non-admin access", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.patch(
        `/api/v1/admin/feedback/${reportId}`,
        {
          status: "resolved",
        },
      );

      expect(response.status).toBe(403);
    });
  });

  // =========================================================================
  // DELETE /api/v1/admin/feedback/:id — Admin delete
  // =========================================================================

  describe("DELETE /api/v1/admin/feedback/:id", () => {
    it("should delete a report as admin", async () => {
      // Create a report
      await client.login(reporter.email, reporter.password);
      const createRes = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Bug report to be deleted",
        description: "This bug report will be deleted by admin in this test",
        severity: "low",
      });
      const created = (await createRes.json()) as FeedbackReport;
      client.clearAllCookies();

      // Delete as admin
      await client.login(admin.email, admin.password);
      const response = await client.delete(
        `/api/v1/admin/feedback/${created.id}`,
      );

      expect(response.status).toBe(200);

      // Verify it is gone
      const getResponse = await client.get(
        `/api/v1/admin/feedback/${created.id}`,
      );
      expect(getResponse.status).toBe(404);
    });

    it("should reject non-admin delete", async () => {
      await client.login(reporter.email, reporter.password);
      const createRes = await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Bug that non-admin cannot delete",
        description: "Non-admin users should not be able to delete reports",
        severity: "low",
      });
      const created = (await createRes.json()) as FeedbackReport;

      const response = await client.delete(
        `/api/v1/admin/feedback/${created.id}`,
      );

      expect(response.status).toBe(403);
    });
  });

  // =========================================================================
  // GET /api/v1/admin/feedback/stats — Admin stats
  // =========================================================================

  describe("GET /api/v1/admin/feedback/stats", () => {
    it("should return aggregate stats for admin", async () => {
      // Create some reports
      await client.login(reporter.email, reporter.password);
      await client.post("/api/v1/feedback", {
        type: "bug",
        title: "Stats test bug report",
        description: "Bug report created to verify admin stats endpoint",
        severity: "critical",
      });
      await client.post("/api/v1/feedback", {
        type: "feature",
        title: "Stats test feature request",
        description: "Feature request created to verify admin stats endpoint",
      });
      client.clearAllCookies();

      await client.login(admin.email, admin.password);

      const response = await client.get("/api/v1/admin/feedback/stats");

      expect(response.status).toBe(200);

      const data = (await response.json()) as {
        total: number;
        byType: { bug: number; feature: number };
        byStatus: Record<string, number>;
        bySeverity: Record<string, number>;
        recentActivity: {
          submittedThisWeek: number;
          resolvedThisWeek: number;
        };
      };

      expect(data.total).toBe(2);
      expect(data.byType.bug).toBe(1);
      expect(data.byType.feature).toBe(1);
      expect(data.byStatus.open).toBe(2);
      expect(data.recentActivity.submittedThisWeek).toBe(2);
    });

    it("should reject non-admin access", async () => {
      await client.login(reporter.email, reporter.password);

      const response = await client.get("/api/v1/admin/feedback/stats");

      expect(response.status).toBe(403);
    });
  });
});
