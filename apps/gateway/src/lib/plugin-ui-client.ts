// HTTP client for Plugin UI operations (F021f)
// Gateway uses this to proxy UI-related requests to the Plugin Service

const PLUGIN_SERVICE_URL =
  process.env.PLUGIN_SERVICE_URL || "http://localhost:3003";

// Discriminated union for service results
export type PluginUIResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };

// Command types
export interface PluginCommandOption {
  name: string;
  description: string;
  type: "string" | "number" | "boolean" | "user" | "channel";
  required: boolean;
}

export interface PluginCommand {
  name: string;
  description: string;
  options: PluginCommandOption[];
  pluginId: string;
  installedPluginId: string;
}

// Panel types
export interface PluginPanel {
  id: string;
  title: string;
  icon: string;
  position: "sidebar" | "modal" | "channel-header";
  pluginId: string;
  installedPluginId: string;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeout = 5000,
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(id);
    return response;
  } catch (error) {
    clearTimeout(id);
    throw error;
  }
}

async function handleFetchError<T>(error: unknown): Promise<PluginUIResult<T>> {
  console.error("Plugin UI service error:", error);
  return {
    ok: false,
    error: {
      code: "SERVICE_UNAVAILABLE",
      message: "Plugin service is temporarily unavailable",
    },
  };
}

// ============ Command Operations ============

/**
 * Get all commands registered for a server
 */
export async function getServerCommands(
  serverId: string,
): Promise<PluginUIResult<{ serverId: string; commands: PluginCommand[] }>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/ui/commands/${serverId}`,
      { method: "GET" },
    );
    return (await response.json()) as PluginUIResult<{
      serverId: string;
      commands: PluginCommand[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Execute a command
 */
export async function executeCommand(
  installedPluginId: string,
  commandName: string,
  args: Record<string, unknown>,
): Promise<
  PluginUIResult<{
    commandName: string;
    result: unknown;
    executionTimeMs: number;
  }>
> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/ui/commands/${installedPluginId}/${commandName}/execute`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ args }),
      },
      10000, // 10 second timeout for command execution
    );
    return (await response.json()) as PluginUIResult<{
      commandName: string;
      result: unknown;
      executionTimeMs: number;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

// ============ Panel Operations ============

/**
 * Get all panels registered for a server
 */
export async function getServerPanels(
  serverId: string,
): Promise<PluginUIResult<{ serverId: string; panels: PluginPanel[] }>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/ui/panels/${serverId}`,
      { method: "GET" },
    );
    return (await response.json()) as PluginUIResult<{
      serverId: string;
      panels: PluginPanel[];
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Execute a panel action and get updated HTML content
 */
export async function panelAction(
  installedPluginId: string,
  panelId: string,
  action: string,
  data: Record<string, string>,
): Promise<
  PluginUIResult<{ panelId: string; html: string; executionTimeMs: number }>
> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/ui/panels/${installedPluginId}/${panelId}/action`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, data }),
      },
      10000, // 10 second timeout for action execution
    );
    return (await response.json()) as PluginUIResult<{
      panelId: string;
      html: string;
      executionTimeMs: number;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Broadcast a show_panel event for a panel
 */
export async function showPanel(
  installedPluginId: string,
  panelId: string,
  data?: Record<string, unknown>,
): Promise<PluginUIResult<{ panelId: string; broadcast: boolean }>> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/ui/panels/${installedPluginId}/${panelId}/show`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data ? { data } : {}),
      },
      10000, // 10 second timeout
    );
    return (await response.json()) as PluginUIResult<{
      panelId: string;
      broadcast: boolean;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}

/**
 * Render a panel and get its HTML content
 */
export async function renderPanel(
  installedPluginId: string,
  panelId: string,
  data?: Record<string, unknown>,
): Promise<
  PluginUIResult<{ panelId: string; html: string; executionTimeMs: number }>
> {
  try {
    const response = await fetchWithTimeout(
      `${PLUGIN_SERVICE_URL}/ui/panels/${installedPluginId}/${panelId}/render`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data ? { data } : {}),
      },
      10000, // 10 second timeout for panel rendering
    );
    return (await response.json()) as PluginUIResult<{
      panelId: string;
      html: string;
      executionTimeMs: number;
    }>;
  } catch (error) {
    return handleFetchError(error);
  }
}
