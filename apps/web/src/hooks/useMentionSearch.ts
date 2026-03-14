// useMentionSearch hook (F036)
// Fetches server members for @mention autocomplete

import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../lib/rpc";

export interface MemberSearchResult {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  nickname: string | null;
}

interface UseMentionSearchOptions {
  serverId: string | undefined;
  query: string;
  enabled?: boolean;
  debounceMs?: number;
}

interface UseMentionSearchResult {
  results: MemberSearchResult[];
  isLoading: boolean;
  error: string | null;
}

/**
 * Hook for searching server members for @mention autocomplete
 * Debounces requests to avoid overwhelming the server
 */
export function useMentionSearch({
  serverId,
  query,
  enabled = true,
  debounceMs = 150,
}: UseMentionSearchOptions): UseMentionSearchResult {
  const [results, setResults] = useState<MemberSearchResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchMembers = useCallback(
    async (searchQuery: string) => {
      if (!serverId) {
        setResults([]);
        return;
      }

      // Cancel previous request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      abortControllerRef.current = new AbortController();

      setIsLoading(true);
      setError(null);

      try {
        const response = await api.api.v1.servers[
          ":serverId"
        ].members.search.$get(
          {
            param: { serverId },
            query: { q: searchQuery, limit: "8" },
          },
          { init: { signal: abortControllerRef.current.signal } },
        );

        if (!response.ok) {
          throw new Error("Failed to search members");
        }

        const data = (await response.json()) as {
          members?: MemberSearchResult[];
        };
        setResults(data.members || []);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          // Request was cancelled, ignore
          return;
        }
        console.error("Member search error:", err);
        setError(err instanceof Error ? err.message : "Search failed");
        setResults([]);
      } finally {
        setIsLoading(false);
      }
    },
    [serverId],
  );

  useEffect(() => {
    // Clear previous timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }

    if (!enabled || !serverId) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    // Debounce the search
    debounceTimeoutRef.current = setTimeout(() => {
      fetchMembers(query);
    }, debounceMs);

    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, [query, enabled, serverId, debounceMs, fetchMembers]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, []);

  return { results, isLoading, error };
}
