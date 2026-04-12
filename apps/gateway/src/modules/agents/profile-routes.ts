import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware, requireScope } from "../../platform/auth-middleware";
import {
  createAgent,
  listAgents,
  getAgent,
  updateAgent,
  deleteAgent,
  getAgentServerSettings,
  updateAgentServerSettings,
  transferOwnership,
} from "./profile-service";
import { checkMembership } from "../../platform/permissions";
import { serviceError } from "../../platform/route-helpers";

const createAgentSchema = z.object({
  username: z
    .string()
    .min(2)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/, "Username must be alphanumeric with _ or -"),
  displayName: z.string().max(64).optional(),
  description: z.string().max(500).optional(),
  capabilities: z.array(z.string().max(100)).max(20).optional(),
  ownerId: z.string().uuid(),
});

const updateAgentSchema = z.object({
  displayName: z.string().max(64).optional(),
  description: z.string().max(500).optional(),
  capabilities: z.array(z.string().max(100)).max(20).optional(),
});

const updateSettingsSchema = z.object({
  agentsEnabled: z.boolean().optional(),
  maxAgentsPerUser: z.number().int().min(0).max(50).optional(),
});

const transferOwnershipSchema = z.object({
  newOwnerId: z.string().uuid(),
});

export const agentProfileRoutes = new Hono()
  .use("/servers/*/agents", authMiddleware)
  .use("/servers/*/agents/*", authMiddleware)
  .use("/servers/*/settings/agents", authMiddleware)
  .use("/agents/*", authMiddleware)

  .post(
    "/servers/:serverId/agents",
    requireScope("agents:manage"),
    zValidator("json", createAgentSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const body = c.req.valid("json");

      const result = await createAgent(
        serverId,
        requesterId,
        body.ownerId,
        body,
      );

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value, 201);
    },
  )

  .get("/servers/:serverId/agents", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    const memberCheck = await checkMembership(userId, serverId);
    if (!memberCheck.ok) return serviceError(c, memberCheck.error);

    const result = await listAgents(serverId);

    if (!result.ok) return serviceError(c, result.error);
    return c.json(result.value);
  })

  .get("/agents/:userId", async (c) => {
    const userId = c.req.param("userId");

    const result = await getAgent(userId);

    if (!result.ok) return serviceError(c, result.error);
    return c.json(result.value);
  })

  .patch(
    "/servers/:serverId/agents/:userId",
    requireScope("agents:manage"),
    zValidator("json", updateAgentSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const userId = c.req.param("userId");
      const body = c.req.valid("json");

      const result = await updateAgent(userId, serverId, requesterId, body);

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  )

  .delete(
    "/servers/:serverId/agents/:userId",
    requireScope("agents:manage"),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId")!;
      const userId = c.req.param("userId")!;

      const result = await deleteAgent(userId, serverId, requesterId);

      if (!result.ok) return serviceError(c, result.error);
      return c.json({ ok: true });
    },
  )

  .post(
    "/servers/:serverId/agents/:userId/transfer",
    requireScope("agents:manage"),
    zValidator("json", transferOwnershipSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const userId = c.req.param("userId");
      const { newOwnerId } = c.req.valid("json");

      const result = await transferOwnership(
        userId,
        serverId,
        requesterId,
        newOwnerId,
      );

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  )

  .get("/servers/:serverId/settings/agents", async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    const memberCheck = await checkMembership(userId, serverId);
    if (!memberCheck.ok) return serviceError(c, memberCheck.error);

    const result = await getAgentServerSettings(serverId);

    if (!result.ok) return serviceError(c, result.error);
    return c.json(result.value);
  })

  .patch(
    "/servers/:serverId/settings/agents",
    requireScope("agents:manage"),
    zValidator("json", updateSettingsSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const body = c.req.valid("json");

      const result = await updateAgentServerSettings(
        serverId,
        requesterId,
        body,
      );

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  );
