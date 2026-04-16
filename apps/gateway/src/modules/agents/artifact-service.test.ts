// Artifact Service tests (F045d)

import { describe, it, expect, beforeEach, vi } from "vitest";
import { db } from "@commune/db";

// Mock the database
vi.mock("@commune/db", () => {
  const mockLimit = vi.fn();
  const mockOrderBy = vi.fn().mockReturnValue({ limit: mockLimit });
  // where() must support three patterns:
  //   1. sync chain — .orderBy().limit() → used by listArtifacts
  //   2. awaited directly — `const [row] = await ....where(...)` → used by
  //      countArtifactVersions (singular). Thenable resolves to [{count: 0}]
  //      so destructuring yields a row with count=0.
  //   3. chained `.groupBy()` then awaited → used by
  //      countArtifactVersionsBatch. groupBy returns a Promise resolving to [].
  //
  // The hybrid object is both sync-chainable and thenable; await dispatches
  // on the `.then` hook, while property access for `.orderBy`/`.groupBy`
  // continues the sync chain.
  const mockWhere = vi.fn().mockReturnValue({
    orderBy: mockOrderBy,
    returning: vi.fn(),
    groupBy: vi.fn().mockResolvedValue([]),
    then: (resolve: (v: unknown) => void) => {
      resolve([{ count: 0 }]);
    },
  });
  const mockFrom = vi.fn().mockReturnValue({ where: mockWhere });
  const mockReturning = vi.fn();
  const mockUpdateWhere = vi.fn().mockReturnValue({ returning: mockReturning });
  const mockSet = vi.fn().mockReturnValue({ where: mockUpdateWhere });
  const mockInsertValues = vi.fn().mockReturnValue({ returning: vi.fn() });
  const mockDeleteWhere = vi.fn();

  // Mutable reference captured by the `transaction` stub so callbacks
  // receive the same chainable mock object that synchronous code paths use.
  const mockDb: Record<string, unknown> = {
    query: {
      artifacts: { findFirst: vi.fn() },
      members: { findFirst: vi.fn() },
      agents: { findFirst: vi.fn() },
      servers: { findFirst: vi.fn() },
    },
    select: vi.fn().mockReturnValue({ from: mockFrom }),
    insert: vi.fn().mockReturnValue({ values: mockInsertValues }),
    update: vi.fn().mockReturnValue({ set: mockSet }),
    delete: vi.fn().mockReturnValue({ where: mockDeleteWhere }),
    // F063 hardening: `createArtifact` + `saveArtifactWithVersion` now
    // wrap their writes in a transaction. The stub calls the callback
    // with `mockDb` itself as `tx` so callback code reuses the same
    // chains the test setup already configures.
    transaction: vi
      .fn()
      .mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
        callback(mockDb),
      ),
    execute: vi.fn().mockResolvedValue({ count: 0 }),
  };

  return {
    db: mockDb,
    actors: {
      id: "id",
      username: "username",
      displayName: "displayName",
    },
    artifacts: {
      id: "id",
      serverId: "serverId",
      authorId: "authorId",
      channelId: "channelId",
      type: "type",
      createdAt: "createdAt",
    },
    artifactVersions: {
      id: "id",
      artifactId: "artifactId",
      versionNumber: "versionNumber",
      saveNonce: "saveNonce",
    },
    messageArtifactRefs: {
      messageId: "messageId",
      artifactId: "artifactId",
    },
    members: { userId: "userId", serverId: "serverId" },
    agents: { actorId: "actorId", ownerId: "ownerId" },
    users: { id: "id", actorType: "actorType" },
    servers: { id: "id", ownerId: "ownerId" },
    eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
    and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
    desc: vi.fn((col: unknown) => ({ type: "desc", col })),
    asc: vi.fn((col: unknown) => ({ type: "asc", col })),
    lt: vi.fn((...args: unknown[]) => ({ type: "lt", args })),
    inArray: vi.fn((...args: unknown[]) => ({ type: "inArray", args })),
    sql: Object.assign(
      vi.fn((...args: unknown[]) => ({ type: "sql", args })),
      { raw: vi.fn((s: string) => ({ type: "raw", s })) },
    ),
  };
});

// Mock connection-manager
vi.mock("../../ws/connection-manager", () => ({
  broadcastToServer: vi.fn(),
}));

// Mock sanitize-html
vi.mock("sanitize-html", () => ({
  default: vi.fn((html: string) =>
    html.replace(/<script[^>]*>.*?<\/script>/gi, ""),
  ),
}));

// Helper to get deep mock references
function getMockChain() {
  const selectFrom = (db.select as any)().from;
  const selectFromWhere = selectFrom().where;
  const selectFromWhereOrderBy = selectFromWhere().orderBy;
  const selectFromWhereOrderByLimit = selectFromWhereOrderBy().limit;
  const insertValuesReturning = (db.insert as any)().values().returning;
  const updateSet = (db.update as any)().set;
  const updateSetWhere = updateSet().where;
  const updateSetWhereReturning = updateSetWhere().returning;
  const deleteWhere = (db.delete as any)().where;

  return {
    selectFrom,
    selectFromWhere,
    selectFromWhereOrderBy,
    selectFromWhereOrderByLimit,
    insertValuesReturning,
    updateSet,
    updateSetWhere,
    updateSetWhereReturning,
    deleteWhere,
  };
}

import * as artifactService from "./artifact-service";
import { broadcastToServer } from "../../ws/connection-manager";

const NOW = new Date("2024-01-15T10:00:00.000Z");

function makeArtifactRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "artifact-1",
    authorId: "author-1",
    serverId: "server-1",
    channelId: null,
    type: "html",
    title: "Test Artifact",
    summary: null,
    content: "<p>Hello</p>",
    metadata: null,
    pinned: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("Artifact Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("createArtifact", () => {
    it("should create an artifact and broadcast", async () => {
      const record = makeArtifactRecord();

      (db.query.members.findFirst as any).mockResolvedValue({
        userId: "author-1",
        serverId: "server-1",
      });

      const mocks = getMockChain();
      mocks.insertValuesReturning.mockResolvedValue([record]);

      const result = await artifactService.createArtifact("author-1", {
        serverId: "server-1",
        type: "html",
        title: "Test Artifact",
        content: "<p>Hello</p>",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("artifact-1");
        expect(result.value.title).toBe("Test Artifact");
        expect(result.value.createdAt).toBe(NOW.toISOString());
      }

      expect(broadcastToServer).toHaveBeenCalledWith("server-1", {
        type: "artifact:created",
        artifact: expect.objectContaining({ id: "artifact-1" }),
      });
    });

    it("should return INVALID_TYPE for bad artifact type", async () => {
      const result = await artifactService.createArtifact("author-1", {
        serverId: "server-1",
        type: "executable" as any,
        title: "Bad",
        content: "data",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("INVALID_TYPE");
      }
    });

    it("should return CONTENT_TOO_LARGE for content exceeding 5MB", async () => {
      const largeContent = "x".repeat(5 * 1024 * 1024 + 1);

      const result = await artifactService.createArtifact("author-1", {
        serverId: "server-1",
        type: "text",
        title: "Large",
        content: largeContent,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("CONTENT_TOO_LARGE");
      }
    });

    it("should return NOT_MEMBER when author is not a server member", async () => {
      (db.query.members.findFirst as any).mockResolvedValue(null);

      const result = await artifactService.createArtifact("author-1", {
        serverId: "server-1",
        type: "text",
        title: "Test",
        content: "hello",
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_MEMBER");
      }
    });
  });

  describe("getArtifact", () => {
    it("should return an artifact when found", async () => {
      const record = makeArtifactRecord();
      (db.query.artifacts.findFirst as any).mockResolvedValue(record);

      const result = await artifactService.getArtifact("artifact-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.id).toBe("artifact-1");
        expect(result.value.type).toBe("html");
      }
    });

    it("should return NOT_FOUND when artifact does not exist", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue(null);

      const result = await artifactService.getArtifact("nonexistent");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("listArtifacts", () => {
    it("should return paginated artifacts with hasMore=false", async () => {
      const records = [
        makeArtifactRecord({ id: "a-1" }),
        makeArtifactRecord({ id: "a-2" }),
      ];

      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue(records);

      const result = await artifactService.listArtifacts({
        serverId: "server-1",
        limit: 20,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.artifacts).toHaveLength(2);
        expect(result.value.hasMore).toBe(false);
      }
    });

    it("should return hasMore=true when more items exist", async () => {
      // Return limit+1 items to trigger hasMore
      const records = Array.from({ length: 3 }, (_, i) =>
        makeArtifactRecord({ id: `a-${i}` }),
      );

      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue(records);

      const result = await artifactService.listArtifacts({
        serverId: "server-1",
        limit: 2,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.artifacts).toHaveLength(2);
        expect(result.value.hasMore).toBe(true);
      }
    });

    it("should apply filters", async () => {
      const mocks = getMockChain();
      mocks.selectFromWhereOrderByLimit.mockResolvedValue([]);

      const result = await artifactService.listArtifacts({
        serverId: "server-1",
        authorId: "author-1",
        type: "html",
        before: "2024-01-15T00:00:00.000Z",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.artifacts).toHaveLength(0);
        expect(result.value.hasMore).toBe(false);
      }
    });
  });

  describe("deleteArtifact", () => {
    it("should delete artifact when requester is the author and broadcast", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue({
        id: "artifact-1",
        authorId: "author-1",
        serverId: "server-1",
      });

      const result = await artifactService.deleteArtifact(
        "artifact-1",
        "author-1",
      );

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.deleted).toBe(true);
      }

      expect(broadcastToServer).toHaveBeenCalledWith("server-1", {
        type: "artifact:deleted",
        artifactId: "artifact-1",
        serverId: "server-1",
      });
    });

    it("should allow deletion by agent owner", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue({
        id: "artifact-1",
        authorId: "agent-user",
        serverId: "server-1",
      });
      (db.query.agents.findFirst as any).mockResolvedValue({
        ownerId: "human-owner",
      });
      (db.query.servers.findFirst as any).mockResolvedValue({
        ownerId: "server-owner",
      });

      const result = await artifactService.deleteArtifact(
        "artifact-1",
        "human-owner",
      );

      expect(result.ok).toBe(true);
    });

    it("should allow deletion by server owner", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue({
        id: "artifact-1",
        authorId: "agent-user",
        serverId: "server-1",
      });
      (db.query.agents.findFirst as any).mockResolvedValue({
        ownerId: "someone-else",
      });
      (db.query.servers.findFirst as any).mockResolvedValue({
        ownerId: "server-owner",
      });

      const result = await artifactService.deleteArtifact(
        "artifact-1",
        "server-owner",
      );

      expect(result.ok).toBe(true);
    });

    it("should return FORBIDDEN when requester is not the author, agent owner, or server owner", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue({
        id: "artifact-1",
        authorId: "other-author",
        serverId: "server-1",
      });
      (db.query.agents.findFirst as any).mockResolvedValue({
        ownerId: "someone-else",
      });
      (db.query.servers.findFirst as any).mockResolvedValue({
        ownerId: "server-owner",
      });

      const result = await artifactService.deleteArtifact(
        "artifact-1",
        "author-1",
      );

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("FORBIDDEN");
      }
    });
  });

  describe("renderArtifact", () => {
    it("should sanitize HTML artifacts", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue({
        content: '<p>Hello</p><script>alert("xss")</script>',
        type: "html",
        title: "Test",
      });

      const result = await artifactService.renderArtifact("artifact-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("html");
        expect(result.value.content).not.toContain("<script>");
      }
    });

    it("should pass through non-HTML artifacts without sanitization", async () => {
      const markdownContent = "# Hello\n\nSome **bold** text.";
      (db.query.artifacts.findFirst as any).mockResolvedValue({
        content: markdownContent,
        type: "markdown",
        title: "MD Doc",
      });

      const result = await artifactService.renderArtifact("artifact-1");

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.type).toBe("markdown");
        expect(result.value.content).toBe(markdownContent);
        expect(result.value.title).toBe("MD Doc");
      }
    });

    it("should return NOT_FOUND for missing artifact", async () => {
      (db.query.artifacts.findFirst as any).mockResolvedValue(null);

      const result = await artifactService.renderArtifact("nonexistent");

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe("NOT_FOUND");
      }
    });
  });
});
