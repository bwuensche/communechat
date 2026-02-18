// useNavigatorSearch hook (F046)
// Performs searches based on navigator filters with client-first optimization

import { useEffect, useRef, useCallback } from "react";
import type { NavigatorFilter, NavigatorResult } from "@commune/types";
import { useNavigatorStore } from "../stores/navigator";
import { useMessagesStore } from "../stores/messages";
import type { Message } from "../stores/messages";

interface UseNavigatorSearchOptions {
  channelId: string;
  serverId: string;
  filters: NavigatorFilter;
  isOpen: boolean;
}

const API_BASE = "/api/v1";
const DEBOUNCE_MS = 300;
const LOCAL_THRESHOLD = 50;

function messageToResult(msg: Message): NavigatorResult {
  return {
    message: {
      id: msg.id,
      channelId: msg.channelId,
      content: msg.content,
      createdAt: msg.createdAt,
      editedAt: msg.editedAt,
    },
    author: {
      id: msg.author.id,
      username: msg.author.username,
      displayName: msg.author.displayName,
      avatarUrl: msg.author.avatarUrl,
    },
  };
}

export function useNavigatorSearch({
  channelId,
  serverId,
  filters,
  isOpen,
}: UseNavigatorSearchOptions): void {
  const abortControllerRef = useRef<AbortController | null>(null);
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPending = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
      debounceTimeoutRef.current = null;
    }
  }, []);

  const performSearch = useCallback(async () => {
    const store = useNavigatorStore.getState();
    const { authorId, channelId: filterChannelId, query } = store.filters;

    cancelPending();

    // Text search: use search API with debounce
    if (query) {
      store.setResults([]);
      useNavigatorStore.setState({ isLoading: true });

      debounceTimeoutRef.current = setTimeout(async () => {
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
          const params = new URLSearchParams({ q: query, limit: "50" });
          if (filterChannelId) params.set("channelId", filterChannelId);
          if (authorId) params.set("authorId", authorId);

          const response = await fetch(
            `${API_BASE}/servers/${serverId}/search?${params}`,
            { credentials: "include", signal: controller.signal },
          );

          if (!response.ok) throw new Error("Search failed");

          const data = await response.json();
          const results: NavigatorResult[] = (data.results || []).map(
            (r: {
              message: NavigatorResult["message"];
              author: NavigatorResult["author"];
              highlights?: string[];
              channel?: { name: string };
            }) => ({
              message: r.message,
              author: r.author,
              highlights: r.highlights,
              channelName: r.channel?.name,
            }),
          );

          useNavigatorStore.setState({
            isLoading: false,
            hasMore: results.length >= 50,
            cursor:
              results.length > 0
                ? results[results.length - 1]!.message.createdAt
                : null,
          });
          useNavigatorStore.getState().setResults(results);
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") return;
          console.error("Navigator search error:", err);
          useNavigatorStore.setState({ isLoading: false });
        }
      }, DEBOUNCE_MS);
      return;
    }

    // No text query: filter by author/channel
    const targetChannelId = filterChannelId || channelId;
    const isSameChannel = targetChannelId === channelId;

    if (isSameChannel && !query) {
      // Client-first: filter local messages
      const localMessages = useMessagesStore
        .getState()
        .getChannelMessages(channelId);

      let filtered = localMessages;
      if (authorId) {
        filtered = filtered.filter((m) => m.author.id === authorId);
      }
      // Exclude pending/deleted messages
      filtered = filtered.filter(
        (m) => !m.pending && m.content !== "[deleted]",
      );

      // Sort newest first
      const sorted = [...filtered].sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

      const localResults = sorted.map(messageToResult);

      if (localResults.length >= LOCAL_THRESHOLD) {
        useNavigatorStore.getState().setResults(localResults);
        useNavigatorStore.setState({ hasMore: true, isLoading: false });
        return;
      }

      // Not enough local results, fetch from API
      useNavigatorStore.getState().setResults(localResults);
      useNavigatorStore.setState({ isLoading: true });
    } else {
      // Different channel scope, always fetch from API
      useNavigatorStore.getState().setResults([]);
      useNavigatorStore.setState({ isLoading: true });
    }

    // API fallback
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const params = new URLSearchParams({ limit: "50" });
      if (authorId) params.set("authorId", authorId);

      const response = await fetch(
        `${API_BASE}/channels/${targetChannelId}/messages?${params}`,
        { credentials: "include", signal: controller.signal },
      );

      if (!response.ok) throw new Error("Failed to fetch messages");

      const data = await response.json();
      const apiMessages: Message[] = data.messages || [];

      const apiResults = apiMessages
        .filter((m) => m.content !== "[deleted]")
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        )
        .map(messageToResult);

      // Merge with local results, dedup by message ID
      if (isSameChannel) {
        const currentResults = useNavigatorStore.getState().results;
        const seen = new Set(currentResults.map((r) => r.message.id));
        const newResults = apiResults.filter((r) => !seen.has(r.message.id));
        const merged = [...currentResults, ...newResults].sort(
          (a, b) =>
            new Date(b.message.createdAt).getTime() -
            new Date(a.message.createdAt).getTime(),
        );
        useNavigatorStore.getState().setResults(merged);
      } else {
        useNavigatorStore.getState().setResults(apiResults);
      }

      useNavigatorStore.setState({
        isLoading: false,
        hasMore: data.hasMore || false,
        cursor:
          apiResults.length > 0
            ? apiResults[apiResults.length - 1]!.message.createdAt
            : null,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      console.error("Navigator fetch error:", err);
      useNavigatorStore.setState({ isLoading: false });
    }
  }, [channelId, serverId, cancelPending]);

  // Trigger search when filters change
  useEffect(() => {
    if (!isOpen) return;

    performSearch();

    return () => {
      cancelPending();
    };
  }, [
    isOpen,
    filters.authorId,
    filters.channelId,
    filters.query,
    performSearch,
    cancelPending,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cancelPending();
    };
  }, [cancelPending]);
}
