---
name: docs-quality
description: Score documentation effectiveness - test if an agent can understand the system from docs alone. Use for monthly reviews.
---

Evaluate documentation quality by scoring completeness, clarity, and testing whether an agent could understand the system from documentation alone.

## Arguments

Optional:

- Focus area (e.g., "messaging", "auth", "voice", "frontend")
- If omitted, evaluate overall documentation

## Execution Steps

1. **Score each documentation category**:

| Category     | Criteria                                                               |
| ------------ | ---------------------------------------------------------------------- |
| Architecture | Diagrams present, interfaces defined, data model complete              |
| Features     | Acceptance criteria clear, components listed, dependencies mapped      |
| ADRs         | Context explains problem, alternatives considered, consequences listed |
| Concepts     | Pattern explained, when to use clear, examples provided                |
| Workflow     | Entry points clear, steps actionable, triggers documented              |

2. **Test comprehension** - Can an agent answer these questions from docs?

| Question                             | Expected Source                                             | Rating         |
| ------------------------------------ | ----------------------------------------------------------- | -------------- |
| How do I send a message?             | f004, `components/gateway.md`, `components/chat-service.md` | Yes/Partial/No |
| How are permissions computed?        | f005, `data-model/permissions.md`                           | Yes/Partial/No |
| How do I add a new service?          | ADR-001, DEPENDENCIES                                       | Yes/Partial/No |
| What's the deployment process?       | [should be in docs]                                         | Yes/Partial/No |
| How do I run tests?                  | CLAUDE.md                                                   | Yes/Partial/No |
| Where is auth handled?               | f001, `components/gateway.md` (auth section)                | Yes/Partial/No |
| How do WebSocket events work?        | `components/gateway.md` (WebSocket section)                 | Yes/Partial/No |
| Can agent find the right split file? | COMPONENTS.md index, DATA_MODEL.md index                    | Yes/Partial/No |

3. **Identify coverage gaps**:
   - Code without documentation
   - Patterns used but not documented
   - Complex logic without explanation

4. **Generate quality report**:

```markdown
## Documentation Quality Report

### Overall Score: [X]/100

### Category Scores

| Category     | Score   | Notes        |
| ------------ | ------- | ------------ |
| Architecture | [X]/100 | [brief note] |
| Features     | [X]/100 | [brief note] |
| ADRs         | [X]/100 | [brief note] |
| Concepts     | [X]/100 | [brief note] |
| Workflow     | [X]/100 | [brief note] |

### Comprehension Test Results

| Question                       | Answerable? | Source Doc                    |
| ------------------------------ | ----------- | ----------------------------- |
| How do I send a message?       | Yes         | f004, `components/gateway.md` |
| How are permissions computed?  | Yes         | f005, service-layer.md        |
| How do I add a new service?    | Partial     | ADR-001 (missing guide)       |
| What's the deployment process? | No          | Not documented                |
| ...                            |             |                               |

**Comprehension Score**: [X]/[Y] questions answerable

### Coverage Gaps

**Code without documentation:**

- `apps/gateway/src/middleware/rate-limit.ts` - Rate limiting logic undocumented
- `packages/utils/src/validation.ts` - Validation helpers not in concepts

**Patterns used but not documented:**

- Retry logic in API calls
- Error boundary handling in frontend

### Freshness

| Metric                       | Value   |
| ---------------------------- | ------- |
| Docs updated in last 7 days  | [X]     |
| Docs not updated in 30+ days | [Y]     |
| Stale feature docs           | [count] |

### Recommendations

**High Impact** (do first):

1. [Most impactful improvement]
2. [Second priority]

**Medium Impact**: 3. [Moderate priority] 4. [Moderate priority]

**Low Impact** (nice to have): 5. [Minor improvement]

### Trend (if previous reports exist)

- Previous score: [X]
- Current score: [Y]
- Change: [+/-Z]
```

5. **Token efficiency**: Output should be ~350-500 tokens.

## Scoring Rubric

| Score Range | Meaning                                 |
| ----------- | --------------------------------------- |
| 90-100      | Excellent - Agent can work autonomously |
| 70-89       | Good - Most questions answerable        |
| 50-69       | Fair - Significant gaps exist           |
| Below 50    | Poor - Major documentation needed       |

## Focus Area Filters

If a focus area is provided, limit evaluation to relevant docs:

| Focus       | Docs to Check                                                  |
| ----------- | -------------------------------------------------------------- |
| messaging   | f004, event-types, `components/gateway.md` (WebSocket section) |
| auth        | f001, `components/gateway.md` (auth endpoints), service-layer  |
| voice       | f006, f007, INTEGRATIONS (LiveKit)                             |
| frontend    | zustand-stores, design system, `components/web.md`             |
| permissions | f005, service-layer, `data-model/permissions.md`               |
| search      | f010, `data-model/messaging.md` (indexes)                      |

## Notes

- Run monthly or after major feature completions
- Use scores to prioritize documentation work
- Focus on high-impact gaps first
- Good docs enable parallel agent work
