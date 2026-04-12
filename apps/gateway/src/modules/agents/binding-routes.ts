import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware, requireScope } from "../../platform/auth-middleware";
import {
  createBinding,
  listBindings,
  updateBinding,
  deleteBinding,
} from "./binding-service";
import { serviceError } from "../../platform/route-helpers";

const createBindingSchema = z.object({
  agentId: z.string().uuid(),
  targetType: z.enum(["channel", "thread", "dm"]),
  targetId: z.string().uuid(),
  priority: z.number().int().min(0).max(100).optional(),
  enabled: z.boolean().optional(),
  requireMentionOverride: z.boolean().nullable().optional(),
});

const updateBindingSchema = z.object({
  priority: z.number().int().min(0).max(100).optional(),
  enabled: z.boolean().optional(),
  requireMentionOverride: z.boolean().nullable().optional(),
});

const listBindingsQuery = z.object({
  agentId: z.string().uuid().optional(),
  targetType: z.enum(["channel", "thread", "dm"]).optional(),
  targetId: z.string().uuid().optional(),
});

export const agentBindingRoutes = new Hono()
  .use("/servers/*/agent-bindings", authMiddleware)
  .use("/servers/*/agent-bindings/*", authMiddleware)

  .post(
    "/servers/:serverId/agent-bindings",
    requireScope("agents:manage"),
    zValidator("json", createBindingSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const body = c.req.valid("json");

      const result = await createBinding(serverId, requesterId, body);

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value, 201);
    },
  )

  .get(
    "/servers/:serverId/agent-bindings",
    zValidator("query", listBindingsQuery),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const query = c.req.valid("query");

      const result = await listBindings(serverId, requesterId, query);

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  )

  .patch(
    "/servers/:serverId/agent-bindings/:bindingId",
    requireScope("agents:manage"),
    zValidator("json", updateBindingSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const bindingId = c.req.param("bindingId");
      const body = c.req.valid("json");

      const result = await updateBinding(
        bindingId,
        serverId,
        requesterId,
        body,
      );

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  )

  .delete(
    "/servers/:serverId/agent-bindings/:bindingId",
    requireScope("agents:manage"),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId")!;
      const bindingId = c.req.param("bindingId")!;

      const result = await deleteBinding(bindingId, serverId, requesterId);

      if (!result.ok) return serviceError(c, result.error);
      return c.json({ ok: true });
    },
  );
