// Search store for message search (F010)

import { create } from 'zustand';

const API_BASE = '/api/v1';

// Search result types (matching backend)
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

// Search filters
export interface SearchFilters {
  channelId?: string;
  authorId?: string;
  before?: string;
  after?: string;
  hasFile?: boolean;
  hasLink?: boolean;
}

interface SearchState {
  // State
  isOpen: boolean;
  query: string;
  results: SearchResult[];
  total: number;
  loading: boolean;
  error: string | null;
  filters: SearchFilters;
  currentServerId: string | null;

  // Actions
  open: (serverId: string) => void;
  close: () => void;
  setQuery: (query: string) => void;
  setFilters: (filters: Partial<SearchFilters>) => void;
  clearFilters: () => void;
  search: () => Promise<void>;
  loadMore: () => Promise<void>;
  clear: () => void;
}

// Get auth headers from localStorage
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('accessToken');
  return token
    ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };
}

export const useSearchStore = create<SearchState>((set, get) => ({
  // Initial state
  isOpen: false,
  query: '',
  results: [],
  total: 0,
  loading: false,
  error: null,
  filters: {},
  currentServerId: null,

  open: (serverId: string) => {
    set({ isOpen: true, currentServerId: serverId });
  },

  close: () => {
    set({
      isOpen: false,
      query: '',
      results: [],
      total: 0,
      error: null,
      filters: {},
    });
  },

  setQuery: (query: string) => {
    set({ query });
  },

  setFilters: (filters: Partial<SearchFilters>) => {
    set((state) => ({
      filters: { ...state.filters, ...filters },
    }));
  },

  clearFilters: () => {
    set({ filters: {} });
  },

  search: async () => {
    const { query, filters, currentServerId } = get();

    // Require at least 2 characters
    if (query.length < 2) {
      set({ error: 'Search query must be at least 2 characters', results: [], total: 0 });
      return;
    }

    if (!currentServerId) {
      set({ error: 'No server selected', results: [], total: 0 });
      return;
    }

    set({ loading: true, error: null });

    try {
      // Build query parameters
      const params = new URLSearchParams({
        q: query,
        limit: '25',
        offset: '0',
      });

      // Add filters
      if (filters.channelId) params.set('channelId', filters.channelId);
      if (filters.authorId) params.set('authorId', filters.authorId);
      if (filters.before) params.set('before', filters.before);
      if (filters.after) params.set('after', filters.after);
      if (filters.hasFile !== undefined) params.set('hasFile', String(filters.hasFile));
      if (filters.hasLink !== undefined) params.set('hasLink', String(filters.hasLink));

      const response = await fetch(
        `${API_BASE}/servers/${currentServerId}/search?${params}`,
        { headers: getAuthHeaders() }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || 'Search failed');
      }

      const data = await response.json();
      set({
        results: data.results,
        total: data.total,
        loading: false,
      });
    } catch (error) {
      console.error('Search failed:', error);
      set({
        error: error instanceof Error ? error.message : 'Search failed',
        loading: false,
        results: [],
        total: 0,
      });
    }
  },

  loadMore: async () => {
    const { query, filters, results, total, loading, currentServerId } = get();

    // Don't load more if already loading or no more results
    if (loading || results.length >= total || !currentServerId) {
      return;
    }

    set({ loading: true });

    try {
      const params = new URLSearchParams({
        q: query,
        limit: '25',
        offset: String(results.length),
      });

      // Add filters
      if (filters.channelId) params.set('channelId', filters.channelId);
      if (filters.authorId) params.set('authorId', filters.authorId);
      if (filters.before) params.set('before', filters.before);
      if (filters.after) params.set('after', filters.after);
      if (filters.hasFile !== undefined) params.set('hasFile', String(filters.hasFile));
      if (filters.hasLink !== undefined) params.set('hasLink', String(filters.hasLink));

      const response = await fetch(
        `${API_BASE}/servers/${currentServerId}/search?${params}`,
        { headers: getAuthHeaders() }
      );

      if (!response.ok) {
        throw new Error('Failed to load more results');
      }

      const data = await response.json();
      set((state) => ({
        results: [...state.results, ...data.results],
        loading: false,
      }));
    } catch (error) {
      console.error('Load more failed:', error);
      set({ loading: false });
    }
  },

  clear: () => {
    set({
      query: '',
      results: [],
      total: 0,
      error: null,
      filters: {},
    });
  },
}));
