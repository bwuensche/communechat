/**
 * Navigator Store Tests (F046: Message Navigator)
 */

import { describe, it, expect, beforeEach } from "vitest";
import { useNavigatorStore } from "./navigator";

describe("navigator store", () => {
  beforeEach(() => {
    useNavigatorStore.getState().reset();
  });

  describe("open", () => {
    it("should set isOpen to true with initial filters", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");

      const state = useNavigatorStore.getState();
      expect(state.isOpen).toBe(true);
      expect(state.filters.channelId).toBe("ch-1");
      expect(state.filters.authorId).toBe("user-1");
      expect(state.filters.authorName).toBe("Alice");
    });

    it("should reset results, selectedIndex, and cursor", () => {
      // Set some prior state
      useNavigatorStore.setState({
        results: [
          {
            message: {
              id: "m1",
              channelId: "ch-1",
              content: "test",
              createdAt: "2025-01-01T00:00:00Z",
              editedAt: null,
            },
            author: {
              id: "u1",
              username: "alice",
              displayName: "Alice",
              avatarUrl: null,
            },
          },
        ],
        selectedIndex: 5,
        cursor: "some-cursor",
        hasMore: true,
        isLoading: true,
      });

      useNavigatorStore.getState().open("ch-2", "user-2", "Bob");

      const state = useNavigatorStore.getState();
      expect(state.results).toEqual([]);
      expect(state.selectedIndex).toBe(0);
      expect(state.cursor).toBeNull();
      expect(state.hasMore).toBe(false);
      expect(state.isLoading).toBe(false);
    });
  });

  describe("close", () => {
    it("should reset to initial state", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().close();

      const state = useNavigatorStore.getState();
      expect(state.isOpen).toBe(false);
      expect(state.filters).toEqual({});
      expect(state.results).toEqual([]);
      expect(state.selectedIndex).toBe(0);
    });
  });

  describe("setQuery", () => {
    it("should set query in filters", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().setQuery("hello world");

      expect(useNavigatorStore.getState().filters.query).toBe("hello world");
    });

    it("should reset selectedIndex to 0", () => {
      useNavigatorStore.setState({ selectedIndex: 3 });
      useNavigatorStore.getState().setQuery("test");

      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });

    it("should set query to undefined for empty string", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().setQuery("something");
      useNavigatorStore.getState().setQuery("");

      expect(useNavigatorStore.getState().filters.query).toBeUndefined();
    });

    it("should preserve other filters when setting query", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().setQuery("search term");

      const { filters } = useNavigatorStore.getState();
      expect(filters.authorId).toBe("user-1");
      expect(filters.authorName).toBe("Alice");
      expect(filters.channelId).toBe("ch-1");
      expect(filters.query).toBe("search term");
    });
  });

  describe("addAuthorFilter", () => {
    it("should set authorId and authorName", () => {
      useNavigatorStore.getState().addAuthorFilter("user-2", "Bob");

      const { filters } = useNavigatorStore.getState();
      expect(filters.authorId).toBe("user-2");
      expect(filters.authorName).toBe("Bob");
    });

    it("should reset selectedIndex to 0", () => {
      useNavigatorStore.setState({ selectedIndex: 5 });
      useNavigatorStore.getState().addAuthorFilter("user-2", "Bob");

      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });

    it("should preserve other filters", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().setQuery("test");
      useNavigatorStore.getState().addAuthorFilter("user-2", "Bob");

      const { filters } = useNavigatorStore.getState();
      expect(filters.channelId).toBe("ch-1");
      expect(filters.query).toBe("test");
      expect(filters.authorId).toBe("user-2");
      expect(filters.authorName).toBe("Bob");
    });
  });

  describe("addChannelFilter", () => {
    it("should set channelId and channelName", () => {
      useNavigatorStore.getState().addChannelFilter("ch-2", "general");

      const { filters } = useNavigatorStore.getState();
      expect(filters.channelId).toBe("ch-2");
      expect(filters.channelName).toBe("general");
    });

    it("should reset selectedIndex to 0", () => {
      useNavigatorStore.setState({ selectedIndex: 5 });
      useNavigatorStore.getState().addChannelFilter("ch-2", "general");

      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });

    it("should preserve other filters", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().setQuery("test");
      useNavigatorStore.getState().addChannelFilter("ch-2", "random");

      const { filters } = useNavigatorStore.getState();
      expect(filters.authorId).toBe("user-1");
      expect(filters.query).toBe("test");
      expect(filters.channelId).toBe("ch-2");
      expect(filters.channelName).toBe("random");
    });
  });

  describe("removeFilter", () => {
    it("should remove authorId and authorName", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().removeFilter("authorId");

      const { filters } = useNavigatorStore.getState();
      expect(filters.authorId).toBeUndefined();
      expect(filters.authorName).toBeUndefined();
      expect(filters.channelId).toBe("ch-1");
    });

    it("should remove channelId and channelName", () => {
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().addChannelFilter("ch-2", "general");
      useNavigatorStore.getState().removeFilter("channelId");

      const { filters } = useNavigatorStore.getState();
      expect(filters.channelId).toBeUndefined();
      expect(filters.channelName).toBeUndefined();
      expect(filters.authorId).toBe("user-1");
    });

    it("should remove query", () => {
      useNavigatorStore.getState().setQuery("hello");
      useNavigatorStore.getState().removeFilter("query");

      expect(useNavigatorStore.getState().filters.query).toBeUndefined();
    });

    it("should reset selectedIndex to 0", () => {
      useNavigatorStore.setState({ selectedIndex: 4 });
      useNavigatorStore.getState().removeFilter("query");

      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });
  });

  describe("setSelectedIndex", () => {
    it("should set the selectedIndex", () => {
      useNavigatorStore.getState().setSelectedIndex(7);
      expect(useNavigatorStore.getState().selectedIndex).toBe(7);
    });
  });

  describe("moveSelection", () => {
    const mockResults = [
      {
        message: {
          id: "m1",
          channelId: "ch-1",
          content: "first",
          createdAt: "2025-01-01T00:00:00Z",
          editedAt: null,
        },
        author: {
          id: "u1",
          username: "alice",
          displayName: "Alice",
          avatarUrl: null,
        },
      },
      {
        message: {
          id: "m2",
          channelId: "ch-1",
          content: "second",
          createdAt: "2025-01-01T00:01:00Z",
          editedAt: null,
        },
        author: {
          id: "u2",
          username: "bob",
          displayName: "Bob",
          avatarUrl: null,
        },
      },
      {
        message: {
          id: "m3",
          channelId: "ch-1",
          content: "third",
          createdAt: "2025-01-01T00:02:00Z",
          editedAt: null,
        },
        author: {
          id: "u3",
          username: "charlie",
          displayName: "Charlie",
          avatarUrl: null,
        },
      },
    ];

    it("should increment selectedIndex with dir=1", () => {
      useNavigatorStore.setState({ results: mockResults, selectedIndex: 0 });
      useNavigatorStore.getState().moveSelection(1);

      expect(useNavigatorStore.getState().selectedIndex).toBe(1);
    });

    it("should decrement selectedIndex with dir=-1", () => {
      useNavigatorStore.setState({ results: mockResults, selectedIndex: 2 });
      useNavigatorStore.getState().moveSelection(-1);

      expect(useNavigatorStore.getState().selectedIndex).toBe(1);
    });

    it("should wrap around to end when moving up from index 0", () => {
      useNavigatorStore.setState({ results: mockResults, selectedIndex: 0 });
      useNavigatorStore.getState().moveSelection(-1);

      expect(useNavigatorStore.getState().selectedIndex).toBe(2);
    });

    it("should wrap around to start when moving down from last index", () => {
      useNavigatorStore.setState({ results: mockResults, selectedIndex: 2 });
      useNavigatorStore.getState().moveSelection(1);

      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });

    it("should not change index when results are empty", () => {
      useNavigatorStore.setState({ results: [], selectedIndex: 0 });
      useNavigatorStore.getState().moveSelection(1);

      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });

    it("should handle single result wrapping correctly", () => {
      useNavigatorStore.setState({
        results: [mockResults[0]!],
        selectedIndex: 0,
      });

      useNavigatorStore.getState().moveSelection(1);
      expect(useNavigatorStore.getState().selectedIndex).toBe(0);

      useNavigatorStore.getState().moveSelection(-1);
      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });
  });

  describe("setResults", () => {
    const mockResults = [
      {
        message: {
          id: "m1",
          channelId: "ch-1",
          content: "test",
          createdAt: "2025-01-01T00:00:00Z",
          editedAt: null,
        },
        author: {
          id: "u1",
          username: "alice",
          displayName: "Alice",
          avatarUrl: null,
        },
      },
    ];

    it("should set results and reset selectedIndex to 0", () => {
      useNavigatorStore.setState({ selectedIndex: 5 });
      useNavigatorStore.getState().setResults(mockResults);

      const state = useNavigatorStore.getState();
      expect(state.results).toEqual(mockResults);
      expect(state.selectedIndex).toBe(0);
    });

    it("should replace existing results", () => {
      useNavigatorStore.getState().setResults(mockResults);
      const newResults = [
        {
          message: {
            id: "m2",
            channelId: "ch-2",
            content: "new",
            createdAt: "2025-01-02T00:00:00Z",
            editedAt: null,
          },
          author: {
            id: "u2",
            username: "bob",
            displayName: "Bob",
            avatarUrl: null,
          },
        },
      ];
      useNavigatorStore.getState().setResults(newResults);

      expect(useNavigatorStore.getState().results).toEqual(newResults);
      expect(useNavigatorStore.getState().results).toHaveLength(1);
    });
  });

  describe("appendResults", () => {
    const result1 = {
      message: {
        id: "m1",
        channelId: "ch-1",
        content: "first",
        createdAt: "2025-01-01T00:00:00Z",
        editedAt: null,
      },
      author: {
        id: "u1",
        username: "alice",
        displayName: "Alice",
        avatarUrl: null,
      },
    };

    const result2 = {
      message: {
        id: "m2",
        channelId: "ch-1",
        content: "second",
        createdAt: "2025-01-01T00:01:00Z",
        editedAt: null,
      },
      author: {
        id: "u2",
        username: "bob",
        displayName: "Bob",
        avatarUrl: null,
      },
    };

    it("should append to existing results", () => {
      useNavigatorStore.getState().setResults([result1]);
      useNavigatorStore.getState().appendResults([result2]);

      const { results } = useNavigatorStore.getState();
      expect(results).toHaveLength(2);
      expect(results[0]!.message.id).toBe("m1");
      expect(results[1]!.message.id).toBe("m2");
    });

    it("should not reset selectedIndex", () => {
      useNavigatorStore.setState({
        results: [result1],
        selectedIndex: 0,
      });
      useNavigatorStore.getState().setSelectedIndex(0);
      useNavigatorStore.getState().appendResults([result2]);

      // selectedIndex should remain unchanged
      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });

    it("should handle appending to empty results", () => {
      useNavigatorStore.getState().appendResults([result1]);

      expect(useNavigatorStore.getState().results).toHaveLength(1);
      expect(useNavigatorStore.getState().results[0]!.message.id).toBe("m1");
    });
  });

  describe("reset", () => {
    it("should return to initial state", () => {
      // Modify everything
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      useNavigatorStore.getState().setQuery("hello");
      useNavigatorStore.getState().setResults([
        {
          message: {
            id: "m1",
            channelId: "ch-1",
            content: "test",
            createdAt: "2025-01-01T00:00:00Z",
            editedAt: null,
          },
          author: {
            id: "u1",
            username: "alice",
            displayName: "Alice",
            avatarUrl: null,
          },
        },
      ]);
      useNavigatorStore.setState({
        hasMore: true,
        cursor: "abc",
        isLoading: true,
      });

      useNavigatorStore.getState().reset();

      const state = useNavigatorStore.getState();
      expect(state.isOpen).toBe(false);
      expect(state.filters).toEqual({});
      expect(state.results).toEqual([]);
      expect(state.selectedIndex).toBe(0);
      expect(state.isLoading).toBe(false);
      expect(state.hasMore).toBe(false);
      expect(state.cursor).toBeNull();
    });
  });

  describe("combined workflows", () => {
    it("should handle typical search flow: open, set query, get results, navigate", () => {
      // Open navigator
      useNavigatorStore.getState().open("ch-1", "user-1", "Alice");
      expect(useNavigatorStore.getState().isOpen).toBe(true);

      // Type a query
      useNavigatorStore.getState().setQuery("meeting notes");
      expect(useNavigatorStore.getState().filters.query).toBe("meeting notes");

      // Results arrive
      const results = [
        {
          message: {
            id: "m1",
            channelId: "ch-1",
            content: "meeting notes for Monday",
            createdAt: "2025-01-01T00:00:00Z",
            editedAt: null,
          },
          author: {
            id: "user-1",
            username: "alice",
            displayName: "Alice",
            avatarUrl: null,
          },
          highlights: ["<mark>meeting notes</mark> for Monday"],
        },
        {
          message: {
            id: "m2",
            channelId: "ch-1",
            content: "meeting notes for Tuesday",
            createdAt: "2025-01-02T00:00:00Z",
            editedAt: null,
          },
          author: {
            id: "user-1",
            username: "alice",
            displayName: "Alice",
            avatarUrl: null,
          },
          highlights: ["<mark>meeting notes</mark> for Tuesday"],
        },
      ];
      useNavigatorStore.getState().setResults(results);
      expect(useNavigatorStore.getState().results).toHaveLength(2);
      expect(useNavigatorStore.getState().selectedIndex).toBe(0);

      // Navigate down
      useNavigatorStore.getState().moveSelection(1);
      expect(useNavigatorStore.getState().selectedIndex).toBe(1);

      // Close
      useNavigatorStore.getState().close();
      expect(useNavigatorStore.getState().isOpen).toBe(false);
      expect(useNavigatorStore.getState().results).toEqual([]);
    });

    it("should handle filter changes resetting selection", () => {
      const results = [
        {
          message: {
            id: "m1",
            channelId: "ch-1",
            content: "test",
            createdAt: "2025-01-01T00:00:00Z",
            editedAt: null,
          },
          author: {
            id: "u1",
            username: "alice",
            displayName: "Alice",
            avatarUrl: null,
          },
        },
        {
          message: {
            id: "m2",
            channelId: "ch-1",
            content: "test 2",
            createdAt: "2025-01-01T00:01:00Z",
            editedAt: null,
          },
          author: {
            id: "u2",
            username: "bob",
            displayName: "Bob",
            avatarUrl: null,
          },
        },
      ];

      useNavigatorStore.getState().setResults(results);
      useNavigatorStore.getState().moveSelection(1);
      expect(useNavigatorStore.getState().selectedIndex).toBe(1);

      // Changing author resets selectedIndex
      useNavigatorStore.getState().addAuthorFilter("u3", "Charlie");
      expect(useNavigatorStore.getState().selectedIndex).toBe(0);

      // Set results and navigate again
      useNavigatorStore.getState().setResults(results);
      useNavigatorStore.getState().moveSelection(1);
      expect(useNavigatorStore.getState().selectedIndex).toBe(1);

      // Changing channel resets selectedIndex
      useNavigatorStore.getState().addChannelFilter("ch-2", "random");
      expect(useNavigatorStore.getState().selectedIndex).toBe(0);
    });
  });
});
