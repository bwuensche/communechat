// Command types for built-in slash commands (F032)
// Extracted from the removed plugins store for use by the command system

export interface CommandOption {
  name: string;
  description: string;
  type: "string" | "number" | "boolean" | "user" | "channel";
  required: boolean;
}

export interface SlashCommand {
  name: string;
  description: string;
  options: CommandOption[];
  pluginId: string;
  installedPluginId: string;
}
