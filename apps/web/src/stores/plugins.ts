// Plugin store (F020f) - Manages plugin commands and panels

import { create } from 'zustand';

const API_BASE = '/api/v1';

// Command option type
export interface PluginCommandOption {
  name: string;
  description: string;
  type: 'string' | 'number' | 'boolean' | 'user' | 'channel';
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
  position: 'sidebar' | 'modal' | 'channel-header';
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

  // Active modal panel
  activeModalPanelId: string | null;

  // Command execution state
  executingCommand: boolean;
  lastCommandResult: CommandExecutionResult | null;
  lastCommandError: string | null;

  // Actions
  fetchCommands: (serverId: string) => Promise<void>;
  fetchPanels: (serverId: string) => Promise<void>;
  executeCommand: (serverId: string, commandName: string, args: Record<string, unknown>) => Promise<CommandExecutionResult | null>;
  renderPanel: (serverId: string, panelId: string) => Promise<string | null>;

  // Panel visibility
  toggleSidebarPanel: (panelId: string) => void;
  openModalPanel: (panelId: string) => void;
  closeModalPanel: () => void;

  // Helpers
  getCommands: (serverId: string) => PluginCommand[];
  getPanels: (serverId: string) => PluginPanel[];
  getSidebarPanels: (serverId: string) => PluginPanel[];
  getModalPanels: (serverId: string) => PluginPanel[];
  getChannelHeaderPanels: (serverId: string) => PluginPanel[];
  isPanelVisible: (panelId: string) => boolean;
  getPanelContent: (panelId: string) => string | null;

  // Reset state for server change
  resetForServer: (serverId: string) => void;
}

// Get auth headers from localStorage
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('accessToken');
  return token
    ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };
}

export const usePluginsStore = create<PluginsState>((set, get) => ({
  commands: new Map(),
  commandsLoading: new Map(),
  panels: new Map(),
  panelsLoading: new Map(),
  panelVisibility: new Map(),
  panelContent: new Map(),
  panelContentLoading: new Map(),
  activeModalPanelId: null,
  executingCommand: false,
  lastCommandResult: null,
  lastCommandError: null,

  fetchCommands: async (serverId: string) => {
    // Set loading state
    set((state) => {
      const commandsLoading = new Map(state.commandsLoading);
      commandsLoading.set(serverId, true);
      return { commandsLoading };
    });

    try {
      const response = await fetch(`${API_BASE}/servers/${serverId}/plugins/commands`, {
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        throw new Error('Failed to fetch commands');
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
      console.error('Failed to fetch plugin commands:', error);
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
      const response = await fetch(`${API_BASE}/servers/${serverId}/plugins/panels`, {
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        throw new Error('Failed to fetch panels');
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
      console.error('Failed to fetch plugin panels:', error);
      set((state) => {
        const panelsLoading = new Map(state.panelsLoading);
        panelsLoading.set(serverId, false);
        return { panelsLoading };
      });
    }
  },

  executeCommand: async (serverId: string, commandName: string, args: Record<string, unknown>) => {
    set({ executingCommand: true, lastCommandError: null });

    try {
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/commands/${commandName}/execute`,
        {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ args }),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Command execution failed');
      }

      const result: CommandExecutionResult = await response.json();

      set({
        executingCommand: false,
        lastCommandResult: result,
        lastCommandError: null,
      });

      return result;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Command execution failed';
      console.error('Command execution error:', error);
      set({
        executingCommand: false,
        lastCommandResult: null,
        lastCommandError: errorMessage,
      });
      return null;
    }
  },

  renderPanel: async (serverId: string, panelId: string) => {
    // Set loading state
    set((state) => {
      const panelContentLoading = new Map(state.panelContentLoading);
      panelContentLoading.set(panelId, true);
      return { panelContentLoading };
    });

    try {
      const response = await fetch(
        `${API_BASE}/servers/${serverId}/plugins/panels/${panelId}/render`,
        {
          method: 'POST',
          headers: getAuthHeaders(),
        }
      );

      if (!response.ok) {
        throw new Error('Failed to render panel');
      }

      const data: PanelRenderResult = await response.json();

      set((state) => {
        const panelContent = new Map(state.panelContent);
        const panelContentLoading = new Map(state.panelContentLoading);
        panelContent.set(panelId, data.html);
        panelContentLoading.set(panelId, false);
        return { panelContent, panelContentLoading };
      });

      return data.html;
    } catch (error) {
      console.error('Panel render error:', error);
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

  getCommands: (serverId: string) => {
    return get().commands.get(serverId) || [];
  },

  getPanels: (serverId: string) => {
    return get().panels.get(serverId) || [];
  },

  getSidebarPanels: (serverId: string) => {
    return get().getPanels(serverId).filter((p) => p.position === 'sidebar');
  },

  getModalPanels: (serverId: string) => {
    return get().getPanels(serverId).filter((p) => p.position === 'modal');
  },

  getChannelHeaderPanels: (serverId: string) => {
    return get().getPanels(serverId).filter((p) => p.position === 'channel-header');
  },

  isPanelVisible: (panelId: string) => {
    return get().panelVisibility.get(panelId) || false;
  },

  getPanelContent: (panelId: string) => {
    return get().panelContent.get(panelId) || null;
  },

  resetForServer: (serverId: string) => {
    // Clear all panel visibility when changing servers
    set(() => ({
      panelVisibility: new Map(),
      panelContent: new Map(),
      activeModalPanelId: null,
      lastCommandResult: null,
      lastCommandError: null,
    }));

    // Fetch fresh data for the new server
    get().fetchCommands(serverId);
    get().fetchPanels(serverId);
  },
}));

// Helper to filter commands by prefix (for autocomplete)
export function filterCommandsByPrefix(
  commands: PluginCommand[],
  prefix: string
): PluginCommand[] {
  if (!prefix) return commands;
  const lowerPrefix = prefix.toLowerCase();
  return commands.filter(
    (cmd) =>
      cmd.name.toLowerCase().startsWith(lowerPrefix) ||
      cmd.description.toLowerCase().includes(lowerPrefix)
  );
}
