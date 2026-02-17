# Web App (apps/web) {#web}

### Frontend Routes

```typescript
// Public routes
/login              → LoginPage
/register           → RegisterPage
/verify-email       → VerifyEmailPage (accepts ?token=... query param)

// Protected routes (require authentication)
/                   → Main app (server list, channels, messages)
/invite/:code       → Join server via invite link
```

### State Stores (Zustand)

```typescript
// src/stores/auth.ts
interface AuthStore {
  user: User | null;
  isAuthenticated: boolean;
  register: (
    email: string,
    username: string,
    password: string,
  ) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

// src/stores/servers.ts
interface ServersStore {
  servers: Server[];
  activeServer: Server | null;
  setActiveServer: (id: string) => void;
  fetchServers: () => Promise<void>;
  createServer: (name: string) => Promise<Server>;
}

// src/stores/channels.ts
interface ChannelsStore {
  channels: Map<string, Channel[]>; // serverId → channels
  activeChannel: Channel | null;
  setActiveChannel: (id: string) => void;
  fetchChannels: (serverId: string) => Promise<void>;
}

// src/stores/messages.ts
interface MessagesStore {
  messages: Map<string, Message[]>; // channelId → messages
  sendMessage: (channelId: string, content: string) => Promise<void>;
  fetchMessages: (channelId: string, cursor?: string) => Promise<void>;
}

// src/stores/search.ts (F010)
interface SearchStore {
  isOpen: boolean;
  query: string;
  results: SearchResult[];
  total: number;
  loading: boolean;
  error: string | null;
  filters: SearchFilters;
  open: () => void;
  close: () => void;
  setQuery: (query: string) => void;
  setFilters: (filters: Partial<SearchFilters>) => void;
  search: () => Promise<void>;
  loadMore: () => Promise<void>;
}
```
