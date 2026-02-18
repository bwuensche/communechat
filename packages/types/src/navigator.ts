// Navigator types (F046: Message Navigator)

export interface NavigatorFilter {
  authorId?: string;
  authorName?: string;
  channelId?: string;
  channelName?: string;
  query?: string;
}

export interface NavigatorResult {
  message: {
    id: string;
    channelId: string;
    content: string;
    createdAt: string;
    editedAt: string | null;
  };
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  highlights?: string[];
  channelName?: string;
}
