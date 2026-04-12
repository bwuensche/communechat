# Feature: [Name]

**ID**: F0XX | **Status**: 📋 Ready | **Priority**: P0 | **Size**: S/M/L

## What

[2-3 sentences: user-facing behavior]

## Why

[Business/user value]

## Acceptance Criteria

- [ ] [Testable criterion 1]
- [ ] [Testable criterion 2]
- [ ] [Edge case handling]

## Technical Approach

### Components Affected

| Component | Change     | Details       |
| --------- | ---------- | ------------- |
| [name]    | New/Modify | [description] |

### Interface Contract

```typescript
// Public interfaces - implementation MUST match
```

### Data Changes

[Schema changes, migrations needed]

## Test Cases

Categorize test cases across four dimensions. Not every feature needs all four — include what's relevant.

### Functional (always)

| Scenario   | Given     | When     | Then             |
| ---------- | --------- | -------- | ---------------- |
| Happy path | [context] | [action] | [result]         |
| Edge case  | [context] | [action] | [result]         |
| Error case | [context] | [action] | [expected error] |

### Integration (M/L features, or S-size with DB/cross-service)

| Scenario          | Services Involved | Assertion                     |
| ----------------- | ----------------- | ----------------------------- |
| [End-to-end flow] | [gateway, DB]     | [Data persisted and returned] |
| [Cross-service]   | [gateway, chat]   | [Event propagated correctly]  |

### Security (any feature with new endpoints or permission logic)

| Scenario          | Attack Vector       | Expected Response |
| ----------------- | ------------------- | ----------------- |
| Unauthenticated   | No auth cookie      | 401               |
| Wrong role        | Member, not admin   | 403               |
| Invalid input     | Oversized/malformed | 400               |
| Resource boundary | Other user's data   | 403 or 404        |

### Performance (features with list endpoints, batch ops, or caching)

| Scenario          | Structural Assertion                         |
| ----------------- | -------------------------------------------- |
| [List N items]    | [Single query, response includes all N]      |
| [Repeated access] | [Underlying call made once, cache hit after] |

## Dependencies

- **Requires**: [Feature IDs this depends on]
- **Blocks**: [Feature IDs that depend on this]

## ADR References

_List any Architecture Decision Records relevant to this feature's design choices. Link from `../adr/NNN-title.md`._

- _Example: [ADR-011: API Token Auth Design](../adr/011-api-token-auth-design.md) — chose SHA-256 over bcrypt for token storage_

## Open Questions

- [ ] [Unresolved items that need clarification]
