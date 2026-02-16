// Plugin store (F021f + F021g) - Manages plugin commands, panels, and installed plugins

import { create } from "zustand";
import type {
  PluginCategory,
  PluginPermissionKey,
  PluginStorageUpdatedEvent,
  PluginShowPanelEvent,
} from "@commune/types";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";
import { useWebSocketStore } from "./websocket";

const API_BASE = "/api/v1";

// Track when panelAction last completed per panel to avoid double-render
// from WS storage:updated events that fire as a side-effect of the action
const lastPanelActionTime = new Map<string, number>();
const PANEL_ACTION_COOLDOWN_MS = 2000;

// Installed plugin with details (serialized for frontend)
export interface InstalledPluginWithDetails {
  id: string;
  pluginId: string;
  serverId: string;
  enabled: boolean;
  config: Record<string, unknown>;
  installedBy: string;
  installedAt: string;
  updatedAt: string;
  plugin: {
    id: string;
    name: string;
    description: string;
    version: string;
    author: string;
    iconUrl: string | null;
    permissions: PluginPermissionKey[];
    category: PluginCategory;
    downloadCount: number;
  };
  installedByUser?: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

// Command option type
export interface PluginCommandOption {
  name: string;
  description: string;
  type: "string" | "number" | "boolean" | "user" | "channel";
  required: boolean;
}

// Plugin command
export interface PluginCommand {
  name: string;
  description: string;
  options: PluginCommandOption[];
  pluginId: string;
  installedPluginId: string;
}

// Plugin panel
export interface PluginPanel {
  id: string;
  title: string;
  icon: string;
  position: "sidebar" | "modal" | "channel-header";
  pluginId: string;
  installedPluginId: string;
}

// Command execution result
export interface CommandExecutionResult {
  commandName: string;
  pluginId: string;
  result: unknown;
  executionTimeMs: number;
}

// Panel render result
export interface PanelRenderResult {
  panelId: string;
  pluginId: string;
  title: string;
  position: string;
  html: string;
  executionTimeMs: number;
}

interface PluginsState {
  // Commands per server (serverId -> commands)
  commands: Map<string, PluginCommand[]>;
  commandsLoading: Map<string, boolean>;

  // Panels per server (serverId -> panels)
  panels: Map<string, PluginPanel[]>;
  panelsLoading: Map<string, boolean>;

  // Panel visibility state (panelId -> visible)
  panelVisibility: Map<string, boolean>;

  // Panel content cache (panelId -> html)
  panelContent: Map<string, string>;
  panelContentLoading: Map<string, boolean>;

  // Data passed via showPanel() for render calls
  showPanelData: Map<string, Record<string, unknown>>;

  // Active modal panel
  activeModalPanelId: string | null;

  // Active channel-header dropdown panel
  activeChannelHeaderPanelId: string | null;

  // Command execution state
  executingCommand: boolean;
  lastCommandResult: CommandExecutionResult | null;
  lastCommandError: string | null;

  // F021g: Installed plugins per server (serverId -> plugins)
  installedPlugins: Map<string, InstalledPluginWithDetails[]>;
  installedPluginsLoading: Map<string, boolean>;
  installedPluginsError: Map<string, string | null>;
  updatingPluginId: string | null;

  // Actions
  fetchCommands: (serverId: string) => Promise<void>;
  fetchPanels: (serverId: string) => Promise<void>;
  executeCommand: (
    serverId: string,
    commandName: string,
    args: Record<string, unknown>,
  ) => Promise<CommandExecutionResult | null>;
  renderPanel: (
    serverId: string,
    panelId: string,
    data?: Record<string, unknown>,
  ) => Promise<string | null>;
  panelAction: (
    serverId: string,
    panelId: string,
    action: string,
    data: Record<string, string>,
  ) => Promise<string | null>;

  // Panel visibility
  toggleSidebarPanel: (panelId: string) => void;
  openModalPanel: (panelId: string) => void;
  closeModalPanel: () => void;
  toggleChannelHeaderPanel: (panelId: string) => void;
  closeChannelHeaderPanel: () => void;

  // F021g: Installed plugins actions
  fetchInstalledPlugins: (serverId: string) => Promise<void>;
  togglePluginEnabled: (
    serverId: string,
    pluginId: string,
    enabled: boolean,
  ) => Promise<void>;
  updatePluginConfig: (
    serverId: string,
    pluginId: string,
    config: Record<string, unknown>,
  ) => Promise<void>;
  uninstallPlugin: (serverId: string, pluginId: string) => Promise<void>;
  clearInstalledPluginsError: (serverId: string) => void;

  // Helpers
  getCommands: (serverId: string) => PluginCommand[];
  getPanels: (serverId: string) => PluginPanel[];
  getSidebarPanels: (serverId: string) => PluginPanel[];
  getModalPanels: (serverId: string) => PluginPanel[];
  getChannelHeaderPanels: (serverId: string) => PluginPanel[];
  isPanelVisible: (panelId: string) => boolean;
  getPanelContent: (panelId: string) => string | null;

  // F021g: Installed plugins helpers
  getInstalledPlugins: (serverId: string) => InstalledPluginWithDetails[];
  getInstalledPlugin: (
    serverId: string,
    pluginId: string,
  ) => InstalledPluginWithDetails | undefined;
  isInstalledPluginsLoading: (serverId: string) => boolean;
  getInstalledPluginsError: (serverId: string) => string | null;

  // Reset state for server change
  resetForServer: (serverId: string) => void;
}

export const usePluginsStore = create<PluginsState>((set, get) => ({
  commands: new Map(),
  commandsLoading: new Map(),
  panels: new Map(),
  panelsLoading: new Map(),
  panelVisibility: new Map(),
  panelContent: new Map(),
  panelContentLoading: new Map(),
  showPanelData: new Map(),
  activeModalPanelId: null,
  activeChannelHeaderPanelId: null,
  executingCommand: false,
  lastCommandResult: null,
  lastCommandError: null,

  // F021g: Installed plugins state
  installedPlugins: new Map(),
  installedPluginsLoading: new Map(),
  installedPluginsError: new Map(),
  updatingPluginId: null,

  fetchCommands: async (serverId: string) => {
    // Set loading state
    set((state) => {
      const commandsLoading = new Map(state.commandsLoading);
      commandsLoading.set(serverId, true);
      return { commandsLoading };
    });

    try {
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/commands`,
        {
          credentials: "include",
        },
      );

      if (!response.ok) {
        throw new Error("Failed to fetch commands");
      }

      const data = await response.json();

      set((state) => {
        const commands = new Map(state.commands);
        const commandsLoading = new Map(state.commandsLoading);
        commands.set(serverId, data.commands || []);
        commandsLoading.set(serverId, false);
        return { commands, commandsLoading };
      });
    } catch (error) {
      console.error("Failed to fetch plugin commands:", error);
      set((state) => {
        const commandsLoading = new Map(state.commandsLoading);
        commandsLoading.set(serverId, false);
        return { commandsLoading };
      });
    }
  },

  fetchPanels: async (serverId: string) => {
    // Set loading state
    set((state) => {
      const panelsLoading = new Map(state.panelsLoading);
      panelsLoading.set(serverId, true);
      return { panelsLoading };
    });

    try {
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/panels`,
        {
          credentials: "include",
        },
      );

      if (!response.ok) {
        throw new Error("Failed to fetch panels");
      }

      const data = await response.json();

      set((state) => {
        const panels = new Map(state.panels);
        const panelsLoading = new Map(state.panelsLoading);
        panels.set(serverId, data.panels || []);
        panelsLoading.set(serverId, false);
        return { panels, panelsLoading };
      });
    } catch (error) {
      console.error("Failed to fetch plugin panels:", error);
      set((state) => {
        const panelsLoading = new Map(state.panelsLoading);
        panelsLoading.set(serverId, false);
        return { panelsLoading };
      });
    }
  },

  executeCommand: async (
    serverId: string,
    commandName: string,
    args: Record<string, unknown>,
  ) => {
    set({ executingCommand: true, lastCommandError: null });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/commands/${commandName}/execute`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          body: JSON.stringify({ args }),
        },
      );

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Command execution failed");
      }

      const result: CommandExecutionResult = await response.json();

      set({
        executingCommand: false,
        lastCommandResult: result,
        lastCommandError: null,
      });

      return result;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Command execution failed";
      console.error("Command execution error:", error);
      set({
        executingCommand: false,
        lastCommandResult: null,
        lastCommandError: errorMessage,
      });
      return null;
    }
  },

  renderPanel: async (
    serverId: string,
    panelId: string,
    data?: Record<string, unknown>,
  ) => {
    // Set loading state
    set((state) => {
      const panelContentLoading = new Map(state.panelContentLoading);
      panelContentLoading.set(panelId, true);
      return { panelContentLoading };
    });

    try {
      const csrfToken = getCsrfToken();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (csrfToken) {
        headers[CSRF_HEADER_NAME] = csrfToken;
      }
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/panels/${panelId}/render`,
        {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify(data ? { data } : {}),
        },
      );

      if (!response.ok) {
        throw new Error("Failed to render panel");
      }

      const result: PanelRenderResult = await response.json();

      set((state) => {
        const panelContent = new Map(state.panelContent);
        const panelContentLoading = new Map(state.panelContentLoading);
        panelContent.set(panelId, result.html);
        panelContentLoading.set(panelId, false);
        return { panelContent, panelContentLoading };
      });

      return result.html;
    } catch (error) {
      console.error("Panel render error:", error);
      set((state) => {
        const panelContentLoading = new Map(state.panelContentLoading);
        panelContentLoading.set(panelId, false);
        return { panelContentLoading };
      });
      return null;
    }
  },

  panelAction: async (
    serverId: string,
    panelId: string,
    action: string,
    data: Record<string, string>,
  ) => {
    // Record cooldown BEFORE fetch — the WS storage:updated event arrives
    // during action execution (backend writes storage, fires WS, then returns HTTP)
    lastPanelActionTime.set(panelId, Date.now());

    // Set loading state
    set((state) => {
      const panelContentLoading = new Map(state.panelContentLoading);
      panelContentLoading.set(panelId, true);
      return { panelContentLoading };
    });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/panels/${panelId}/action`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          body: JSON.stringify({ action, data }),
        },
      );

      if (!response.ok) {
        throw new Error("Panel action failed");
      }

      const result = await response.json();

      set((state) => {
        const panelContent = new Map(state.panelContent);
        const panelContentLoading = new Map(state.panelContentLoading);
        panelContent.set(panelId, result.html);
        panelContentLoading.set(panelId, false);
        return { panelContent, panelContentLoading };
      });

      return result.html as string;
    } catch (error) {
      console.error("Panel action error:", error);
      set((state) => {
        const panelContentLoading = new Map(state.panelContentLoading);
        panelContentLoading.set(panelId, false);
        return { panelContentLoading };
      });
      return null;
    }
  },

  toggleSidebarPanel: (panelId: string) => {
    set((state) => {
      const panelVisibility = new Map(state.panelVisibility);
      panelVisibility.set(panelId, !panelVisibility.get(panelId));
      return { panelVisibility };
    });
  },

  openModalPanel: (panelId: string) => {
    set({ activeModalPanelId: panelId });
  },

  closeModalPanel: () => {
    set({ activeModalPanelId: null });
  },

  toggleChannelHeaderPanel: (panelId: string) => {
    set((state) => ({
      activeChannelHeaderPanelId:
        state.activeChannelHeaderPanelId === panelId ? null : panelId,
    }));
  },

  closeChannelHeaderPanel: () => {
    set({ activeChannelHeaderPanelId: null });
  },

  // F021g: Installed plugins actions
  fetchInstalledPlugins: async (serverId: string) => {
    // Set loading state
    set((state) => {
      const installedPluginsLoading = new Map(state.installedPluginsLoading);
      const installedPluginsError = new Map(state.installedPluginsError);
      installedPluginsLoading.set(serverId, true);
      installedPluginsError.set(serverId, null);
      return { installedPluginsLoading, installedPluginsError };
    });

    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}/plugins`, {
        credentials: "include",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || "Failed to fetch installed plugins",
        );
      }

      const data = await response.json();

      set((state) => {
        const installedPlugins = new Map(state.installedPlugins);
        const installedPluginsLoading = new Map(state.installedPluginsLoading);
        installedPlugins.set(serverId, data.plugins || []);
        installedPluginsLoading.set(serverId, false);
        return { installedPlugins, installedPluginsLoading };
      });
    } catch (error) {
      console.error("Failed to fetch installed plugins:", error);
      set((state) => {
        const installedPluginsLoading = new Map(state.installedPluginsLoading);
        const installedPluginsError = new Map(state.installedPluginsError);
        installedPluginsLoading.set(serverId, false);
        installedPluginsError.set(
          serverId,
          error instanceof Error
            ? error.message
            : "Failed to fetch installed plugins",
        );
        return { installedPluginsLoading, installedPluginsError };
      });
    }
  },

  togglePluginEnabled: async (
    serverId: string,
    pluginId: string,
    enabled: boolean,
  ) => {
    // Optimistic update
    const previousPlugins = get().installedPlugins.get(serverId) || [];

    set((state) => {
      const installedPlugins = new Map(state.installedPlugins);
      const serverPlugins = [...(installedPlugins.get(serverId) || [])];
      const index = serverPlugins.findIndex((p) => p.pluginId === pluginId);
      if (index >= 0 && serverPlugins[index]) {
        serverPlugins[index] = { ...serverPlugins[index], enabled };
        installedPlugins.set(serverId, serverPlugins);
      }
      return { installedPlugins, updatingPluginId: pluginId };
    });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/${pluginId}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          body: JSON.stringify({ enabled }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to update plugin");
      }

      const data = await response.json();

      // Update with server response
      set((state) => {
        const installedPlugins = new Map(state.installedPlugins);
        const serverPlugins = [...(installedPlugins.get(serverId) || [])];
        const index = serverPlugins.findIndex((p) => p.pluginId === pluginId);
        if (index >= 0) {
          serverPlugins[index] = data.installedPlugin;
          installedPlugins.set(serverId, serverPlugins);
        }
        return { installedPlugins, updatingPluginId: null };
      });
    } catch (error) {
      console.error("Failed to toggle plugin:", error);
      // Revert optimistic update
      set((state) => {
        const installedPlugins = new Map(state.installedPlugins);
        installedPlugins.set(serverId, previousPlugins);
        const installedPluginsError = new Map(state.installedPluginsError);
        installedPluginsError.set(
          serverId,
          error instanceof Error ? error.message : "Failed to update plugin",
        );
        return {
          installedPlugins,
          installedPluginsError,
          updatingPluginId: null,
        };
      });
    }
  },

  updatePluginConfig: async (
    serverId: string,
    pluginId: string,
    config: Record<string, unknown>,
  ) => {
    set({ updatingPluginId: pluginId });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/${pluginId}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          body: JSON.stringify({ config }),
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to update plugin config");
      }

      const data = await response.json();

      set((state) => {
        const installedPlugins = new Map(state.installedPlugins);
        const serverPlugins = [...(installedPlugins.get(serverId) || [])];
        const index = serverPlugins.findIndex((p) => p.pluginId === pluginId);
        if (index >= 0) {
          serverPlugins[index] = data.installedPlugin;
          installedPlugins.set(serverId, serverPlugins);
        }
        return { installedPlugins, updatingPluginId: null };
      });
    } catch (error) {
      console.error("Failed to update plugin config:", error);
      set((state) => {
        const installedPluginsError = new Map(state.installedPluginsError);
        installedPluginsError.set(
          serverId,
          error instanceof Error
            ? error.message
            : "Failed to update plugin config",
        );
        return { installedPluginsError, updatingPluginId: null };
      });
      throw error; // Re-throw so the UI can handle it
    }
  },

  uninstallPlugin: async (serverId: string, pluginId: string) => {
    set({ updatingPluginId: pluginId });

    try {
      const csrfToken = getCsrfToken();
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/${pluginId}`,
        {
          method: "DELETE",
          credentials: "include",
          headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
        },
      );

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || "Failed to uninstall plugin");
      }

      // Remove from local state
      set((state) => {
        const installedPlugins = new Map(state.installedPlugins);
        const serverPlugins = (installedPlugins.get(serverId) || []).filter(
          (p) => p.pluginId !== pluginId,
        );
        installedPlugins.set(serverId, serverPlugins);
        return { installedPlugins, updatingPluginId: null };
      });
    } catch (error) {
      console.error("Failed to uninstall plugin:", error);
      set((state) => {
        const installedPluginsError = new Map(state.installedPluginsError);
        installedPluginsError.set(
          serverId,
          error instanceof Error ? error.message : "Failed to uninstall plugin",
        );
        return { installedPluginsError, updatingPluginId: null };
      });
      throw error; // Re-throw so the UI can handle it
    }
  },

  clearInstalledPluginsError: (serverId: string) => {
    set((state) => {
      const installedPluginsError = new Map(state.installedPluginsError);
      installedPluginsError.set(serverId, null);
      return { installedPluginsError };
    });
  },

  getCommands: (serverId: string) => {
    return get().commands.get(serverId) || [];
  },

  getPanels: (serverId: string) => {
    return get().panels.get(serverId) || [];
  },

  getSidebarPanels: (serverId: string) => {
    return get()
      .getPanels(serverId)
      .filter((p) => p.position === "sidebar");
  },

  getModalPanels: (serverId: string) => {
    return get()
      .getPanels(serverId)
      .filter((p) => p.position === "modal");
  },

  getChannelHeaderPanels: (serverId: string) => {
    return get()
      .getPanels(serverId)
      .filter((p) => p.position === "channel-header");
  },

  isPanelVisible: (panelId: string) => {
    return get().panelVisibility.get(panelId) || false;
  },

  getPanelContent: (panelId: string) => {
    return get().panelContent.get(panelId) || null;
  },

  // F021g: Installed plugins helpers
  getInstalledPlugins: (serverId: string) => {
    return get().installedPlugins.get(serverId) || [];
  },

  getInstalledPlugin: (serverId: string, pluginId: string) => {
    const plugins = get().installedPlugins.get(serverId) || [];
    return plugins.find((p) => p.pluginId === pluginId);
  },

  isInstalledPluginsLoading: (serverId: string) => {
    return get().installedPluginsLoading.get(serverId) || false;
  },

  getInstalledPluginsError: (serverId: string) => {
    return get().installedPluginsError.get(serverId) || null;
  },

  resetForServer: (serverId: string) => {
    // Clear modal/command state when changing servers
    // panelVisibility and panelContent are keyed by panel ID,
    // which is server-scoped — new fetch will populate correct data
    set(() => ({
      activeModalPanelId: null,
      activeChannelHeaderPanelId: null,
      lastCommandResult: null,
      lastCommandError: null,
      updatingPluginId: null,
    }));

    // Fetch fresh data for the new server
    get().fetchCommands(serverId);
    get().fetchPanels(serverId);
    get().fetchInstalledPlugins(serverId);
  },
}));

/**
 * Setup WebSocket event handlers for plugin storage updates
 * When plugin storage is written, debounce re-renders for visible panels
 * and invalidate cache for non-visible panels.
 * Call this when WebSocket connects.
 */
export function setupPluginHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const onStorageUpdate = (data: unknown) => {
    const event = data as PluginStorageUpdatedEvent;
    if (event.type !== "plugin:storage:updated") return;

    const store = usePluginsStore.getState();

    // Find panels that belong to this plugin
    for (const [serverId, panels] of store.panels) {
      const matchingPanels = panels.filter(
        (p) => p.pluginId === event.pluginId,
      );

      for (const panel of matchingPanels) {
        const isVisible =
          store.panelVisibility.get(panel.id) ||
          store.activeModalPanelId === panel.id;

        if (isVisible) {
          // Skip WS-triggered re-render if panelAction just completed for this panel
          const lastAction = lastPanelActionTime.get(panel.id) || 0;
          if (Date.now() - lastAction < PANEL_ACTION_COOLDOWN_MS) {
            continue;
          }

          // Debounce re-render at 500ms for visible panels
          const timerKey = `${serverId}:${panel.id}`;
          const existing = debounceTimers.get(timerKey);
          if (existing) clearTimeout(existing);

          debounceTimers.set(
            timerKey,
            setTimeout(() => {
              debounceTimers.delete(timerKey);
              usePluginsStore.getState().renderPanel(serverId, panel.id);
            }, 500),
          );
        } else {
          // Invalidate cache so panel re-fetches on next open
          usePluginsStore.setState((state) => {
            const panelContent = new Map(state.panelContent);
            panelContent.delete(panel.id);
            return { panelContent };
          });
        }
      }
    }
  };

  const onShowPanel = async (rawData: unknown) => {
    const event = rawData as PluginShowPanelEvent;
    if (event.type !== "plugin:show_panel") return;

    const store = usePluginsStore.getState();

    // Store showPanel data if provided (consumed by renderPanel)
    if (event.data) {
      usePluginsStore.setState((state) => {
        const showPanelData = new Map(state.showPanelData);
        showPanelData.set(event.panelId, event.data!);
        return { showPanelData };
      });
    }

    // If panel isn't in local state yet, fetch panels first
    let panels: PluginPanel[] = [];
    for (const serverPanels of store.panels.values()) {
      panels = panels.concat(serverPanels);
    }
    const knownPanel = panels.find((p) => p.id === event.panelId);
    if (!knownPanel) {
      await store.fetchPanels(event.serverId);
    }

    // Render the panel with data (if provided) before showing it
    const renderData =
      event.data || usePluginsStore.getState().showPanelData.get(event.panelId);
    await store.renderPanel(event.serverId, event.panelId, renderData);

    if (event.position === "modal") {
      store.openModalPanel(event.panelId);
    } else if (event.position === "sidebar") {
      if (!store.isPanelVisible(event.panelId)) {
        store.toggleSidebarPanel(event.panelId);
      }
    } else if (event.position === "channel-header") {
      store.toggleChannelHeaderPanel(event.panelId);
    }
  };

  addHandler("plugin:storage:updated", onStorageUpdate);
  addHandler("plugin:show_panel", onShowPanel);

  return () => {
    removeHandler("plugin:storage:updated", onStorageUpdate);
    removeHandler("plugin:show_panel", onShowPanel);
    // Clear all pending debounce timers
    for (const timer of debounceTimers.values()) {
      clearTimeout(timer);
    }
    debounceTimers.clear();
  };
}

// Helper to filter commands by prefix (for autocomplete)
export function filterCommandsByPrefix(
  commands: PluginCommand[],
  prefix: string,
): PluginCommand[] {
  if (!prefix) return commands;
  const lowerPrefix = prefix.toLowerCase();
  return commands.filter(
    (cmd) =>
      cmd.name.toLowerCase().startsWith(lowerPrefix) ||
      cmd.description.toLowerCase().includes(lowerPrefix),
  );
}
