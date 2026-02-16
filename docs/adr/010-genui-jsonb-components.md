# ADR-010: JSONB Storage for Component Messages

## Status

Accepted

## Context

We need to store structured interactive UI components (buttons, selects, tables, modals, etc.) on chat messages for bot/agent output. The component structure is a tree of typed blocks with nested elements — similar in shape to Slack's Block Kit or Discord's message components.

The key question: how should this component data be stored?

Options range from fully normalized relational tables (separate tables for blocks, elements, options) to a single JSONB column on the messages table. The choice affects query flexibility, write complexity, schema evolution, and read performance.

## Decision

Store the entire component tree as a single JSONB column (`components jsonb`) on the messages table. No separate tables, no normalization, no JSONB indexes.

Validation happens at the application level (Chat Service route handlers) before persistence, using a dedicated validation module with strict limits (max blocks, max elements, max text length, etc.).

The component types are defined as TypeScript interfaces in `packages/types/src/components/index.ts` — the single source of truth shared by all services and the frontend.

## Consequences

### Positive

- **Zero-migration schema evolution**: Adding new block types or properties requires only TypeScript type changes — no ALTER TABLE needed
- **Single read, single write**: Components are always read and written as a whole document — no joins, no N+1 queries
- **Matches existing pattern**: `link_previews` already uses the same JSONB column pattern on messages
- **Simple migration**: One `ALTER TABLE ADD COLUMN` — fully backward compatible with NULL default
- **Type safety**: TypeScript types + Drizzle's `.$type<ComponentMessage>()` give full compile-time safety despite JSONB storage

### Negative

- **No relational queries on components**: Cannot efficiently query "all messages with a button labeled X" without GIN indexes (not needed for v1)
- **No partial updates**: Updating one block requires rewriting the entire JSONB document (acceptable — component updates are rare and the document is small)
- **Validation is application-only**: Postgres won't reject malformed JSON that passes the JSONB type check — bad data can enter via direct DB access (mitigated by always validating before insert)

### Neutral

- JSONB adds ~0 overhead for messages without components (NULL column)
- Maximum practical component size is ~50KB (20 blocks × text limits) — well within JSONB performance range

## Alternatives Considered

### Alternative 1: Normalized Tables (blocks, elements, options)

- Pros: Relational querying, partial updates, DB-level constraints
- Cons: 3-4 new tables, complex joins on every message read, migration for every new block type, significant write complexity for creating a message with components
- Why rejected: The component tree is always read/written as a unit — normalization adds complexity without benefit

### Alternative 2: Separate component_messages Table

- Pros: Keeps messages table clean, can have its own indexes
- Cons: Extra join on every message read, two-table writes on create, no real benefit over a JSONB column
- Why rejected: The column is NULL for most messages — no overhead — and a join would slow down the hot path (message list reads)

### Alternative 3: Store in Redis / External Store

- Pros: Could support real-time component state updates
- Cons: Loses persistence guarantees, adds infrastructure dependency, complicates message loading
- Why rejected: Components are part of the message — they should share message lifecycle (delete, archive, export)

## References

- [F044: GenUI Component Messages](../features/f044-genui-component-messages.md)
- [Concept: GenUI Component System](../concepts/genui-components.md)
- Existing pattern: `link_previews jsonb` column on messages table
