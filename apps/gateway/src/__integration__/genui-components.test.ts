// Integration tests for GenUI Component Messages (F044, F050)
// Tests message creation/update with components, validation, and all block types

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";
import { memberServerPermissions, roles, memberRoles } from "@commune/db";
import { eq, and } from "drizzle-orm";
import { sql } from "drizzle-orm";
import type { ComponentMessage } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface MessageAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

interface MessageResponse {
  message: {
    id: string;
    channelId: string;
    authorId: string;
    content: string;
    components?: ComponentMessage;
    createdAt: string;
    editedAt: string | null;
    author?: MessageAuthor;
  };
}

interface ErrorResponse {
  code: string;
  message: string;
}

// ---------- Helpers ----------

async function computeServerPermissions(
  userId: string,
  serverId: string,
): Promise<void> {
  const userRoles = await testDb
    .select({ permissions: roles.permissions })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(eq(memberRoles.userId, userId), eq(memberRoles.serverId, serverId)),
    );

  let combined = 0n;
  for (const r of userRoles) {
    combined |= r.permissions;
  }

  await testDb
    .insert(memberServerPermissions)
    .values({ userId, serverId, permissions: combined })
    .onConflictDoUpdate({
      target: [
        memberServerPermissions.userId,
        memberServerPermissions.serverId,
      ],
      set: { permissions: combined, computedAt: new Date() },
    });
}

/** Build a minimal valid ComponentMessage with the given blocks. */
function makeComponents(
  blocks: ComponentMessage["blocks"],
  extras?: Partial<Omit<ComponentMessage, "blocks">>,
): ComponentMessage {
  return { blocks, ...extras };
}

// ---------- Tests ----------

describe("GenUI Component Messages (F044, F050)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
  };
  let channelId: string;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    // Clean actors table (renamed from users in migration 0035)
    await testDb.execute(sql`SET session_replication_role = 'replica'`);
    await testDb.execute(sql.raw(`TRUNCATE TABLE "user_credentials" CASCADE`));
    await testDb.execute(sql.raw(`TRUNCATE TABLE "actors" CASCADE`));
    await testDb.execute(sql`SET session_replication_role = 'origin'`);
    client.clearAllCookies();

    owner = await createTestUser({
      email: "guiowner@test.commune.local",
      username: "guiowner",
      emailVerified: true,
    });

    member = await createTestUser({
      email: "guimember@test.commune.local",
      username: "guimember",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "GenUI Test Server",
    });

    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    await computeServerPermissions(owner.user.id, testServer.server.id);
    await computeServerPermissions(member.user.id, testServer.server.id);

    channelId = testServer.defaultChannel!.id;
  });

  // ===========================================================================
  // Creating messages with components
  // ===========================================================================

  describe("POST /api/v1/channels/:channelId/messages (with components)", () => {
    it("should create a message with a text block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        { type: "text", text: "Hello from GenUI!" },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Test", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      expect(data.message.components).toBeDefined();
      expect(data.message.components!.blocks).toHaveLength(1);
      expect(data.message.components!.blocks[0]!.type).toBe("text");
    });

    it("should create a message with multiple block types", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        { type: "text", text: "Status report" },
        { type: "separator" },
        {
          type: "section",
          text: "System metrics",
          fields: ["CPU: 45%", "Memory: 2.1GB"],
        },
        {
          type: "actions",
          elements: [
            {
              type: "button",
              label: "Refresh",
              action: "refresh_metrics",
              style: "primary",
            },
            {
              type: "button",
              label: "Export",
              action: "export_data",
              style: "secondary",
            },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Dashboard", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      expect(data.message.components!.blocks).toHaveLength(4);
      expect(data.message.components!.blocks.map((b) => b.type)).toEqual([
        "text",
        "separator",
        "section",
        "actions",
      ]);
    });

    it("should create a message with container styling", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([{ type: "text", text: "Warning!" }], {
        container: {
          variant: "warning",
          accentColor: "#FF8800",
        },
      });

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Alert", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      expect(data.message.components!.container?.variant).toBe("warning");
      expect(data.message.components!.container?.accentColor).toBe("#FF8800");
    });

    it("should create a message with a code block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "code",
          language: "typescript",
          code: 'const x: number = 42;\nconsole.log("hello");',
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Code sample", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const block = data.message.components!.blocks[0] as any;
      expect(block.type).toBe("code");
      expect(block.language).toBe("typescript");
      expect(block.code).toContain("const x");
    });

    it("should create a message with a table block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "table",
          headers: ["Name", "Status", "Count"],
          rows: [
            ["Service A", "Running", "42"],
            ["Service B", "Stopped", "0"],
          ],
          striped: true,
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Services", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const block = data.message.components!.blocks[0] as any;
      expect(block.type).toBe("table");
      expect(block.headers).toEqual(["Name", "Status", "Count"]);
      expect(block.rows).toHaveLength(2);
    });

    it("should create a message with a select element", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "actions",
          elements: [
            {
              type: "select",
              action: "pick_env",
              placeholder: "Choose environment",
              options: [
                { label: "Production", value: "prod" },
                { label: "Staging", value: "staging" },
                { label: "Development", value: "dev" },
              ],
            },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Deploy", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const actions = data.message.components!.blocks[0] as any;
      expect(actions.elements[0].type).toBe("select");
      expect(actions.elements[0].options).toHaveLength(3);
    });

    it("should create a message with a modal definition", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents(
        [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                label: "Open Form",
                action: "open_form",
                style: "primary",
              },
            ],
          },
        ],
        {
          modal: {
            title: "Submit Feedback",
            triggerAction: "open_form",
            submitLabel: "Send",
            fields: [
              { name: "title", label: "Title", type: "text", required: true },
              {
                name: "description",
                label: "Description",
                type: "textarea",
              },
              {
                name: "category",
                label: "Category",
                type: "select",
                options: [
                  { label: "Bug", value: "bug" },
                  { label: "Feature", value: "feature" },
                ],
              },
            ],
          },
        },
      );

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Feedback", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      expect(data.message.components!.modal).toBeDefined();
      expect(data.message.components!.modal!.title).toBe("Submit Feedback");
      expect(data.message.components!.modal!.fields).toHaveLength(3);
    });

    it("should create a message without components (plain text)", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Plain text message" },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      expect(data.message.components).toBeUndefined();
    });
  });

  // ===========================================================================
  // F050: New block types
  // ===========================================================================

  describe("F050 block types", () => {
    it("should create a message with a card block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "card",
          title: "Deployment Summary",
          subtitle: "v2.3.1",
          body: "All services deployed successfully to **production**.",
          footerActions: [
            {
              type: "button",
              label: "View Logs",
              action: "view_logs",
              style: "secondary",
            },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Deploy done", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const card = data.message.components!.blocks[0] as any;
      expect(card.type).toBe("card");
      expect(card.title).toBe("Deployment Summary");
      expect(card.footerActions).toHaveLength(1);
    });

    it("should create a message with a progress block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "progress",
          label: "Upload Progress",
          value: 75,
          status: "75% complete",
          variant: "success",
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Uploading", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const progress = data.message.components!.blocks[0] as any;
      expect(progress.type).toBe("progress");
      expect(progress.value).toBe(75);
      expect(progress.variant).toBe("success");
    });

    it("should create a message with an alert block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "alert",
          severity: "error",
          title: "Build Failed",
          text: "The CI pipeline failed at step 3: test suite timeout.",
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Build status", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const alert = data.message.components!.blocks[0] as any;
      expect(alert.type).toBe("alert");
      expect(alert.severity).toBe("error");
    });

    it("should create a message with a list block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "list",
          style: "ordered",
          items: [
            { text: "Configure environment", icon: "1" },
            { text: "Run migrations", description: "Apply schema changes" },
            { text: "Deploy services" },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Steps", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const list = data.message.components!.blocks[0] as any;
      expect(list.type).toBe("list");
      expect(list.items).toHaveLength(3);
    });

    it("should create a message with a badge-group block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "badge-group",
          badges: [
            { label: "TypeScript", color: "#3178C6" },
            { label: "React" },
            { label: "PostgreSQL", color: "#336791" },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Tech stack", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const badges = data.message.components!.blocks[0] as any;
      expect(badges.type).toBe("badge-group");
      expect(badges.badges).toHaveLength(3);
    });

    it("should create a message with an accordion block", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "accordion",
          sections: [
            {
              title: "FAQ 1",
              content: "Answer to the first question.",
              defaultOpen: true,
            },
            { title: "FAQ 2", content: "Answer to the second question." },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "FAQ", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const accordion = data.message.components!.blocks[0] as any;
      expect(accordion.type).toBe("accordion");
      expect(accordion.sections).toHaveLength(2);
    });

    it("should create a message with F050 action elements", async () => {
      await client.login(owner.email, owner.password);

      const components = makeComponents([
        {
          type: "actions",
          elements: [
            {
              type: "text-input",
              action: "search_query",
              placeholder: "Search...",
              maxLength: 100,
            },
            {
              type: "checkbox",
              action: "toggle_advanced",
              label: "Advanced mode",
              checked: false,
            },
            {
              type: "button-group",
              action: "select_view",
              options: [
                { label: "Grid", value: "grid" },
                { label: "List", value: "list" },
              ],
              selected: "grid",
            },
          ],
        },
      ]);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Search", components },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as MessageResponse;
      const actions = data.message.components!.blocks[0] as any;
      expect(actions.elements).toHaveLength(3);
      expect(actions.elements.map((e: any) => e.type)).toEqual([
        "text-input",
        "checkbox",
        "button-group",
      ]);
    });
  });

  // ===========================================================================
  // Validation
  // ===========================================================================

  describe("Component validation", () => {
    it("should reject more than 20 blocks", async () => {
      await client.login(owner.email, owner.password);

      const blocks = Array.from({ length: 21 }, (_, i) => ({
        type: "text" as const,
        text: `Block ${i}`,
      }));

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Too many blocks", components: makeComponents(blocks) },
      );

      expect(response.status).toBe(400);
    });

    it("should reject unknown block types", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad block",
          components: makeComponents([{ type: "unknown-block" } as any]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject invalid accent color", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad color",
          components: makeComponents([{ type: "text", text: "Hi" }], {
            container: { accentColor: "not-a-color" },
          }),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject text block exceeding 4000 chars", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Long text",
          components: makeComponents([
            { type: "text", text: "x".repeat(4001) },
          ]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject code block exceeding 8000 chars", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Long code",
          components: makeComponents([
            { type: "code", code: "x".repeat(8001) },
          ]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject more than 10 action elements", async () => {
      await client.login(owner.email, owner.password);

      const elements = Array.from({ length: 11 }, (_, i) => ({
        type: "button" as const,
        label: `Button ${i}`,
        action: `btn_${i}`,
      }));

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Too many elements",
          components: makeComponents([{ type: "actions", elements }]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject invalid action IDs", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad action",
          components: makeComponents([
            {
              type: "actions",
              elements: [
                {
                  type: "button",
                  label: "Click",
                  action: "invalid action id!",
                },
              ],
            },
          ]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject more than 25 select options", async () => {
      await client.login(owner.email, owner.password);

      const options = Array.from({ length: 26 }, (_, i) => ({
        label: `Option ${i}`,
        value: `opt_${i}`,
      }));

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Too many options",
          components: makeComponents([
            {
              type: "actions",
              elements: [{ type: "select", action: "pick", options }],
            },
          ]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject progress value outside 0-100", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad progress",
          components: makeComponents([{ type: "progress", value: 150 }]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject alert with invalid severity", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad alert",
          components: makeComponents([
            { type: "alert", severity: "critical" as any, text: "bad" },
          ]),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject modal with more than 10 fields", async () => {
      await client.login(owner.email, owner.password);

      const fields = Array.from({ length: 11 }, (_, i) => ({
        name: `field_${i}`,
        label: `Field ${i}`,
        type: "text" as const,
      }));

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Big modal",
          components: makeComponents(
            [
              {
                type: "actions",
                elements: [
                  { type: "button", label: "Open", action: "open_modal" },
                ],
              },
            ],
            {
              modal: {
                title: "Big Form",
                triggerAction: "open_modal",
                fields,
              },
            },
          ),
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject button with invalid style", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad style",
          components: makeComponents([
            {
              type: "actions",
              elements: [
                {
                  type: "button",
                  label: "Click",
                  action: "btn",
                  style: "neon" as any,
                },
              ],
            },
          ]),
        },
      );

      expect(response.status).toBe(400);
    });
  });

  // ===========================================================================
  // Update messages with components
  // ===========================================================================

  describe("PATCH /api/v1/messages/:messageId (with components)", () => {
    it("should update message components", async () => {
      await client.login(owner.email, owner.password);

      // Create message with initial components
      const createResponse = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Initial",
          components: makeComponents([{ type: "text", text: "Before update" }]),
        },
      );
      const created = (await createResponse.json()) as MessageResponse;

      // Update with new components
      const updateResponse = await client.patch(
        `/api/v1/messages/${created.message.id}`,
        {
          content: "Updated",
          components: makeComponents([
            { type: "text", text: "After update" },
            {
              type: "progress",
              value: 100,
              label: "Done",
              variant: "success",
            },
          ]),
        },
      );

      expect(updateResponse.status).toBe(200);
      const updated = (await updateResponse.json()) as MessageResponse;
      expect(updated.message.components!.blocks).toHaveLength(2);
      expect(updated.message.components!.blocks[0]!.type).toBe("text");
      expect(updated.message.components!.blocks[1]!.type).toBe("progress");
    });

    it("should reject update with invalid components", async () => {
      await client.login(owner.email, owner.password);

      const createResponse = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        { content: "Original" },
      );
      const created = (await createResponse.json()) as MessageResponse;

      const updateResponse = await client.patch(
        `/api/v1/messages/${created.message.id}`,
        {
          content: "Updated",
          components: makeComponents([{ type: "progress", value: -5 }]),
        },
      );

      expect(updateResponse.status).toBe(400);
    });
  });

  // ===========================================================================
  // Components persist through message retrieval
  // ===========================================================================

  describe("Component persistence", () => {
    it("should return components when fetching messages", async () => {
      await client.login(owner.email, owner.password);

      // Create message with components
      await client.post(`/api/v1/channels/${channelId}/messages`, {
        content: "With components",
        components: makeComponents([
          { type: "text", text: "Persisted text" },
          {
            type: "alert",
            severity: "info",
            text: "This should persist",
          },
        ]),
      });

      // Fetch messages
      const response = await client.get(
        `/api/v1/channels/${channelId}/messages`,
      );

      expect(response.status).toBe(200);
      const data = (await response.json()) as {
        messages: MessageResponse["message"][];
        hasMore: boolean;
      };
      expect(data.messages).toHaveLength(1);
      expect(data.messages[0]!.components).toBeDefined();
      expect(data.messages[0]!.components!.blocks).toHaveLength(2);
      expect(data.messages[0]!.components!.blocks[1]!.type).toBe("alert");
    });
  });
});
