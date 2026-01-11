# Bot Framework Service

Chatbot runtime with LLM provider integration.

## Overview

The Bot Framework provides:
- Bot lifecycle management
- LLM provider connectors (OpenAI, Anthropic)
- Tool calling / function execution
- Context management per channel

## Quick Start

```bash
cd services/bots
pnpm install
pnpm dev    # Starts on :3004
```

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Gateway   │────▶│     Bot     │────▶│  LLM APIs   │
│  (messages) │     │  Framework  │     │(OpenAI/etc) │
└─────────────┘     └──────┬──────┘     └─────────────┘
                           │
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
       ┌─────────────┐           ┌─────────────┐
       │ PostgreSQL  │           │    Redis    │
       │ (bot config)│           │  (context)  │
       └─────────────┘           └─────────────┘
```

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | /bots | Create bot |
| GET | /bots/servers/:serverId | List server bots |
| PATCH | /bots/:id | Update bot config |
| DELETE | /bots/:id | Delete bot |
| POST | /bots/:id/message | Process message for bot |

## Directory Structure

```
services/bots/
├── MODULE.md           # This file
├── package.json
├── src/
│   ├── index.ts        # Entry point
│   ├── runtime/        # Bot execution
│   │   ├── executor.ts
│   │   └── context.ts
│   ├── connectors/     # LLM providers
│   │   ├── interface.ts
│   │   ├── openai.ts
│   │   └── anthropic.ts
│   └── tools/          # Tool definitions
│       ├── registry.ts
│       └── builtin.ts
└── tests/
    └── connectors.test.ts
```

## Key Patterns

### LLM Connector Interface

```typescript
interface LLMConnector {
  readonly provider: 'openai' | 'anthropic' | 'custom';

  chat(params: {
    messages: ChatMessage[];
    tools?: Tool[];
    maxTokens?: number;
  }): Promise<ChatResponse>;

  stream(params: {
    messages: ChatMessage[];
    onChunk: (chunk: string) => void;
  }): Promise<void>;
}
```

### Tool Calling

```typescript
const tools: Tool[] = [
  {
    name: 'send_message',
    description: 'Send a message to a channel',
    parameters: {
      type: 'object',
      properties: {
        channelId: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['channelId', 'content'],
    },
  },
  {
    name: 'search_messages',
    description: 'Search messages in the server',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
      },
      required: ['query'],
    },
  },
];
```

### Context Management

```typescript
// Per-channel conversation history stored in Redis
interface BotContext {
  channelId: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
    timestamp: number;
  }>;
  maxHistory: number;  // Configurable per bot
}

// Context is trimmed based on token limits
async function getContext(botId: string, channelId: string): Promise<BotContext> {
  const key = `bot:${botId}:context:${channelId}`;
  const context = await redis.get(key);
  return context ? JSON.parse(context) : { channelId, messages: [], maxHistory: 50 };
}
```

### Message Processing Flow

```typescript
// 1. Receive message from Gateway
// 2. Load bot configuration
// 3. Get conversation context
// 4. Build prompt with context
// 5. Call LLM with tools
// 6. Execute any tool calls
// 7. Return response
// 8. Update context
```

## Environment Variables

```bash
PORT=3004
DATABASE_URL=postgres://commune:commune@localhost:5433/commune
REDIS_URL=redis://localhost:6379
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
```

## Bot Configuration

```typescript
interface BotConfig {
  id: string;
  serverId: string;
  name: string;
  avatarUrl?: string;

  // LLM settings
  provider: 'openai' | 'anthropic';
  model: string;  // e.g., 'gpt-4o', 'claude-sonnet-4-20250514'
  systemPrompt: string;

  // Context settings
  maxContextMessages: number;
  contextWindowTokens: number;

  // Tools
  enabledTools: string[];

  // Triggers
  triggers: {
    onMention: boolean;
    onDirectMessage: boolean;
    keywords?: string[];
  };
}
```

## Related Docs

- [Bot API](../../docs/architecture/COMPONENTS.md#bots)
- [F023: Bot Framework](../../docs/features/) (coming soon)
- [F024: LLM Connectors](../../docs/features/) (coming soon)
