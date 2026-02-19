// API request/response types

import type { User, Server, Channel, Message, Member, Role } from "../entities";

// Auth
export interface RegisterRequest {
  email: string;
  username: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthResponse {
  user: User;
  tokens: TokenPair;
}

export interface RefreshRequest {
  refreshToken: string;
}

// Servers
export interface CreateServerRequest {
  name: string;
}

export interface UpdateServerRequest {
  name?: string;
  description?: string;
}

export interface ServerResponse {
  server: Server;
  member: Member;
  channels: Channel[];
  roles: Role[];
}

export interface CreateServerResponse {
  server: Server;
  defaultChannel: Channel;
  defaultRole: Role;
}

export interface JoinServerResponse {
  server: Server;
  member: Member;
}

// Channels
export interface CreateChannelRequest {
  name: string;
  type: "text" | "voice";
  categoryId?: string;
  topic?: string;
  position?: number;
}

export interface UpdateChannelRequest {
  name?: string;
  topic?: string;
  categoryId?: string;
  position?: number;
}

// Messages
export interface CreateMessageRequest {
  content: string;
}

export interface UpdateMessageRequest {
  content: string;
}

export interface MessagesResponse {
  messages: Message[];
  hasMore: boolean;
}

// Invites
export interface CreateInviteRequest {
  maxUses?: number;
  expiresIn?: number; // seconds
}

export interface InviteResponse {
  code: string;
  url: string;
  expiresAt: string | null;
  maxUses: number | null;
}

// Voice
export interface JoinVoiceResponse {
  token: string;
  url: string;
}

// Errors
export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export type AuthErrorCode =
  | "INVALID_CREDENTIALS"
  | "EMAIL_EXISTS"
  | "USERNAME_EXISTS"
  | "EMAIL_NOT_VERIFIED"
  | "VERIFICATION_TOKEN_INVALID"
  | "RATE_LIMITED"
  | "TOKEN_EXPIRED"
  | "TOKEN_INVALID";

export type ServerErrorCode =
  | "SERVER_NOT_FOUND"
  | "NOT_MEMBER"
  | "NOT_OWNER"
  | "PERMISSION_DENIED"
  | "INVALID_NAME"
  | "CANNOT_LEAVE_AS_OWNER"
  | "FILE_TOO_LARGE"
  | "INVALID_TYPE"
  | "UPLOAD_FAILED";

export type ChannelErrorCode =
  | "CHANNEL_NOT_FOUND"
  | "INVALID_CHANNEL_TYPE"
  | "NAME_EXISTS";

export type InviteErrorCode =
  | "INVITE_NOT_FOUND"
  | "INVITE_EXPIRED"
  | "INVITE_EXHAUSTED"
  | "ALREADY_MEMBER";

// Search (F010)
export interface SearchQuery {
  q: string;
  channelId?: string;
  authorId?: string;
  before?: string;
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
  limit?: number;
  offset?: number;
}

export interface SearchResultAuthor {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface SearchResultChannel {
  id: string;
  name: string;
}

export interface SearchResultMessage {
  id: string;
  content: string;
  editedAt: string | null;
  createdAt: string;
}

export interface SearchResult {
  message: SearchResultMessage;
  highlights: string[];
  channel: SearchResultChannel;
  author: SearchResultAuthor;
}

export interface SearchResults {
  total: number;
  results: SearchResult[];
}

export type SearchErrorCode =
  | "NOT_MEMBER"
  | "PERMISSION_DENIED"
  | "INVALID_INPUT";
