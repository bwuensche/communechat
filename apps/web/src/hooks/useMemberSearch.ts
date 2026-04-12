import { useState, useEffect, useRef, useCallback } from "react";

export interface MemberSearchResult {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  nickname?: string;
}

interface UseMemberSearchOptions {
  serverId: string;
  actorType?: "human" | "agent";
  limit?: number;
  debounceMs?: number;
}

export function useMemberSearch({
  serverId,
  actorType,
  limit = 8,
  debounceMs = 200,
}: UseMemberSearchOptions): {
  query: string;
  setQuery: (q: string) => void;
  results: MemberSearchResult[];
  showDropdown: boolean;
  setShowDropdown: (show: boolean) => void;
  dropdownRef: React.RefObject<HTMLDivElement | null>;
} {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MemberSearchResult[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const fetchMembers = useCallback(
    async (trimmed: string) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      abortControllerRef.current = new AbortController();
      const signal = abortControllerRef.current.signal;

      try {
        const params = new URLSearchParams({
          q: trimmed,
          limit: String(limit),
        });
        if (actorType) params.set("actorType", actorType);
        const res = await fetch(
          `/api/v1/servers/${serverId}/members/search?${params}`,
          { credentials: "include", signal },
        );
        if (!res.ok) return;
        const data = await res.json();
        setResults(data.members || []);
        setShowDropdown(true);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setResults([]);
      }
    },
    [serverId, actorType, limit],
  );

  useEffect(() => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setShowDropdown(false);
      return;
    }

    timeoutRef.current = setTimeout(() => {
      fetchMembers(trimmed);
    }, debounceMs);

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [query, debounceMs, fetchMembers]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return {
    query,
    setQuery,
    results,
    showDropdown,
    setShowDropdown,
    dropdownRef,
  };
}
