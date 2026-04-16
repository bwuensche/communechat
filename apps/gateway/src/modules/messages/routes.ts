// Message API routes (F004a)

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  createMessageSchema,
  updateMessageSchema,
  getMessagesQuerySchema,
} from "@commune/utils";

import * as messageService from "./service";
import * as reactionService from "../reactions/service";
import { authMiddleware } from "../../platform/auth-middleware";
import { publishMessageEvent, publishWithRetry } from "../../platform/pubsub";
import type {
  ReactionAddedEvent,
  ReactionRemovedEvent,
} from "../../platform/pubsub";
import type { ComponentMessage } from "@commune/types";
import { deleteMessageAttachments } from "../files/service";
import { serviceError } from "../../platform/route-helpers";
import { MAX_BLOCK_UPDATES } from "./component-validation";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";

const messageRoutes = new Hono()
  // All message routes require authentication
  .use("*", authMiddleware)

  // ============ Channel-scoped routes ============

  /**
   * Fetch paginated messages for a channel with cursor-based pagination.
   * Supports before/after/around cursors and author filtering.
   * @param {string} param.channelId - Target channel ID
   * @param {number} [query.limit=50] - Max messages to return (1-100)
   * @param {string} [query.before] - Message ID cursor for older messages
   * @param {string} [query.after] - Message ID cursor for newer messages
   * @param {string} [query.around] - Message ID to center results around
   * @param {string} [query.authorId] - Filter by author ID
   * @returns {200} Array of MessageWithAuthor objects
   * @throws {403} NOT_MEMBER - User is not a member of the channel's server
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .get(
    "/channels/:channelId/messages",
    zValidator("query", getMessagesQuerySchema),
    async (c) => {
      const userId = c.get("userId");

      // RL-002: cap pagination throughput. A scraper can pull ~50 messages
      // per request; 120/min bounds total exfil to ~6000 messages/min/user.
      const rl = await checkRateLimitGeneric(
        userId,
        "messageHistory",
        RATE_LIMITS.messageHistory,
      );
      if (!rl.allowed) {
        return c.json(
          {
            code: "RATE_LIMITED",
            message: `Too many history requests. Try again in ${rl.resetIn} seconds.`,
          },
          429,
        );
      }

      const channelId = c.req.param("channelId");
      const { limit, before, after, authorId, around } = c.req.valid("query");

      const result = await messageService.getMessages(channelId, userId, {
        limit,
        before,
        after,
        authorId,
        around,
      });

      if (!result.ok) return serviceError(c, result.error);

      return c.json(result.value);
    },
  )
  /**
   * Create a new message in a channel. Supports text content, file attachments, and GenUI components.
   * @param {string} param.channelId - Target channel ID
   * @param {string} body.content - Message text content (1-2000 chars)
   * @param {string[]} [body.fileIds] - Array of uploaded file IDs to attach
   * @param {string} [body.nonce] - Client-generated dedup token
   * @param {object[]} [body.components] - GenUI interactive components (read from raw body)
   * @returns {201} { message: MessageWithAuthor }
   * @throws {403} NOT_MEMBER - User is not a member of the channel's server
   * @throws {403} PERMISSION_DENIED
   * @throws {404} CHANNEL_NOT_FOUND
   */
  .post(
    "/channels/:channelId/messages",
    zValidator("json", createMessageSchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const { content, fileIds, nonce, components, artifactIds } =
        c.req.valid("json");

      const result = await messageService.createMessage(
        channelId,
        userId,
        content,
        fileIds,
        components as ComponentMessage | undefined,
        artifactIds,
        nonce, // F062: pass nonce through so the service can dedupe retries
      );

      if (!result.ok) return serviceError(c, result.error);

      // Publish event to Redis (with retry — F061)
      const channelInfo = await messageService.getChannelInfo(channelId);
      if (channelInfo.ok) {
        void publishWithRetry(
          () =>
            publishMessageEvent(channelInfo.value.serverId, {
              type: "message:new",
              channelId,
              message: result.value,
              nonce,
            }),
          { label: "message:new" },
        );
      }

      return c.json({ message: result.value }, 201);
    },
  )

  // ============ Message routes ============

  /**
   * Fetch a single message by ID, including author info.
   * @param {string} param.messageId - Message ID to retrieve
   * @returns {200} { message: MessageWithAuthor }
   * @throws {403} NOT_MEMBER - User is not a member of the message's server
   * @throws {404} MESSAGE_NOT_FOUND
   */
  .get("/messages/:messageId", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");

    const result = await messageService.getMessage(messageId, userId);

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ message: result.value });
  })
  /**
   * Update a message's content and/or GenUI components. Only the original author can edit.
   * @param {string} param.messageId - Message ID to update
   * @param {string} body.content - New message content (1-2000 chars)
   * @param {object[]} [body.components] - Updated GenUI components (read from raw body)
   * @returns {200} { message: MessageWithAuthor }
   * @throws {403} NOT_MEMBER - User is not a member of the message's server
   * @throws {403} NOT_AUTHOR - User is not the message author
   * @throws {403} PERMISSION_DENIED
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} MESSAGE_DELETED - Cannot edit a deleted message
   */
  .patch(
    "/messages/:messageId",
    zValidator("json", updateMessageSchema),
    async (c) => {
      const userId = c.get("userId");
      const messageId = c.req.param("messageId");
      const { content, components, blockUpdates } = c.req.valid("json");

      // Cap blockUpdates length to prevent CPU exhaustion
      if (
        Array.isArray(blockUpdates) &&
        blockUpdates.length > MAX_BLOCK_UPDATES
      ) {
        return c.json(
          { error: `Maximum ${MAX_BLOCK_UPDATES} block updates per request` },
          400,
        );
      }

      const result = await messageService.updateMessage(
        messageId,
        userId,
        content,
        components as ComponentMessage | undefined,
        blockUpdates as
          | Array<{ id: string; [key: string]: unknown }>
          | undefined,
      );

      if (!result.ok) return serviceError(c, result.error);

      // Publish event to Redis (with retry — F061)
      const channelInfo = await messageService.getChannelInfo(
        result.value.channelId,
      );
      if (channelInfo.ok) {
        void publishWithRetry(
          () =>
            publishMessageEvent(channelInfo.value.serverId, {
              type: "message:updated",
              channelId: result.value.channelId,
              message: result.value,
            }),
          { label: "message:updated" },
        );
      }

      return c.json({ message: result.value });
    },
  )
  /**
   * Soft-delete a message. Author can delete own messages; MANAGE_MESSAGES permission required for others.
   * Also fires a background cleanup of any file attachments.
   * @param {string} param.messageId - Message ID to delete
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER - User is not a member of the message's server
   * @throws {403} PERMISSION_DENIED - Lacks MANAGE_MESSAGES permission for others' messages
   * @throws {403} NOT_AUTHOR - Not the author and lacks permission
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} MESSAGE_DELETED - Already deleted
   */
  .delete("/messages/:messageId", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");

    const result = await messageService.deleteMessage(messageId, userId);

    if (!result.ok) return serviceError(c, result.error);

    // Publish event to Redis (with retry — F061)
    void publishWithRetry(
      () =>
        publishMessageEvent(result.value.serverId, {
          type: "message:deleted",
          channelId: result.value.channelId,
          messageId,
        }),
      { label: "message:deleted" },
    );

    // Fire-and-forget: clean up file attachments
    deleteMessageAttachments(messageId);

    return c.json({ success: true });
  })

  // ============ Reaction routes (F012) ============

  /**
   * Add a reaction to a message. Idempotent -- adding the same reaction twice is a no-op.
   * The emoji path parameter is URL-decoded to support Unicode emoji.
   * @param {string} param.messageId - Target message ID
   * @param {string} param.emoji - URL-encoded emoji character or shortcode
   * @returns {201} { reaction: ReactionResult } with reaction details including serverId and channelId
   * @throws {403} NOT_MEMBER - User is not a member of the message's server
   * @throws {403} PERMISSION_DENIED
   * @throws {404} MESSAGE_NOT_FOUND
   * @throws {400} INVALID_EMOJI - Emoji failed validation
   */
  .put("/messages/:messageId/reactions/:emoji", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");
    const emoji = decodeURIComponent(c.req.param("emoji"));

    const result = await reactionService.addReaction(messageId, userId, emoji);

    if (!result.ok) {
      return serviceError(c, result.error);
    }

    // If this replaced an existing reaction, emit removal event first
    if (result.value.replacedEmoji) {
      const removeEvent: ReactionRemovedEvent = {
        type: "reaction:removed",
        channelId: result.value.channelId,
        messageId,
        emoji: result.value.replacedEmoji,
        userId: result.value.userId,
      };
      void publishWithRetry(
        () => publishMessageEvent(result.value.serverId, removeEvent),
        { label: "reaction:removed (replaced)" },
      );
    }

    // Publish reaction:added event to Redis (with retry — F061)
    const addEvent: ReactionAddedEvent = {
      type: "reaction:added",
      channelId: result.value.channelId,
      messageId,
      reaction: {
        emoji: result.value.emoji,
        userId: result.value.userId,
        username: result.value.username,
      },
    };
    void publishWithRetry(
      () => publishMessageEvent(result.value.serverId, addEvent),
      { label: "reaction:added" },
    );

    return c.json({ reaction: result.value }, 201);
  })
  /**
   * Remove a reaction from a message. Removes the caller's reaction by default.
   * Users with MANAGE_MESSAGES permission can remove another user's reaction via the userId query param.
   * @param {string} param.messageId - Target message ID
   * @param {string} param.emoji - URL-encoded emoji character or shortcode
   * @param {string} [query.userId] - Target user ID (for moderators removing others' reactions)
   * @returns {200} { success: true }
   * @throws {403} NOT_MEMBER - User is not a member of the message's server
   * @throws {403} PERMISSION_DENIED - Lacks MANAGE_MESSAGES to remove others' reactions
   * @throws {404} REACTION_NOT_FOUND
   */
  .delete("/messages/:messageId/reactions/:emoji", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");
    const emoji = decodeURIComponent(c.req.param("emoji"));
    const targetUserId = c.req.query("userId"); // For MANAGE_MESSAGES to remove others'

    const result = await reactionService.removeReaction(
      messageId,
      userId,
      emoji,
      targetUserId || undefined,
    );

    if (!result.ok) {
      return serviceError(c, result.error);
    }

    // Publish reaction:removed event to Redis
    const removeEvent: ReactionRemovedEvent = {
      type: "reaction:removed",
      channelId: result.value.channelId,
      messageId,
      emoji: result.value.emoji,
      userId: result.value.userId,
    };
    void publishWithRetry(
      () => publishMessageEvent(result.value.serverId, removeEvent),
      { label: "reaction:removed" },
    );

    return c.json({ success: true });
  })
  /**
   * Get all reactions for a message, grouped by emoji with user lists and counts.
   * Includes a hasReacted flag indicating whether the calling user has reacted with each emoji.
   * @param {string} param.messageId - Target message ID
   * @returns {200} { reactions: ReactionSummary[] } - Array of { emoji, count, userIds, hasReacted }
   * @throws {403} NOT_MEMBER - User is not a member of the message's server
   * @throws {404} MESSAGE_NOT_FOUND
   */
  .get("/messages/:messageId/reactions", async (c) => {
    const userId = c.get("userId");
    const messageId = c.req.param("messageId");

    const result = await reactionService.getMessageReactions(messageId, userId);

    if (!result.ok) {
      return serviceError(c, result.error);
    }

    return c.json({ reactions: result.value });
  });

export { messageRoutes };
