// Navigator store for message navigator (F046)

import { create } from "zustand";
import type { NavigatorFilter, NavigatorResult } from "@commune/types";

interface NavigatorState {
  // State
  isOpen: boolean;
  filters: NavigatorFilter;
  results: NavigatorResult[];
  selectedIndex: number;
  isLoading: boolean;
  hasMore: boolean;
  cursor: string | null;

  // Actions
  open: (
    channelId: string,
    currentUserId: string,
    currentUserName: string,
  ) => void;
  close: () => void;
  setQuery: (q: string) => void;
  addAuthorFilter: (id: string, name: string) => void;
  addChannelFilter: (id: string, name: string) => void;
  removeFilter: (key: "authorId" | "channelId" | "query") => void;
  setSelectedIndex: (i: number) => void;
  moveSelection: (dir: 1 | -1) => void;
  setResults: (results: NavigatorResult[]) => void;
  appendResults: (results: NavigatorResult[]) => void;
  reset: () => void;
}

const initialState = {
  isOpen: false,
  filters: {} as NavigatorFilter,
  results: [] as NavigatorResult[],
  selectedIndex: 0,
  isLoading: false,
  hasMore: false,
  cursor: null as string | null,
};

export const useNavigatorStore = create<NavigatorState>((set, get) => ({
  ...initialState,

  open: (channelId: string, currentUserId: string, currentUserName: string) => {
    set({
      isOpen: true,
      filters: {
        authorId: currentUserId,
        authorName: currentUserName,
        channelId,
      },
      results: [],
      selectedIndex: 0,
      isLoading: false,
      hasMore: false,
      cursor: null,
    });
  },

  close: () => {
    get().reset();
  },

  setQuery: (q: string) => {
    set((state) => ({
      filters: { ...state.filters, query: q || undefined },
      selectedIndex: 0,
    }));
  },

  addAuthorFilter: (id: string, name: string) => {
    set((state) => ({
      filters: { ...state.filters, authorId: id, authorName: name },
      selectedIndex: 0,
    }));
  },

  addChannelFilter: (id: string, name: string) => {
    set((state) => ({
      filters: { ...state.filters, channelId: id, channelName: name },
      selectedIndex: 0,
    }));
  },

  removeFilter: (key: "authorId" | "channelId" | "query") => {
    set((state) => {
      const filters = { ...state.filters };
      if (key === "authorId") {
        delete filters.authorId;
        delete filters.authorName;
      } else if (key === "channelId") {
        delete filters.channelId;
        delete filters.channelName;
      } else if (key === "query") {
        delete filters.query;
      }
      return { filters, selectedIndex: 0 };
    });
  },

  setSelectedIndex: (i: number) => {
    set({ selectedIndex: i });
  },

  moveSelection: (dir: 1 | -1) => {
    const { results, selectedIndex } = get();
    if (results.length === 0) return;

    let next = selectedIndex + dir;
    if (next < 0) {
      next = results.length - 1;
    } else if (next >= results.length) {
      next = 0;
    }
    set({ selectedIndex: next });
  },

  setResults: (results: NavigatorResult[]) => {
    set({ results, selectedIndex: 0 });
  },

  appendResults: (results: NavigatorResult[]) => {
    set((state) => ({
      results: [...state.results, ...results],
    }));
  },

  reset: () => {
    set({ ...initialState });
  },
}));
