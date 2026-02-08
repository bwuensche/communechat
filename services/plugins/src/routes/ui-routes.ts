// UI Routes for F021f - Plugin commands and panels

import { Hono } from "hono";
import { db, pluginCommands, installedPlugins } from "@commune/db";
import { eq, and } from "drizzle-orm";
import { getIsolateManager } from "../lib/sandbox/isolate-manager";

export const uiRoutes = new Hono();

/**
 * GET /ui/commands/:serverId
 * Get all registered commands for a server (reads from DB for durability)
 */
uiRoutes.get("/commands/:serverId", async (c) => {
  const { serverId } = c.req.param();

  const rows = await db
    .select({
      name: pluginCommands.name,
      description: pluginCommands.description,
      options: pluginCommands.options,
      installedPluginId: pluginCommands.installedPluginId,
      pluginId: installedPlugins.pluginId,
    })
    .from(pluginCommands)
    .innerJoin(
      installedPlugins,
      eq(pluginCommands.installedPluginId, installedPlugins.id),
    )
    .where(eq(pluginCommands.serverId, serverId));

  return c.json({
    ok: true,
    data: {
      serverId,
      commands: rows.map((row) => ({
        name: row.name,
        description: row.description,
        options: row.options || [],
        pluginId: row.pluginId,
        installedPluginId: row.installedPluginId,
      })),
    },
  });
});

/**
 * GET /ui/panels/:serverId
 * Get all registered panels for a server
 */
uiRoutes.get("/panels/:serverId", (c) => {
  const { serverId } = c.req.param();
  const manager = getIsolateManager();
  const panels = manager.getPanelsForServer(serverId);

  return c.json({
    ok: true,
    data: {
      serverId,
      panels: panels.map((panel) => ({
        id: panel.id,
        title: panel.title,
        icon: panel.icon,
        position: panel.position,
        pluginId: panel.pluginId,
        installedPluginId: panel.installedPluginId,
      })),
    },
  });
});

/**
 * GET /ui/commands/:installedPluginId/:commandName
 * Get details of a specific command (reads from DB for durability)
 */
uiRoutes.get("/commands/:installedPluginId/:commandName", async (c) => {
  const { installedPluginId, commandName } = c.req.param();

  const rows = await db
    .select({
      name: pluginCommands.name,
      description: pluginCommands.description,
      options: pluginCommands.options,
    })
    .from(pluginCommands)
    .where(
      and(
        eq(pluginCommands.installedPluginId, installedPluginId),
        eq(pluginCommands.name, commandName),
      ),
    )
    .limit(1);

  if (rows.length === 0) {
    return c.json(
      {
        ok: false,
        error: {
          code: "NOT_FOUND",
          message: `Command '${commandName}' not found`,
        },
      },
      404,
    );
  }

  const command = rows[0];
  return c.json({
    ok: true,
    data: {
      installedPluginId,
      command: {
        name: command.name,
        description: command.description,
        options: command.options || [],
      },
    },
  });
});

/**
 * POST /ui/commands/:installedPluginId/:commandName/execute
 * Execute a command with arguments
 */
uiRoutes.post(
  "/commands/:installedPluginId/:commandName/execute",
  async (c) => {
    const { installedPluginId, commandName } = c.req.param();
    const body = await c.req
      .json<{ args: Record<string, unknown> }>()
      .catch(() => ({ args: {} }));

    const manager = getIsolateManager();
    const result = await manager.executeCommand(
      installedPluginId,
      commandName,
      body.args || {},
    );

    if (!result.ok) {
      const status = result.error?.code === "NOT_FOUND" ? 404 : 500;
      return c.json(
        {
          ok: false,
          error: result.error,
        },
        status,
      );
    }

    return c.json({
      ok: true,
      data: {
        commandName,
        result: result.data,
        executionTimeMs: result.executionTimeMs,
      },
    });
  },
);

/**
 * GET /ui/panels/:installedPluginId/:panelId
 * Get details of a specific panel
 */
uiRoutes.get("/panels/:installedPluginId/:panelId", (c) => {
  const { installedPluginId, panelId } = c.req.param();
  const manager = getIsolateManager();
  const panels = manager.getPanels(installedPluginId);
  const panel = panels.find((p) => p.id === panelId);

  if (!panel) {
    return c.json(
      {
        ok: false,
        error: { code: "NOT_FOUND", message: `Panel '${panelId}' not found` },
      },
      404,
    );
  }

  return c.json({
    ok: true,
    data: {
      installedPluginId,
      panel: {
        id: panel.id,
        title: panel.title,
        icon: panel.icon,
        position: panel.position,
      },
    },
  });
});

/**
 * POST /ui/panels/:installedPluginId/:panelId/render
 * Render a panel and return HTML content
 */
uiRoutes.post("/panels/:installedPluginId/:panelId/render", async (c) => {
  const { installedPluginId, panelId } = c.req.param();

  const manager = getIsolateManager();
  const result = await manager.renderPanel(installedPluginId, panelId);

  if (!result.ok) {
    const status = result.error?.code === "NOT_FOUND" ? 404 : 500;
    return c.json(
      {
        ok: false,
        error: result.error,
      },
      status,
    );
  }

  return c.json({
    ok: true,
    data: {
      panelId,
      html: result.data,
      executionTimeMs: result.executionTimeMs,
    },
  });
});
