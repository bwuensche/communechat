// Invite API routes

import { Hono } from "hono";
import {
  joinServerViaInvite,
  getInviteDetails,
} from "../services/server-service";
import { authMiddleware } from "../middleware/auth-middleware";
import { addUserToServer } from "../ws/connection-manager";

const inviteRoutes = new Hono();

// GET /api/v1/invites/:code - Get invite details (no auth required)
inviteRoutes.get("/:code", async (c) => {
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
});

// POST /api/v1/invites/:code/join - Join server via invite
inviteRoutes.post("/:code/join", authMiddleware, async (c) => {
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
