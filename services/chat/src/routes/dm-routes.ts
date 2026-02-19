// Internal DM routes for Chat Service (F013)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as dmService from "../services/dm-service";
import * as dmReactionService from "../services/dm-reaction-service";

const dmRoutes = new Hono();

// ============ Conversation Routes ============

// POST /dm/conversations - Create a new DM conversation
dmRoutes.post("/conversations", async (c) => {
  const { creatorId, participantIds, name } = await c.req.json();

  if (!creatorId || !participantIds || !Array.isArray(participantIds)) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "creatorId and participantIds array required",
        },
      },
      400,
    );
  }

  const result = await dmService.createConversation(
    creatorId,
    participantIds,
    name,
  );

  if (!result.ok) {
    const status =
      result.error.code === "USER_NOT_FOUND"
        ? 404
        : result.error.code === "MAX_PARTICIPANTS"
          ? 400
          : 400;
    return c.json(result, status);
  }

  return c.json(result, 201);
});

// POST /dm/conversations/find-or-create - Find existing 1:1 DM or create new one
dmRoutes.post("/conversations/find-or-create", async (c) => {
  const { userId, targetUserId } = await c.req.json();

  if (!userId || !targetUserId) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId and targetUserId required",
        },
      },
      400,
    );
  }

  const result = await dmService.findOrCreateDM(userId, targetUserId);

  if (!result.ok) {
    const status = result.error.code === "USER_NOT_FOUND" ? 404 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// GET /dm/conversations - List user's DM conversations
dmRoutes.get("/conversations", async (c) => {
  const userId = c.req.query("userId");
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const before = c.req.query("before");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmService.getUserConversations(userId, {
    limit,
    before,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /dm/conversations/:conversationId - Get conversation details
dmRoutes.get("/conversations/:conversationId", async (c) => {
  const conversationId = c.req.param("conversationId");
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmService.getConversation(conversationId, userId);

  if (!result.ok) {
    const status =
      result.error.code === "CONVERSATION_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// PATCH /dm/conversations/:conversationId - Update group DM name
dmRoutes.patch("/conversations/:conversationId", async (c) => {
  const conversationId = c.req.param("conversationId");
  const { userId, name } = await c.req.json();

  if (!userId || typeof name !== "string") {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId and name required" },
      },
      400,
    );
  }

  const result = await dmService.updateGroupName(conversationId, userId, name);

  if (!result.ok) {
    const status =
      result.error.code === "CONVERSATION_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : result.error.code === "NOT_GROUP_DM"
            ? 400
            : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// ============ Message Routes ============

// GET /dm/conversations/:conversationId/messages - Get messages
dmRoutes.get("/conversations/:conversationId/messages", async (c) => {
  const conversationId = c.req.param("conversationId");
  const userId = c.req.query("userId");
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const before = c.req.query("before");
  const after = c.req.query("after");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmService.getDMMessages(conversationId, userId, {
    limit,
    before,
    after,
  });

  if (!result.ok) {
    const status = result.error.code === "NOT_PARTICIPANT" ? 403 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// POST /dm/conversations/:conversationId/messages - Send message
dmRoutes.post("/conversations/:conversationId/messages", async (c) => {
  const conversationId = c.req.param("conversationId");
  const { userId, content, nonce, fileIds } = await c.req.json();

  if (!userId || !content) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId and content required",
        },
      },
      400,
    );
  }

  const result = await dmService.sendDMMessage(
    conversationId,
    userId,
    content,
    nonce,
    fileIds,
  );

  if (!result.ok) {
    const status = result.error.code === "NOT_PARTICIPANT" ? 403 : 400;
    return c.json(result, status);
  }

  // Include nonce in response for optimistic updates
  return c.json({ ...result, nonce }, 201);
});

// PATCH /dm/messages/:messageId - Edit message
dmRoutes.patch("/messages/:messageId", async (c) => {
  const messageId = c.req.param("messageId");
  const { userId, content } = await c.req.json();

  if (!userId || !content) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId and content required",
        },
      },
      400,
    );
  }

  const result = await dmService.editDMMessage(messageId, userId, content);

  if (!result.ok) {
    const status =
      result.error.code === "MESSAGE_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// DELETE /dm/messages/:messageId - Delete message
dmRoutes.delete("/messages/:messageId", async (c) => {
  const messageId = c.req.param("messageId");
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmService.deleteDMMessage(messageId, userId);

  if (!result.ok) {
    const status =
      result.error.code === "MESSAGE_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// ============ Reaction Routes ============

// PUT /dm/messages/:messageId/reactions/:emoji - Add reaction
dmRoutes.put("/messages/:messageId/reactions/:emoji", async (c) => {
  const messageId = c.req.param("messageId");
  const emoji = decodeURIComponent(c.req.param("emoji"));
  const { userId } = await c.req.json();

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmReactionService.addDMReaction(
    messageId,
    userId,
    emoji,
  );

  if (!result.ok) {
    const status =
      result.error.code === "MESSAGE_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// DELETE /dm/messages/:messageId/reactions/:emoji - Remove reaction
dmRoutes.delete("/messages/:messageId/reactions/:emoji", async (c) => {
  const messageId = c.req.param("messageId");
  const emoji = decodeURIComponent(c.req.param("emoji"));
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmReactionService.removeDMReaction(
    messageId,
    userId,
    emoji,
  );

  if (!result.ok) {
    const status =
      result.error.code === "MESSAGE_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// GET /dm/messages/:messageId/reactions - Get reactions for a message
dmRoutes.get("/messages/:messageId/reactions", async (c) => {
  const messageId = c.req.param("messageId");
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await dmReactionService.getDMReactions(messageId, userId);

  if (!result.ok) {
    const status =
      result.error.code === "MESSAGE_NOT_FOUND"
        ? 404
        : result.error.code === "NOT_PARTICIPANT"
          ? 403
          : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// ============ Participant Routes ============

// POST /dm/conversations/:conversationId/participants - Add participant
dmRoutes.post("/conversations/:conversationId/participants", async (c) => {
  const conversationId = c.req.param("conversationId");
  const { adderId, userId: userIdToAdd } = await c.req.json();

  if (!adderId || !userIdToAdd) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "adderId and userId required",
        },
      },
      400,
    );
  }

  const result = await dmService.addParticipant(
    conversationId,
    adderId,
    userIdToAdd,
  );

  if (!result.ok) {
    const status =
      result.error.code === "CONVERSATION_NOT_FOUND"
        ? 404
        : result.error.code === "USER_NOT_FOUND"
          ? 404
          : result.error.code === "NOT_PARTICIPANT"
            ? 403
            : result.error.code === "ALREADY_EXISTS"
              ? 409
              : result.error.code === "NOT_GROUP_DM"
                ? 400
                : result.error.code === "MAX_PARTICIPANTS"
                  ? 400
                  : 400;
    return c.json(result, status);
  }

  return c.json(result, 201);
});

// DELETE /dm/conversations/:conversationId/participants/:userId - Remove participant (or leave)
dmRoutes.delete(
  "/conversations/:conversationId/participants/:userIdToRemove",
  async (c) => {
    const conversationId = c.req.param("conversationId");
    const userIdToRemove = c.req.param("userIdToRemove");
    const removerId = c.req.query("removerId");

    if (!removerId) {
      return c.json(
        {
          ok: false,
          error: { code: "INVALID_INPUT", message: "removerId required" },
        },
        400,
      );
    }

    const result = await dmService.removeParticipant(
      conversationId,
      removerId,
      userIdToRemove,
    );

    if (!result.ok) {
      const status =
        result.error.code === "CONVERSATION_NOT_FOUND"
          ? 404
          : result.error.code === "NOT_PARTICIPANT"
            ? 403
            : result.error.code === "NOT_GROUP_DM"
              ? 400
              : 400;
      return c.json(result, status);
    }

    return c.json(result);
  },
);

export { dmRoutes };
