# Shared Types (packages/types)

### Core Entities

```typescript
// packages/types/src/entities/

interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  status: PresenceStatus;
  createdAt: Date;
}

interface Server {
  id: string;
  name: string;
  iconUrl?: string;
  ownerId: string;
  createdAt: Date;
}

interface Channel {
  id: string;
  serverId: string;
  categoryId?: string;
  name: string;
  type: "text" | "voice";
  position: number;
  createdAt: Date;
}

interface Message {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  editedAt?: Date;
  createdAt: Date;
}

interface Member {
  userId: string;
  serverId: string;
  nickname?: string;
  roleIds: string[];
  joinedAt: Date;
}

interface Role {
  id: string;
  serverId: string;
  name: string;
  color?: string;
  permissions: bigint;
  position: number;
}

type PresenceStatus = "online" | "idle" | "dnd" | "offline";

// Search (F010)
interface SearchResult {
  message: {
    id: string;
    content: string;
    editedAt: string | null;
    createdAt: string;
  };
  highlights: string[]; // Matched snippets with <mark> tags
  channel: { id: string; name: string };
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

interface SearchFilters {
  channelId?: string;
  authorId?: string;
  before?: string;
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
}

// Direct Messages (F013)
interface DMConversation {
  id: string;
  isGroup: boolean;
  name: string | null; // Only for group DMs
  iconUrl: string | null; // Only for group DMs
  creatorId: string;
  lastMessageAt: Date | null;
  lastMessagePreview: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DMConversationPreview extends DMConversation {
  participants: DMParticipantInfo[];
  unreadCount?: number;
}

interface DMParticipantInfo {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

interface DMMessage {
  id: string;
  conversationId: string;
  authorId: string;
  content: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

interface DMMessageWithAuthor extends DMMessage {
  author: { id: string; username: string; avatarUrl: string | null };
  attachments?: FileAttachment[];
  reactions?: ReactionSummary[];
}

interface UserSearchResult {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}
```
