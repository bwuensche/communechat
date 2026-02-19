# Feature: Message Search

**ID**: F010 | **Status**: ✅ Done | **Priority**: P0 | **Size**: M

## What

Users can search through message history within a server using full-text search. Results can be filtered by channel, author, and date range, and link back to the original message in context.

## Why

- Find important information shared in past conversations
- Locate specific messages for reference or moderation
- Essential for large, active communities

## Acceptance Criteria

- [ ] Full-text search across all messages in a server
- [ ] Search respects channel permissions (only search viewable channels)
- [ ] Filter by: channel, author, date range, has:file, has:link
- [ ] Results show snippet with highlighted match and context
- [ ] Click result to jump to message in channel
- [ ] Search ranking considers recency and relevance
- [ ] Handles common typos and partial matches

## Technical Approach

### Components Affected

| Component           | Change | Details                            |
| ------------------- | ------ | ---------------------------------- |
| services/chat       | New    | Search service with PostgreSQL FTS |
| apps/gateway/routes | New    | search-routes.ts proxy             |
| packages/db/schema  | Modify | GIN index on messages.content      |
| apps/web/components | New    | SearchModal, SearchResults         |
| apps/web/stores     | New    | search.ts                          |

### Interface Contract

```typescript
// REST API
GET /servers/:id/search → SearchResults

// Query Parameters
interface SearchQuery {
  q: string;           // Search text
  channelId?: string;  // Filter by channel
  authorId?: string;   // Filter by author
  before?: string;     // ISO date
  after?: string;      // ISO date
  hasFile?: boolean;   // Has attachments
  hasLink?: boolean;   // Contains URLs
  limit?: number;      // Default 25, max 100
  offset?: number;     // Pagination
}

// Response
interface SearchResults {
  total: number;
  results: SearchResult[];
}

interface SearchResult {
  message: Message;
  highlights: string[];  // Matched snippets with <mark>
  channel: {
    id: string;
    name: string;
  };
  author: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
}

// Internal: Chat Service API
GET /search → SearchResults (called by gateway)
```

### Data Changes

Add full-text search index (already in DATA_MODEL.md spec):

```sql
-- PostgreSQL full-text search
CREATE INDEX idx_messages_content_search
  ON messages USING gin(to_tsvector('english', content));

-- Search query
SELECT * FROM messages
WHERE to_tsvector('english', content) @@ plainto_tsquery('english', $1)
  AND channel_id = ANY($2)  -- Allowed channels
ORDER BY ts_rank(to_tsvector('english', content), plainto_tsquery('english', $1)) DESC,
         created_at DESC
LIMIT $3 OFFSET $4;
```

## Test Cases

| Scenario          | Given                          | When               | Then                                |
| ----------------- | ------------------------------ | ------------------ | ----------------------------------- |
| Simple search     | Messages exist                 | Search "hello"     | Returns messages containing "hello" |
| No results        | Search term not in any message | Search "xyzabc123" | Empty results                       |
| Permission filter | User can't view #staff         | Search             | #staff messages excluded            |
| Author filter     | Filter by @alice               | Search             | Only alice's messages               |
| Date range        | Filter last 7 days             | Search             | Only recent messages                |
| Jump to message   | Click search result            | Navigation         | Scrolls to message in channel       |

## Dependencies

- **Requires**: F004 (Real-time Messaging) - messages table must exist
- **Blocks**: None

## Open Questions

- [ ] Search DMs separately from server search? (Suggestion: Yes, /dms/search)
- [ ] Minimum query length? (Suggestion: 2 characters)
- [ ] Cache recent searches? (Suggestion: No, results change frequently)
- [ ] Support advanced syntax (from:user, in:channel)? (Suggestion: Phase 2)
