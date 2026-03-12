// DM API routes (F013)
// Phase 2.8: Direct service calls (no longer proxied via dm-client)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  createDMConversationSchema,
  findOrCreateDMSchema,
  createDMMessageSchema,
  updateDMMessageSchema,
  getDMMessagesQuerySchema,
  getDMConversationsQuerySchema,
  updateDMGroupNameSchema,
  addDMParticipantSchema,
} from "@commune/utils";

import * as dmService from "./service";
import * as dmReactionService from "../reactions/dm-service";
import { authMiddleware } from "../../platform/auth-middleware";

// All DM routes require authentication
const dmRoutes = new Hono()
  .use("*", authMiddleware)

  // ============ Conversation Routes ============

  /**
   * List the authenticated user's DM conversations with pagination.
   * Returns conversations sorted by most recent activity.
   * @param {number} [query.limit] - Max conversations to return
   * @param {string} [query.before] - Cursor for pagination (conversation ID)
   * @returns {200} { conversations: DMConversationPreview[], hasMore: boolean }
   */
  .get(
    "/conversations",
    zValidator("query", getDMConversationsQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const { limit, before } = c.req.valid("query");

      const result = await dmService.getUserConversations(userId, {
        limit,
        before,
      });

      if (!result.ok) {
        const { code, message } = result.error;
        return c.json({ code, message }, 400);
      }

      return c.json(result.value);
    },
  )

  /**
   * Create a new DM or group DM conversation.
   * For 1:1 DMs, use find-or-create instead to avoid duplicates.
   * @param {string[]} body.participantIds - User IDs to include in conversation
   * @param {string} [body.name] - Optional group name (group DMs only)
   * @returns {201} { conversation: DMConversationWithParticipants }
   * @throws {404} USER_NOT_FOUND - A participant does not exist
   * @throws {400} MAX_PARTICIPANTS - Too many participants
   */
  .post(
    "/conversations",
    zValidator("json", createDMConversationSchema),
    async (c) => {
      const userId = c.get("userId");
      const { participantIds, name } = c.req.valid("json");

      const result = await dmService.createConversation(
        userId,
        participantIds,
        name,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "USER_NOT_FOUND"
            ? 404
            : code === "MAX_PARTICIPANTS"
              ? 400
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ conversation: result.value }, 201);
    },
  )

  /**
   * Find an existing 1:1 DM conversation with a target user, or create one.
   * Returns the existing conversation if one already exists between the two users.
   * @param {string} body.targetUserId - The user to DM
   * @returns {200} { conversation: DMConversationWithParticipants }
   * @throws {404} USER_NOT_FOUND - Target user does not exist
   * @throws {400} INVALID_INPUT - Cannot DM yourself
   */
  .post(
    "/conversations/find-or-create",
    zValidator("json", findOrCreateDMSchema),
    async (c) => {
      const userId = c.get("userId");
      const { targetUserId } = c.req.valid("json");

      const result = await dmService.findOrCreateDM(userId, targetUserId);

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "USER_NOT_FOUND"
            ? 404
            : code === "INVALID_INPUT"
              ? 400
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ conversation: result.value });
    },
  )

  /**
   * Get full details of a DM conversation including participants.
   * Caller must be a participant in the conversation.
   * @param {string} param.conversationId - Conversation ID
   * @returns {200} { conversation: DMConversationWithParticipants }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} CONVERSATION_NOT_FOUND
   */
  .get("/conversations/:conversationId", async (c) => {
    const userId = c.get("userId");
    const conversationId = c.req.param("conversationId");

    const result = await dmService.getConversation(conversationId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "CONVERSATION_NOT_FOUND"
            ? 404
            : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ conversation: result.value });
  })

  /**
   * Update the display name of a group DM conversation.
   * Only works on group DMs (3+ participants), not 1:1 DMs.
   * @param {string} param.conversationId - Conversation ID
   * @param {string} body.name - New group name
   * @returns {200} { conversation: DMConversationWithParticipants }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} CONVERSATION_NOT_FOUND
   * @throws {400} NOT_GROUP_DM - Cannot rename a 1:1 DM
   */
  .patch(
    "/conversations/:conversationId",
    zValidator("json", updateDMGroupNameSchema),
    async (c) => {
      const userId = c.get("userId");
      const conversationId = c.req.param("conversationId");
      const { name } = c.req.valid("json");

      const result = await dmService.updateGroupName(
        conversationId,
        userId,
        name,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_PARTICIPANT"
            ? 403
            : code === "CONVERSATION_NOT_FOUND"
              ? 404
              : code === "NOT_GROUP_DM"
                ? 400
                : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ conversation: result.value });
    },
  )

  // ============ Message Routes ============

  /**
   * Get paginated messages for a DM conversation.
   * Supports cursor-based pagination with before/after message IDs.
   * @param {string} param.conversationId - Conversation ID
   * @param {number} [query.limit] - Max messages to return
   * @param {string} [query.before] - Return messages before this message ID
   * @param {string} [query.after] - Return messages after this message ID
   * @returns {200} { messages: DMMessageWithAuthor[], hasMore: boolean }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} CONVERSATION_NOT_FOUND
   */
  .get(
    "/conversations/:conversationId/messages",
    zValidator("query", getDMMessagesQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const conversationId = c.req.param("conversationId");
      const { limit, before, after } = c.req.valid("query");

      const result = await dmService.getDMMessages(conversationId, userId, {
        limit,
        before,
        after,
      });

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_PARTICIPANT"
            ? 403
            : code === "CONVERSATION_NOT_FOUND"
              ? 404
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json(result.value);
    },
  )

  /**
   * Send a new message in a DM conversation.
   * Supports text content and optional file attachments.
   * @param {string} param.conversationId - Conversation ID
   * @param {string} body.content - Message text content
   * @param {string} [body.nonce] - Client-generated dedup ID
   * @param {string[]} [body.fileIds] - Attached file IDs
   * @returns {201} { message: DMMessageWithAuthor }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} USER_NOT_FOUND
   */
  .post(
    "/conversations/:conversationId/messages",
    zValidator("json", createDMMessageSchema),
    async (c) => {
      const userId = c.get("userId");
      const conversationId = c.req.param("conversationId");
      const { content, nonce, fileIds } = c.req.valid("json");

      const result = await dmService.sendDMMessage(
        conversationId,
        userId,
        content,
        nonce,
        fileIds,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_PARTICIPANT"
            ? 403
            : code === "USER_NOT_FOUND"
              ? 404
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ message: result.value.message }, 201);
    },
  )

  /**
   * Edit a DM message. Only the original author can edit their messages.
   * @param {string} param.messageId - Message ID to edit
   * @param {string} body.content - New message content
   * @returns {200} { message: DMMessageWithAuthor }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} MESSAGE_NOT_FOUND
   */
  .patch(
    "/messages/:messageId",
    zValidator("json", updateDMMessageSchema),
    async (c) => {
      const userId = c.get("userId");
      const messageId = c.req.param("messageId");
      const { content } = c.req.valid("json");

      const result = await dmService.editDMMessage(messageId, userId, content);

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_PARTICIPANT"
            ? 403
            : code === "MESSAGE_NOT_FOUND"
              ? 404
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ message: result.value.message });
    },
  )

  /**
   * Delete a DM message. Only the original author can delete their messages.
   * @param {string} param.messageId - Message ID to delete
   * @returns {200} { success: true }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} MESSAGE_NOT_FOUND
   */
  .delete("/messages/:messageId", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");

    const result = await dmService.deleteDMMessage(messageId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "MESSAGE_NOT_FOUND"
            ? 404
            : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  })

  // ============ Reaction Routes ============

  /**
   * Add an emoji reaction to a DM message.
   * Idempotent -- adding the same reaction twice is a no-op.
   * @param {string} param.messageId - Message ID to react to
   * @param {string} param.emoji - URL-encoded emoji character
   * @returns {201} { success: true }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} INVALID_EMOJI
   */
  .put("/messages/:messageId/reactions/:emoji", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");
    const emoji = decodeURIComponent(c.req.param("emoji"));

    // Add reaction directly via service (handles Redis pub/sub internally)
    const result = await dmReactionService.addDMReaction(
      messageId,
      userId,
      emoji,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "MESSAGE_NOT_FOUND"
            ? 404
            : code === "INVALID_EMOJI"
              ? 400
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true }, 201);
  })

  /**
   * Remove the caller's emoji reaction from a DM message.
   * @param {string} param.messageId - Message ID
   * @param {string} param.emoji - URL-encoded emoji character to remove
   * @returns {200} { success: true }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} INVALID_EMOJI
   */
  .delete("/messages/:messageId/reactions/:emoji", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");
    const emoji = decodeURIComponent(c.req.param("emoji"));

    // Remove reaction directly via service (handles Redis pub/sub internally)
    const result = await dmReactionService.removeDMReaction(
      messageId,
      userId,
      emoji,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "MESSAGE_NOT_FOUND"
            ? 404
            : code === "INVALID_EMOJI"
              ? 400
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  })

  /**
   * Get all reactions on a DM message, grouped by emoji with user lists.
   * @param {string} param.messageId - Message ID
   * @returns {200} { reactions: ReactionSummary[] }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} MESSAGE_NOT_FOUND
   */
  .get("/messages/:messageId/reactions", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");

    const result = await dmReactionService.getDMReactions(messageId, userId);

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "MESSAGE_NOT_FOUND"
            ? 404
            : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ reactions: result.value });
  })

  // ============ Participant Routes ============

  /**
   * Add a user to a group DM conversation.
   * Only works on group DMs; cannot add participants to 1:1 DMs.
   * @param {string} param.conversationId - Conversation ID
   * @param {string} body.userId - User ID to add
   * @returns {200} { conversation: DMConversationWithParticipants }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} CONVERSATION_NOT_FOUND
   * @throws {404} USER_NOT_FOUND - User to add does not exist
   * @throws {400} NOT_GROUP_DM - Cannot add participants to 1:1 DMs
   * @throws {400} ALREADY_EXISTS - User is already a participant
   * @throws {400} MAX_PARTICIPANTS - Group DM participant limit reached
   */
  .post(
    "/conversations/:conversationId/participants",
    zValidator("json", addDMParticipantSchema),
    async (c) => {
      const userId = c.get("userId");
      const conversationId = c.req.param("conversationId");
      const { userId: userIdToAdd } = c.req.valid("json");

      const result = await dmService.addParticipant(
        conversationId,
        userId,
        userIdToAdd,
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_PARTICIPANT"
            ? 403
            : code === "CONVERSATION_NOT_FOUND"
              ? 404
              : code === "USER_NOT_FOUND"
                ? 404
                : code === "NOT_GROUP_DM"
                  ? 400
                  : code === "ALREADY_EXISTS"
                    ? 400
                    : code === "MAX_PARTICIPANTS"
                      ? 400
                      : 400;
        return c.json({ code, message }, status);
      }

      return c.json({ conversation: result.value });
    },
  )

  /**
   * Remove a participant from a group DM, or leave it yourself.
   * When removing yourself, the response includes { left: true }.
   * @param {string} param.conversationId - Conversation ID
   * @param {string} param.userId - User ID to remove
   * @returns {200} { left: boolean }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} CONVERSATION_NOT_FOUND
   * @throws {400} NOT_GROUP_DM - Cannot remove participants from 1:1 DMs
   */
  .delete("/conversations/:conversationId/participants/:userId", async (c) => {
    const userId = c.get("userId");
    const conversationId = c.req.param("conversationId");
    const userIdToRemove = c.req.param("userId");

    const result = await dmService.removeParticipant(
      conversationId,
      userId,
      userIdToRemove,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "CONVERSATION_NOT_FOUND"
            ? 404
            : code === "NOT_GROUP_DM"
              ? 400
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ left: result.value.left });
  })

  /**
   * Leave a group DM conversation. Shorthand for removing yourself as a participant.
   * @param {string} param.conversationId - Conversation ID to leave
   * @returns {200} { success: true }
   * @throws {403} NOT_PARTICIPANT - Caller is not in this conversation
   * @throws {404} CONVERSATION_NOT_FOUND
   * @throws {400} NOT_GROUP_DM - Cannot leave a 1:1 DM
   */
  .delete("/conversations/:conversationId/leave", async (c) => {
    const userId = c.get("userId");
    const conversationId = c.req.param("conversationId");

    const result = await dmService.removeParticipant(
      conversationId,
      userId,
      userId,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_PARTICIPANT"
          ? 403
          : code === "CONVERSATION_NOT_FOUND"
            ? 404
            : code === "NOT_GROUP_DM"
              ? 400
              : 400;
      return c.json({ code, message }, status);
    }

    return c.json({ success: true });
  });

export { dmRoutes };
