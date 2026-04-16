// Invite API routes

import { Hono } from "hono";
import { joinServerViaInvite, getInviteDetails } from "../servers/service";
import { authMiddleware } from "../../platform/auth-middleware";
import { addUserToServer } from "../../ws/connection-manager";
import { serviceError } from "../../platform/route-helpers";
import { markPublic } from "../../platform/auth-gate";
import { getClientIp } from "@commune/gateway-shared";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "invites"]);

const inviteRoutes = new Hono()
  // Auth required for join routes
  .use("/:code/join", authMiddleware)

  /**
   * Get invite details for preview. No authentication required. Returns
   * server name, icon, description, and member count for the invite landing page.
   * @param {string} code - Invite code (path parameter)
   * @returns {200} { server: { id, name, iconUrl, description, memberCount }, invite: { code, expiresAt } }
   * @throws {404} INVITE_NOT_FOUND - Invalid invite code
   * @throws {400} INVITE_EXPIRED - Invite has passed its expiration date
   * @throws {400} INVITE_EXHAUSTED - Invite has reached its maximum use count
   */
  .get("/:code", markPublic(), async (c) => {
    // RL-003: unauthenticated endpoint — enumeration vector. Key on client
    // IP. When getClientIp returns null (missing proxy headers in a
    // misconfigured prod deployment) collapse every request into a shared
    // "anonymous" bucket instead of bypassing — fail-closed.
    const ip = getClientIp(c) ?? "anonymous";
    const rl = await checkRateLimitGeneric(
      `invite-lookup:${ip}`,
      "inviteLookup",
      RATE_LIMITS.inviteLookup,
    );
    if (!rl.allowed) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: `Too many invite lookups. Try again in ${rl.resetIn} seconds.`,
        },
        429,
      );
    }

    const code = c.req.param("code")!;

    const result = await getInviteDetails(code);

    if (!result.ok) return serviceError(c, result.error);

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
  .post("/:code/join", async (c) => {
    const userId = c.get("userId");
    const code = c.req.param("code");

    const result = await joinServerViaInvite(code, userId);

    if (!result.ok) return serviceError(c, result.error);

    // If the user is currently connected via WebSocket, add live subscription
    // for the newly joined server so real-time events arrive without reload.
    addUserToServer(userId, result.value.server.id).catch((error) => {
      log.error("Failed to add WebSocket server subscription after join", {
        error,
      });
    });

    return c.json(result.value);
  });

export { inviteRoutes };
