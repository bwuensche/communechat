// Invite API routes

import { Hono } from "hono";
import { joinServerViaInvite, getInviteDetails } from "../servers/service";
import { authMiddleware } from "../../platform/auth-middleware";
import { addUserToServer } from "../../ws/connection-manager";

const inviteRoutes = new Hono()
  /**
   * Get invite details for preview. No authentication required. Returns
   * server name, icon, description, and member count for the invite landing page.
   * @param {string} code - Invite code (path parameter)
   * @returns {200} { server: { id, name, iconUrl, description, memberCount }, invite: { code, expiresAt } }
   * @throws {404} INVITE_NOT_FOUND - Invalid invite code
   * @throws {400} INVITE_EXPIRED - Invite has passed its expiration date
   * @throws {400} INVITE_EXHAUSTED - Invite has reached its maximum use count
   */
  .get("/:code", async (c) => {
    const code = c.req.param("code");

    const result = await getInviteDetails(code);

    if (!result.ok) {
      const { code: errorCode, message } = result.error;
      const status =
        errorCode === "INVITE_NOT_FOUND"
          ? 404
          : errorCode === "INVITE_EXPIRED" || errorCode === "INVITE_EXHAUSTED"
            ? 400
            : 500;
      return c.json({ code: errorCode, message }, status);
    }

    return c.json(result.value);
  })

  /**
   * Join a server using an invite code. Requires authentication. Validates
   * the invite (not expired, not exhausted), adds the user as a member,
   * increments the invite use count, seeds permission projections, and
   * subscribes the user's active WebSocket connections to the new server.
   * @param {string} code - Invite code (path parameter)
   * @returns {200} { server: Server, member: Member }
   * @throws {404} INVITE_NOT_FOUND - Invalid invite code
   * @throws {409} ALREADY_MEMBER - User is already a member of this server
   * @throws {400} INVITE_EXPIRED | INVITE_EXHAUSTED - Invite no longer valid
   */
  .post("/:code/join", authMiddleware, async (c) => {
    const userId = c.get("userId");
    const code = c.req.param("code");

    const result = await joinServerViaInvite(code, userId);

    if (!result.ok) {
      const { code: errorCode, message } = result.error;
      const status =
        errorCode === "INVITE_NOT_FOUND"
          ? 404
          : errorCode === "ALREADY_MEMBER"
            ? 409
            : 400;
      return c.json({ code: errorCode, message }, status);
    }

    // If the user is currently connected via WebSocket, add live subscription
    // for the newly joined server so real-time events arrive without reload.
    addUserToServer(userId, result.value.server.id).catch((err) => {
      console.error(
        "Failed to add WebSocket server subscription after join:",
        err,
      );
    });

    return c.json(result.value);
  });

export { inviteRoutes };
