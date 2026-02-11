// Plugin UI API routes (F021f)
// Gateway routes that proxy to Plugin Service for commands and panels

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

import * as pluginUIClient from "../lib/plugin-ui-client";
import { authMiddleware } from "../middleware/auth-middleware";
import { checkServerMembership } from "../services/server-service";

const pluginUIRoutes = new Hono();

// Validation schemas
const executeCommandSchema = z.object({
  args: z.record(z.unknown()).optional().default({}),
});

const panelActionSchema = z.object({
  action: z.string().min(1).max(100),
  data: z.record(z.string()).optional().default({}),
});

// ============ Protected routes (auth required) ============

// GET /api/v1/servers/:serverId/plugins/commands - Get all commands for a server
pluginUIRoutes.get(
  "/servers/:serverId/plugins/commands",
  authMiddleware,
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    // Check server membership
    const memberCheck = await checkServerMembership(userId, serverId);
    if (!memberCheck.ok) {
      return c.json(
        { code: "NOT_MEMBER", message: "You are not a member of this server" },
        403,
      );
    }

    const result = await pluginUIClient.getServerCommands(serverId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, 500);
    }

    return c.json(result.data);
  },
);

// GET /api/v1/servers/:serverId/plugins/panels - Get all panels for a server
pluginUIRoutes.get(
  "/servers/:serverId/plugins/panels",
  authMiddleware,
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    // Check server membership
    const memberCheck = await checkServerMembership(userId, serverId);
    if (!memberCheck.ok) {
      return c.json(
        { code: "NOT_MEMBER", message: "You are not a member of this server" },
        403,
      );
    }

    const result = await pluginUIClient.getServerPanels(serverId);

    if (!result.ok) {
      const { code, message } = result.error;
      return c.json({ code, message }, 500);
    }

    return c.json(result.data);
  },
);

// POST /api/v1/servers/:serverId/plugins/commands/:commandName/execute - Execute a command
pluginUIRoutes.post(
  "/servers/:serverId/plugins/commands/:commandName/execute",
  authMiddleware,
  zValidator("json", executeCommandSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const commandName = c.req.param("commandName");
    const { args } = c.req.valid("json");

    // Check server membership
    const memberCheck = await checkServerMembership(userId, serverId);
    if (!memberCheck.ok) {
      return c.json(
        { code: "NOT_MEMBER", message: "You are not a member of this server" },
        403,
      );
    }

    // First get commands to find the installedPluginId
    const commandsResult = await pluginUIClient.getServerCommands(serverId);
    if (!commandsResult.ok) {
      return c.json(commandsResult.error, 500);
    }

    const command = commandsResult.data.commands.find(
      (cmd) => cmd.name === commandName,
    );
    if (!command) {
      return c.json(
        {
          code: "COMMAND_NOT_FOUND",
          message: `Command '${commandName}' not found`,
        },
        404,
      );
    }

    // Execute the command
    const result = await pluginUIClient.executeCommand(
      command.installedPluginId,
      commandName,
      args,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_FOUND" ? 404 : 500;
      return c.json({ code, message }, status);
    }

    return c.json({
      commandName,
      pluginId: command.pluginId,
      result: result.data.result,
      executionTimeMs: result.data.executionTimeMs,
    });
  },
);

// POST /api/v1/servers/:serverId/plugins/panels/:panelId/action - Execute a panel action
pluginUIRoutes.post(
  "/servers/:serverId/plugins/panels/:panelId/action",
  authMiddleware,
  zValidator("json", panelActionSchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const panelId = c.req.param("panelId");
    const { action, data } = c.req.valid("json");

    // Check server membership
    const memberCheck = await checkServerMembership(userId, serverId);
    if (!memberCheck.ok) {
      return c.json(
        { code: "NOT_MEMBER", message: "You are not a member of this server" },
        403,
      );
    }

    // Find the installedPluginId for this panel
    const panelsResult = await pluginUIClient.getServerPanels(serverId);
    if (!panelsResult.ok) {
      return c.json(panelsResult.error, 500);
    }

    const panel = panelsResult.data.panels.find((p) => p.id === panelId);
    if (!panel) {
      return c.json(
        { code: "PANEL_NOT_FOUND", message: `Panel '${panelId}' not found` },
        404,
      );
    }

    // Execute the action
    const result = await pluginUIClient.panelAction(
      panel.installedPluginId,
      panelId,
      action,
      data,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_FOUND" ? 404 : 500;
      return c.json({ code, message }, status);
    }

    return c.json({
      panelId,
      pluginId: panel.pluginId,
      html: result.data.html,
      executionTimeMs: result.data.executionTimeMs,
    });
  },
);

// POST /api/v1/servers/:serverId/plugins/panels/:panelId/show - Broadcast a panel to all users
pluginUIRoutes.post(
  "/servers/:serverId/plugins/panels/:panelId/show",
  authMiddleware,
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const panelId = c.req.param("panelId");

    // Check server membership
    const memberCheck = await checkServerMembership(userId, serverId);
    if (!memberCheck.ok) {
      return c.json(
        { code: "NOT_MEMBER", message: "You are not a member of this server" },
        403,
      );
    }

    // Parse optional data from request body
    const body = await c.req
      .json<{ data?: Record<string, unknown> }>()
      .catch(() => ({}));

    // Validate data is a plain object if provided
    if (body.data !== undefined) {
      if (
        typeof body.data !== "object" ||
        body.data === null ||
        Array.isArray(body.data)
      ) {
        return c.json(
          { code: "INVALID_INPUT", message: "data must be an object" },
          400,
        );
      }
    }

    // Find the installedPluginId for this panel
    const panelsResult = await pluginUIClient.getServerPanels(serverId);
    if (!panelsResult.ok) {
      return c.json(panelsResult.error, 500);
    }

    const panel = panelsResult.data.panels.find((p) => p.id === panelId);
    if (!panel) {
      return c.json(
        { code: "PANEL_NOT_FOUND", message: `Panel '${panelId}' not found` },
        404,
      );
    }

    // Broadcast the panel
    const result = await pluginUIClient.showPanel(
      panel.installedPluginId,
      panelId,
      body.data,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status =
        code === "NOT_FOUND" ? 404 : code === "RATE_LIMITED" ? 429 : 500;
      return c.json({ code, message }, status);
    }

    return c.json({
      panelId,
      pluginId: panel.pluginId,
      broadcast: true,
    });
  },
);

// POST /api/v1/servers/:serverId/plugins/panels/:panelId/render - Render a panel
pluginUIRoutes.post(
  "/servers/:serverId/plugins/panels/:panelId/render",
  authMiddleware,
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");
    const panelId = c.req.param("panelId");

    // Check server membership
    const memberCheck = await checkServerMembership(userId, serverId);
    if (!memberCheck.ok) {
      return c.json(
        { code: "NOT_MEMBER", message: "You are not a member of this server" },
        403,
      );
    }

    // Parse optional data from request body
    const body = await c.req
      .json<{ data?: Record<string, unknown> }>()
      .catch(() => ({}));

    // First get panels to find the installedPluginId
    const panelsResult = await pluginUIClient.getServerPanels(serverId);
    if (!panelsResult.ok) {
      return c.json(panelsResult.error, 500);
    }

    const panel = panelsResult.data.panels.find((p) => p.id === panelId);
    if (!panel) {
      return c.json(
        { code: "PANEL_NOT_FOUND", message: `Panel '${panelId}' not found` },
        404,
      );
    }

    // Render the panel
    const result = await pluginUIClient.renderPanel(
      panel.installedPluginId,
      panelId,
      body.data,
    );

    if (!result.ok) {
      const { code, message } = result.error;
      const status = code === "NOT_FOUND" ? 404 : 500;
      return c.json({ code, message }, status);
    }

    return c.json({
      panelId,
      pluginId: panel.pluginId,
      title: panel.title,
      position: panel.position,
      html: result.data.html,
      executionTimeMs: result.data.executionTimeMs,
    });
  },
);

export { pluginUIRoutes };
