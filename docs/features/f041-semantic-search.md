# F041: Semantic Search

**Status**: 💡 Draft | **Size**: XL | **Dependencies**: F038

## Summary

Vector embedding-based semantic search that finds messages by meaning rather than exact keyword matching. Would enable queries like "discussions about deployment strategy" to find relevant messages even without the exact words.

## Why Deferred

1. **FTS is sufficient** — for a small private server, PostgreSQL full-text search with the GIN index (added in F038) is performant and covers most search use cases.
2. **Embedding pipeline needed** — requires generating and storing vector embeddings for all messages, which is a significant infrastructure addition.
3. **No vector storage** — would need pgvector extension or a separate vector database.
4. **Model dependency** — choosing and hosting an embedding model adds operational complexity.

## Future Approach

When needed:

- Use `nomic-embed-text` via local Ollama — no external API dependency
- Store embeddings in PostgreSQL using pgvector extension
- Generate embeddings on message creation (async background job)
- Backfill existing messages in batches
- Hybrid search: combine FTS relevance with semantic similarity scores

## What Would Be Needed

- pgvector PostgreSQL extension
- Embedding model (local Ollama with nomic-embed-text recommended)
- Message embedding pipeline (on create + backfill)
- Vector similarity search queries
- Hybrid ranking (FTS + semantic scores)

## Related

- [f038-agent-apis.md](f038-agent-apis.md) - Agent APIs (FTS search)
- [f010-message-search.md](f010-message-search.md) - Current FTS search
