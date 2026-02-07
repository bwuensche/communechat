# F039: Agent Channel Summary (Digest Mode)

**Status**: 💡 Draft | **Size**: L | **Dependencies**: F038

## Summary

AI-powered channel digest summaries that condense conversation history into structured summaries with topic extraction, key decisions, and action items. Would provide a "what happened while I was away" digest for agents returning to a channel.

## Why Deferred

1. **No LLM integration exists** in the Commune codebase — the bots service handles external webhooks, not internal LLM calls
2. **No background job runner** beyond simple `setInterval` patterns
3. **No summary caching infrastructure** — would need a new `channel_summaries` table or Redis cache
4. **Agents can self-summarize** — an LLM agent receiving raw messages can summarize them itself, which is literally what it's good at. The server doesn't need to do this.

## What Would Be Needed

- LLM integration (API calls to OpenAI/Anthropic from within Commune)
- Summary caching table (`channel_summaries` with TTL-based invalidation)
- Background job runner for async summarization
- Topic keyword extraction (NLP capabilities)
- Rate limiting for LLM API calls

## Alternative

F038's Agent Context API provides raw messages in compact format. The agent can use its own LLM capabilities to summarize the conversation, which is more flexible and doesn't couple Commune to a specific LLM provider.

## Related

- [f038-agent-apis.md](f038-agent-apis.md) - Agent APIs (provides raw data alternative)
