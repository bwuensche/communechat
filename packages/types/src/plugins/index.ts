// Plugin system types

// Plugin permission keys (stored as JSONB array in database)
export type PluginPermissionKey =
  | 'readMessages'
  | 'sendMessages'
  | 'manageMessages'
  | 'manageRoles'
  | 'manageChannels'
  | 'readMemberList'
  | 'readPresence'
  | 'joinVoice'
  | 'useStorage';

// Plugin categories for marketplace browsing
export type PluginCategory =
  | 'moderation'
  | 'fun'
  | 'utilities'
  | 'integrations'
  | 'productivity';

// Plugin entity (from database)
export interface Plugin {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  iconUrl: string | null;
  permissions: PluginPermissionKey[];
  entryPoint: string;
  category: PluginCategory;
  downloadCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PluginPermissions {
  // Channel permissions
  readMessages: boolean;
  sendMessages: boolean;
  manageMessages: boolean;

  // Server permissions
  manageRoles: boolean;
  manageChannels: boolean;

  // User data
  readMemberList: boolean;
  readPresence: boolean;

  // Voice
  joinVoice: boolean;

  // Storage
  useStorage: boolean;
  storageQuota: number; // bytes
}

// Installed plugin entity (from database)
export interface InstalledPlugin {
  id: string;
  pluginId: string;
  serverId: string;
  enabled: boolean;
  config: Record<string, unknown>;
  installedBy: string;
  installedAt: Date;
  updatedAt: Date;
}

// Installed plugin with plugin details (for display)
export interface InstalledPluginWithDetails extends InstalledPlugin {
  plugin: Plugin;
  installedByUser?: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

// Plugin storage entry (from database)
export interface PluginStorageEntry {
  id: string;
  installedPluginId: string;
  key: string;
  value: unknown;
  createdAt: Date;
  updatedAt: Date;
}

// Plugin API (exposed to sandboxed plugins)
export interface PluginAPI {
  // Messaging
  sendMessage(channelId: string, content: string): Promise<void>;
  editMessage(messageId: string, content: string): Promise<void>;
  deleteMessage(messageId: string): Promise<void>;

  // Storage (per-plugin, per-server)
  storage: {
    get<T>(key: string): Promise<T | null>;
    set<T>(key: string, value: T): Promise<void>;
    delete(key: string): Promise<void>;
    list(prefix?: string): Promise<string[]>;
  };

  // Server info
  getServer(): Promise<PluginServerInfo>;
  getChannels(): Promise<PluginChannelInfo[]>;
  getMembers(): Promise<PluginMemberInfo[]>;

  // Events
  on(event: PluginEventType, handler: PluginEventHandler): void;
  off(event: PluginEventType, handler: PluginEventHandler): void;

  // UI
  registerCommand(command: PluginCommand): void;
  registerPanel(panel: PluginPanel): void;
}

export type PluginEventType =
  | 'message:new'
  | 'message:updated'
  | 'message:deleted'
  | 'member:join'
  | 'member:leave'
  | 'voice:join'
  | 'voice:leave';

export type PluginEventHandler = (data: unknown) => void | Promise<void>;

export interface PluginCommand {
  name: string;
  description: string;
  options?: PluginCommandOption[];
  handler: (args: Record<string, unknown>) => void | Promise<void>;
}

export interface PluginCommandOption {
  name: string;
  description: string;
  type: 'string' | 'number' | 'boolean' | 'user' | 'channel';
  required: boolean;
}

export interface PluginPanel {
  id: string;
  title: string;
  icon?: string;
  position: 'sidebar' | 'modal' | 'channel-header';
  render: () => string; // HTML string
}

export interface PluginServerInfo {
  id: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
}

export interface PluginChannelInfo {
  id: string;
  name: string;
  type: 'text' | 'voice';
  categoryId: string | null;
}

export interface PluginMemberInfo {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  roles: string[];
}

// Bot types (subset of plugin system)
export interface Bot {
  id: string;
  serverId: string;
  name: string;
  avatarUrl?: string;
  provider: LLMProvider;
  model: string;
  systemPrompt: string;
  config: BotConfig;
  createdAt: Date;
}

export type LLMProvider = 'openai' | 'anthropic' | 'custom';

export interface BotConfig {
  maxContextMessages: number;
  contextWindowTokens: number;
  enabledTools: string[];
  triggers: BotTriggers;
}

export interface BotTriggers {
  onMention: boolean;
  onDirectMessage: boolean;
  keywords?: string[];
}

export interface BotTool {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, BotToolParameter>;
    required: string[];
  };
}

export interface BotToolParameter {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  description: string;
  enum?: string[];
}
