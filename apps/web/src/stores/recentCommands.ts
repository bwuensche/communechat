// Recent commands store (F030)
// Tracks recently used slash commands per server with localStorage persistence

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { SlashCommand as PluginCommand } from "../lib/command-types";

const STORAGE_KEY = "commune:recentCommands";
const MAX_RECENT_COMMANDS = 10;
const COMMAND_HISTORY_TTL_DAYS = 30;

export interface RecentCommand {
  commandName: string;
  pluginId: string;
  usedAt: number; // Unix timestamp (ms)
  useCount: number;
}

interface RecentCommandsState {
  // Per-server recent commands (serverId -> commands)
  recentByServer: Record<string, RecentCommand[]>;

  // Actions
  trackCommandUsage: (serverId: string, command: PluginCommand) => void;
  getRecentCommands: (serverId: string) => RecentCommand[];
  clearRecentCommands: (serverId: string) => void;
  clearAllRecentCommands: () => void;
}

export const useRecentCommandsStore = create<RecentCommandsState>()(
  persist(
    (set, get) => ({
      recentByServer: {},

      trackCommandUsage: (serverId: string, command: PluginCommand) => {
        set((state) => {
          const serverRecents = [...(state.recentByServer[serverId] || [])];
          const existingIndex = serverRecents.findIndex(
            (r) =>
              r.commandName === command.name && r.pluginId === command.pluginId,
          );

          if (existingIndex >= 0) {
            // Update existing entry
            const existing = serverRecents[existingIndex]!;
            serverRecents[existingIndex] = {
              ...existing,
              usedAt: Date.now(),
              useCount: existing.useCount + 1,
            };
          } else {
            // Add new entry
            serverRecents.unshift({
              commandName: command.name,
              pluginId: command.pluginId,
              usedAt: Date.now(),
              useCount: 1,
            });
          }

          // Sort by recency and limit
          const sorted = serverRecents
            .sort((a, b) => b.usedAt - a.usedAt)
            .slice(0, MAX_RECENT_COMMANDS);

          return {
            recentByServer: {
              ...state.recentByServer,
              [serverId]: sorted,
            },
          };
        });
      },

      getRecentCommands: (serverId: string) => {
        const recents = get().recentByServer[serverId] || [];
        const now = Date.now();
        const ttlMs = COMMAND_HISTORY_TTL_DAYS * 24 * 60 * 60 * 1000;
        return recents.filter((r) => now - r.usedAt < ttlMs);
      },

      clearRecentCommands: (serverId: string) => {
        set((state) => {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { [serverId]: _, ...rest } = state.recentByServer;
          return { recentByServer: rest };
        });
      },

      clearAllRecentCommands: () => {
        set({ recentByServer: {} });
      },
    }),
    {
      name: STORAGE_KEY,
      version: 1,
    },
  ),
);

/**
 * Filter recent commands to only include those that still exist in available commands.
 * Also resolves RecentCommand to full PluginCommand objects.
 */
export function resolveRecentCommands(
  recentCommands: RecentCommand[],
  availableCommands: PluginCommand[],
): PluginCommand[] {
  return recentCommands
    .map((recent) =>
      availableCommands.find(
        (cmd) =>
          cmd.name === recent.commandName && cmd.pluginId === recent.pluginId,
      ),
    )
    .filter((cmd): cmd is PluginCommand => cmd !== undefined);
}
