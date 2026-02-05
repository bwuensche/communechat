// F024a: Bot Framework Types (Webhook-Based)

// Bot trigger configuration
export interface BotTriggers {
  onMention: boolean;
  keywords?: string[];
}

// Bot configuration
export interface BotConfig {
  triggers: BotTriggers;
}

// Bot entity (from database, returned by API)
export interface Bot {
  id: string;
  serverId: string;
  userId: string;
  ownerId: string;
  name: string;
  avatarUrl: string | null;
  webhookUrl: string;
  webhookSecret: string;
  description: string | null;
  enabled: boolean;
  config: BotConfig;
  createdAt: Date;
  updatedAt: Date;
}

// Bot without secret (for API responses to non-owners)
export interface BotPublic {
  id: string;
  serverId: string;
  userId: string;
  ownerId: string;
  name: string;
  avatarUrl: string | null;
  description: string | null;
  enabled: boolean;
  config: BotConfig;
  createdAt: Date;
  updatedAt: Date;
}

// Webhook payload sent to the bot's webhook URL
export interface BotWebhookPayload {
  type: "message";
  bot: {
    id: string;
    userId: string;
    username: string;
  };
  message: {
    id: string;
    channelId: string;
    serverId: string;
    content: string;
    author: {
      id: string;
      username: string;
      displayName: string | null;
    };
    mentionsUserIds?: string[];
    attachments?: Array<{
      id: string;
      filename: string;
      size: number;
      url: string;
      contentType: string;
      width?: number;
      height?: number;
      thumbnailUrl?: string;
    }>;
    createdAt: string;
  };
  trigger: "mention" | "keyword";
}

// Response expected from the bot's webhook
export interface BotWebhookResponse {
  content: string | null;
}

// Request body for bot reply endpoint (HMAC-authenticated)
export interface BotReplyRequest {
  channelId: string;
  content: string;
}

// Bot invocation log entry
export interface BotInvocation {
  id: string;
  botId: string;
  channelId: string;
  triggerMessageId: string | null;
  responseMessageId: string | null;
  triggerType: string;
  webhookStatus: number | null;
  webhookDurationMs: number | null;
  error: string | null;
  createdAt: Date;
}
