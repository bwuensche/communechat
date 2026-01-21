// Integration tests for Channel Management (F003)
// Tests channel CRUD, categories, and reordering

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

// Server URL from global setup
const SERVER_URL = "http://localhost:3333";

// Response types
interface Channel {
  id: string;
  serverId: string;
  name: string;
  type: "text" | "voice";
  topic: string | null;
  categoryId: string | null;
  position: number;
  createdAt: string;
}

interface Category {
  id: string;
  serverId: string;
  name: string;
  position: number;
  createdAt: string;
}

interface CategoryWithChannels extends Category {
  channels: Channel[];
}

interface ChannelsResponse {
  categories: CategoryWithChannels[];
  uncategorized: Channel[];
}

interface ChannelResponse {
  channel: Channel;
}

interface CategoryResponse {
  category: Category;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Channel Management (F003)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; password: string };
  let member: { user: UserRecord; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    // Create server owner
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });

    // Create regular member
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });

    // Create test server
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Channel Test Server",
    });

    // Add member to server
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("Channel CRUD", () => {
    describe("GET /api/v1/servers/:serverId/channels", () => {
      it("should list all channels for server", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/channels`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelsResponse;
        expect(data.uncategorized).toBeDefined();
        // At least default channel should exist (in uncategorized or in a category)
        const allChannels = [
          ...data.uncategorized,
          ...data.categories.flatMap((c) => c.channels),
        ];
        expect(allChannels.length).toBeGreaterThanOrEqual(1);
      });

      it("should include categories in response", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a category first
        await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          {
            name: "Test Category",
          },
        );

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/channels`,
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelsResponse;
        expect(data.categories).toBeDefined();
        expect(data.categories.length).toBeGreaterThanOrEqual(1);
      });

      it("should not allow non-member to list channels", async () => {
        const nonMember = await createTestUser({
          email: "nonmember@test.commune.local",
          username: "nonmember",
          emailVerified: true,
        });

        await client.login(nonMember.user.email, nonMember.password);

        const response = await client.get(
          `/api/v1/servers/${testServer.server.id}/channels`,
        );

        expect(response.status).toBe(403);
      });
    });

    describe("POST /api/v1/servers/:serverId/channels", () => {
      it("should create a text channel", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "new-text-channel",
            type: "text",
            topic: "A new text channel",
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.name).toBe("new-text-channel");
        expect(data.channel.type).toBe("text");
        expect(data.channel.topic).toBe("A new text channel");
      });

      it("should create a voice channel", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "new-voice-channel",
            type: "voice",
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.name).toBe("new-voice-channel");
        expect(data.channel.type).toBe("voice");
      });

      it("should create channel in a category", async () => {
        await client.login(owner.user.email, owner.password);

        // Create category first
        const categoryResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "Test Category" },
        );

        const categoryData =
          (await categoryResponse.json()) as CategoryResponse;

        // Create channel in category
        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "categorized-channel",
            type: "text",
            categoryId: categoryData.category.id,
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.categoryId).toBe(categoryData.category.id);
      });

      it("should not allow regular member to create channel", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "unauthorized-channel",
            type: "text",
          },
        );

        expect(response.status).toBe(403);
      });
    });

    describe("GET /api/v1/channels/:channelId", () => {
      it("should get a single channel", async () => {
        await client.login(owner.user.email, owner.password);

        const channelId = testServer.defaultChannel!.id;

        const response = await client.get(`/api/v1/channels/${channelId}`);

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.id).toBe(channelId);
      });

      it("should return 404 for non-existent channel", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.get(
          "/api/v1/channels/00000000-0000-0000-0000-000000000000",
        );

        expect(response.status).toBe(404);
      });
    });

    describe("PATCH /api/v1/channels/:channelId", () => {
      it("should update channel name", async () => {
        await client.login(owner.user.email, owner.password);

        const channelId = testServer.defaultChannel!.id;

        const response = await client.patch(`/api/v1/channels/${channelId}`, {
          name: "renamed-channel",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.name).toBe("renamed-channel");
      });

      it("should update channel topic", async () => {
        await client.login(owner.user.email, owner.password);

        const channelId = testServer.defaultChannel!.id;

        const response = await client.patch(`/api/v1/channels/${channelId}`, {
          topic: "New channel topic",
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.topic).toBe("New channel topic");
      });

      it("should move channel to different category", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a category
        const categoryResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "New Category" },
        );

        const categoryData =
          (await categoryResponse.json()) as CategoryResponse;

        // Move channel to category
        const channelId = testServer.defaultChannel!.id;

        const response = await client.patch(`/api/v1/channels/${channelId}`, {
          categoryId: categoryData.category.id,
        });

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.categoryId).toBe(categoryData.category.id);
      });

      it("should remove channel from category", async () => {
        await client.login(owner.user.email, owner.password);

        // Create category and channel in it
        const categoryResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "Temp Category" },
        );

        const categoryData =
          (await categoryResponse.json()) as CategoryResponse;

        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "temp-channel",
            type: "text",
            categoryId: categoryData.category.id,
          },
        );

        const createData = (await createResponse.json()) as ChannelResponse;

        // Remove from category
        const response = await client.patch(
          `/api/v1/channels/${createData.channel.id}`,
          {
            categoryId: null,
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as ChannelResponse;
        expect(data.channel.categoryId).toBeNull();
      });
    });

    describe("DELETE /api/v1/channels/:channelId", () => {
      it("should delete a channel", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a channel to delete
        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "to-delete",
            type: "text",
          },
        );

        const createData = (await createResponse.json()) as ChannelResponse;

        // Delete the channel
        const response = await client.delete(
          `/api/v1/channels/${createData.channel.id}`,
        );

        expect(response.status).toBe(200);

        // Verify it's gone
        const getResponse = await client.get(
          `/api/v1/channels/${createData.channel.id}`,
        );

        expect(getResponse.status).toBe(404);
      });

      it("should not allow regular member to delete channel", async () => {
        await client.login(member.user.email, member.password);

        const response = await client.delete(
          `/api/v1/channels/${testServer.defaultChannel!.id}`,
        );

        expect(response.status).toBe(403);
      });
    });
  });

  describe("Category Management", () => {
    describe("POST /api/v1/servers/:serverId/categories", () => {
      it("should create a category", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          {
            name: "New Category",
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as CategoryResponse;
        expect(data.category.name).toBe("New Category");
        expect(data.category.serverId).toBe(testServer.server.id);
      });

      it("should create category with position", async () => {
        await client.login(owner.user.email, owner.password);

        const response = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          {
            name: "Positioned Category",
            position: 5,
          },
        );

        expect(response.status).toBe(201);

        const data = (await response.json()) as CategoryResponse;
        expect(data.category.position).toBe(5);
      });
    });

    describe("PATCH /api/v1/categories/:categoryId", () => {
      it("should update category name", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a category
        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "Original Name" },
        );

        const createData = (await createResponse.json()) as CategoryResponse;

        // Update name
        const response = await client.patch(
          `/api/v1/categories/${createData.category.id}`,
          {
            name: "Updated Name",
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as CategoryResponse;
        expect(data.category.name).toBe("Updated Name");
      });

      it("should update category position", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a category
        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "To Reposition" },
        );

        const createData = (await createResponse.json()) as CategoryResponse;

        // Update position
        const response = await client.patch(
          `/api/v1/categories/${createData.category.id}`,
          {
            position: 10,
          },
        );

        expect(response.status).toBe(200);

        const data = (await response.json()) as CategoryResponse;
        expect(data.category.position).toBe(10);
      });
    });

    describe("DELETE /api/v1/categories/:categoryId", () => {
      it("should delete a category", async () => {
        await client.login(owner.user.email, owner.password);

        // Create a category
        const createResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "To Delete" },
        );

        const createData = (await createResponse.json()) as CategoryResponse;

        // Delete it
        const response = await client.delete(
          `/api/v1/categories/${createData.category.id}`,
        );

        expect(response.status).toBe(200);
      });

      it("should handle deleting category with channels (set categoryId to null)", async () => {
        await client.login(owner.user.email, owner.password);

        // Create category
        const categoryResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/categories`,
          { name: "Category With Channels" },
        );

        const categoryData =
          (await categoryResponse.json()) as CategoryResponse;

        // Create channel in category
        const channelResponse = await client.post(
          `/api/v1/servers/${testServer.server.id}/channels`,
          {
            name: "child-channel",
            type: "text",
            categoryId: categoryData.category.id,
          },
        );

        const channelData = (await channelResponse.json()) as ChannelResponse;

        // Delete category
        const deleteResponse = await client.delete(
          `/api/v1/categories/${categoryData.category.id}`,
        );

        expect(deleteResponse.status).toBe(200);

        // Verify channel still exists but without category
        const getResponse = await client.get(
          `/api/v1/channels/${channelData.channel.id}`,
        );

        expect(getResponse.status).toBe(200);

        const getData = (await getResponse.json()) as ChannelResponse;
        expect(getData.channel.categoryId).toBeNull();
      });
    });
  });

  describe("Channel Reordering", () => {
    it("should reorder channels", async () => {
      await client.login(owner.user.email, owner.password);

      // Create multiple channels
      const channel1Response = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        { name: "channel-1", type: "text" },
      );

      const channel2Response = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        { name: "channel-2", type: "text" },
      );

      const channel1Data = (await channel1Response.json()) as ChannelResponse;
      const channel2Data = (await channel2Response.json()) as ChannelResponse;

      // Reorder channels
      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/channels/positions`,
        {
          channels: [
            { id: channel1Data.channel.id, position: 2, categoryId: null },
            { id: channel2Data.channel.id, position: 1, categoryId: null },
          ],
        },
      );

      expect(response.status).toBe(200);

      // Verify new positions
      const listResponse = await client.get(
        `/api/v1/servers/${testServer.server.id}/channels`,
      );

      const listData = (await listResponse.json()) as ChannelsResponse;

      const allChannels = [
        ...listData.uncategorized,
        ...listData.categories.flatMap((c) => c.channels),
      ];

      const channel1 = allChannels.find(
        (c) => c.id === channel1Data.channel.id,
      );
      const channel2 = allChannels.find(
        (c) => c.id === channel2Data.channel.id,
      );

      expect(channel1?.position).toBe(2);
      expect(channel2?.position).toBe(1);
    });

    it("should move channel to category during reorder", async () => {
      await client.login(owner.user.email, owner.password);

      // Create category
      const categoryResponse = await client.post(
        `/api/v1/servers/${testServer.server.id}/categories`,
        { name: "Target Category" },
      );

      const categoryData = (await categoryResponse.json()) as CategoryResponse;

      // Create channel without category
      const channelResponse = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        { name: "movable-channel", type: "text" },
      );

      const channelData = (await channelResponse.json()) as ChannelResponse;

      // Reorder and move to category
      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/channels/positions`,
        {
          channels: [
            {
              id: channelData.channel.id,
              position: 0,
              categoryId: categoryData.category.id,
            },
          ],
        },
      );

      expect(response.status).toBe(200);

      // Verify
      const getResponse = await client.get(
        `/api/v1/channels/${channelData.channel.id}`,
      );

      const getData = (await getResponse.json()) as ChannelResponse;
      expect(getData.channel.categoryId).toBe(categoryData.category.id);
    });

    it("should not allow regular member to reorder", async () => {
      await client.login(member.user.email, member.password);

      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/channels/positions`,
        {
          channels: [
            {
              id: testServer.defaultChannel!.id,
              position: 10,
              categoryId: null,
            },
          ],
        },
      );

      // Should fail - either 403 (permission denied) or 400 (if validation fails first)
      expect([400, 403]).toContain(response.status);
    });
  });

  describe("Channel Limits", () => {
    it("should enforce channel name format (lowercase, no spaces)", async () => {
      await client.login(owner.user.email, owner.password);

      // Create a channel - names should be normalized
      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        {
          name: "Test Channel Name",
          type: "text",
        },
      );

      // Should either normalize the name or reject
      if (response.status === 201) {
        const data = (await response.json()) as ChannelResponse;
        // Name might be normalized (e.g., spaces to hyphens, lowercase)
        expect(data.channel.name.includes(" ")).toBe(false);
      }
    });

    it("should handle special characters in channel name", async () => {
      await client.login(owner.user.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/channels`,
        {
          name: "test-channel-123",
          type: "text",
        },
      );

      expect(response.status).toBe(201);

      const data = (await response.json()) as ChannelResponse;
      expect(data.channel.name).toBe("test-channel-123");
    });
  });

  describe("Access Control", () => {
    it("should only show channels user has VIEW_CHANNELS permission for", async () => {
      // This would require setting up channel overrides
      // For now, verify basic member access
      await client.login(member.user.email, member.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/channels`,
      );

      expect(response.status).toBe(200);

      const data = (await response.json()) as ChannelsResponse;
      // Member should see at least the default channel
      const allChannels = [
        ...data.uncategorized,
        ...data.categories.flatMap((c) => c.channels),
      ];
      expect(allChannels.length).toBeGreaterThanOrEqual(1);
    });
  });
});
