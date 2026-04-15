---
name: docs-context
description: Get a prioritized reading list for a specific feature. Use before implementing a feature to understand all relevant documentation. Usage: /docs-context F011 or /docs-context f011
---

Generate a prioritized reading list of documentation relevant to a specific feature. This helps agents efficiently gather context before implementation.

## Arguments

The user should provide a feature ID in one of these formats:

- `F011`, `f011`, or `011` - Feature number
- If no argument provided, prompt for the feature ID

## Execution Steps

1. **Parse the feature ID** from the argument (normalize to FXXX format)

2. **Load the feature spec** from `docs/features/fXXX-*.md`:
   - Extract acceptance criteria
   - Extract components affected
   - Extract dependencies (**Dependencies**: field in spec header)
   - Extract any open questions

3. **Identify related documentation** by:
   - Finding dependent features (Requires field)
   - Mapping components to architecture docs
   - Finding relevant ADRs based on technology areas
   - Finding relevant concept docs based on patterns used

4. **Build prioritized output**:

```markdown
## Context for FXXX: [Feature Name]

### Priority 1: Must Read (~X min)

These docs are essential before implementing:

1. **[fXXX-feature-name.md](docs/features/fXXX-*.md)** - Feature spec
   - Status: [status] | Size: [S/M/L]
   - Key: Acceptance criteria, interface contracts

2. **[dependency-feature.md](docs/features/fYYY-*.md)** - Parent feature
   - [Why this is relevant]
   - Key sections: [specific sections to read]

3. **[data-model/[domain].md](docs/architecture/data-model/)** - Schema reference (pick relevant domain file)
   - See [DATA_MODEL.md index](docs/architecture/DATA_MODEL.md) to find the right file
   - Existing: [relevant tables]
   - You may add: [predicted schema changes]

### Priority 2: Reference as Needed (~X min)

Consult during implementation:

4. **[components/[service].md](docs/architecture/components/)** - API contracts (pick relevant service file)
   - See [COMPONENTS.md index](docs/architecture/COMPONENTS.md) to find the right file
   - Sections: [relevant sections]
   - You'll add: [predicted additions]

5. **[concept-name.md](docs/concepts/concept-name.md)** - Pattern to follow
   - [Why this pattern applies]

### Priority 3: Background Context

Helpful for understanding decisions:

6. **[ADR-XXX: Title](docs/adr/XXX-*.md)**
   - [Why this ADR is relevant]

### Module Rules (auto-loaded when editing)

Based on components affected, these CLAUDE.md files provide detailed rules:

- `apps/web/CLAUDE.md` - Design system, component structure, accessibility
- `apps/gateway/CLAUDE.md` - Route patterns, middleware, error handling
- `packages/db/CLAUDE.md` - Migration system, schema conventions
- `packages/types/CLAUDE.md` - Type conventions, barrel exports

### Related Files (code)

Based on components affected:

- `apps/gateway/src/modules/[module]/` - [what to look at]
- `apps/web/src/components/` - [what to look at]
- `packages/types/src/` - [what to look at]

### Open Questions from Spec

- [ ] [Any unresolved questions]

### Existing Plan (if any)

- [Link to docs/plans/FXXX-*.md if exists]
```

5. **Token efficiency**: Output should be ~300-500 tokens. Only include truly relevant docs.

## Relevance Mapping

Use these heuristics to determine relevance:

| Component Affected | Related Docs                                                             |
| ------------------ | ------------------------------------------------------------------------ |
| Database/Schema    | `data-model/core.md`, `data-model/messaging.md`, or relevant domain file |
| REST API           | `components/gateway.md` (REST endpoints), service-layer.md               |
| WebSocket          | `components/gateway.md` (WebSocket section), event-types.md              |
| Frontend stores    | zustand-stores.md                                                        |
| Error handling     | result-types.md                                                          |
| Permissions        | f005-roles-permissions.md                                                |
| Voice/Media        | f006/f007, INTEGRATIONS.md (LiveKit)                                     |
| Files/Upload       | f009-file-uploads.md, INTEGRATIONS.md (S3)                               |

## Notes

- Prioritize depth over breadth - list fewer docs but explain why each matters
- Always include the feature spec as Priority 1
- If the feature has no spec yet, note this and suggest creating one
- Cross-reference with BACKLOG.md for dependency status
