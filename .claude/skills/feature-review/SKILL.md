---
name: feature-review
description: Review feature implementations against security, UX, code quality, testing, documentation, architecture, performance, and observability. Provides an overall grade (A-F) with weighted dimensions and actionable findings. Use after implementing a feature to ensure production readiness.
---

Review a feature implementation against key quality dimensions for professional software. Provides graded scores, identifies critical issues, and generates actionable next steps.

## Arguments

Required:

- Feature ID (e.g., `F011`, `f011`, `011`) - The feature to review

## Execution Steps

### 1. Load Feature Context

1. **Parse the feature ID** (normalize to FXXX format)

2. **Load the feature spec** from `docs/features/fXXX-*.md`:
   - Extract acceptance criteria
   - Extract components affected
   - Extract interface contract
   - Extract data changes
   - Extract test cases
   - Extract files created/modified

3. **If files not listed**, search for implementation files:
   - `services/*/src/**/*{feature-keyword}*`
   - `apps/*/src/**/*{feature-keyword}*`
   - `packages/*/src/**/*{feature-keyword}*`

### 2. Review Each Dimension

#### 2.1 Security (22% weight)

| Check            | What to Look For                       | Pass Criteria                                             |
| ---------------- | -------------------------------------- | --------------------------------------------------------- |
| Input validation | Zod schemas on endpoints               | All POST/PATCH/PUT/DELETE use `zValidator()`              |
| SQL injection    | Raw SQL usage                          | Parameterized queries only, no string interpolation       |
| XSS prevention   | `dangerouslySetInnerHTML`, `innerHTML` | None, or properly sanitized                               |
| CSRF protection  | POST requests include token            | All state-changing requests use `getCsrfToken()`          |
| Auth/authz       | Protected routes                       | `authMiddleware` on routes, permission checks in handlers |
| Secret exposure  | Hardcoded keys/tokens                  | No hardcoded secrets, env vars used                       |
| Rate limiting    | Abuse-prone endpoints                  | Rate limits on sensitive endpoints                        |
| Secure defaults  | Default configs                        | Fail-closed, no insecure fallbacks                        |

**Files to check**:

- `apps/gateway/src/routes/*-routes.ts`
- `apps/gateway/src/middleware/`
- `services/*/src/routes/*.ts`
- Feature-specific handlers and services

**Score rubric**:

- **10**: All checks pass, security patterns exemplary
- **7-9**: Minor issues (missing rate limit on low-risk endpoint)
- **4-6**: Moderate issues (missing validation on some inputs)
- **1-3**: Critical issues (SQL injection, auth bypass, secret exposure)

#### 2.2 UX Quality (18% weight)

| Check              | What to Look For                  | Pass Criteria                                    |
| ------------------ | --------------------------------- | ------------------------------------------------ |
| Design system      | Hardcoded colors/fonts/spacing    | All styling uses `var(--*)` tokens               |
| ARIA               | Modal/dialog/interactive elements | `role`, `aria-label`, `aria-describedby` present |
| Keyboard           | Focus management, shortcuts       | Tab order logical, Escape closes modals          |
| Loading states     | Async operations                  | Loading indicators for all async actions         |
| Error states       | API failures, validation errors   | User-friendly messages, not raw errors           |
| Responsiveness     | Layout at different widths        | Responsive design or graceful degradation        |
| Optimistic updates | Real-time features                | Nonce-based updates with rollback                |

**Anti-patterns** (see `apps/web/CLAUDE.md` for full forbidden patterns list):

- Browser `prompt()`, `alert()`, `confirm()` instead of modals
- Hardcoded hex colors (`#10b981`) instead of `var(--color-*)`
- Generic fonts (Inter, Arial, Roboto) instead of `var(--font-*)`

**Score rubric**:

- **10**: Full design system compliance, excellent accessibility
- **7-9**: Minor issues (missing ARIA on low-impact elements)
- **4-6**: Moderate issues (some hardcoded styling, missing loading states)
- **1-3**: Major issues (inaccessible modals, no error handling, browser prompts)

#### 2.3 Code Quality (13% weight)

| Check                 | What to Look For             | Pass Criteria                          |
| --------------------- | ---------------------------- | -------------------------------------- |
| TypeScript strictness | `any` usage, missing types   | No `any`, explicit return types        |
| Naming conventions    | File/function/variable names | Follows CONVENTIONS.md patterns        |
| Error handling        | Try/catch, Result types      | Typed errors, proper propagation       |
| Code organization     | File structure, imports      | Follows module structure, import order |
| DRY principle         | Duplicated code              | Shared utilities used appropriately    |

**Anti-patterns from LEARNINGS.md**:

- L009: `import type` for runtime constants
- L005: Missing `index.ts` exports
- L001: BigInt serialization issues

**Score rubric**:

- **10**: Exemplary TypeScript, clean architecture
- **7-9**: Minor issues (one `any`, verbose but correct)
- **4-6**: Moderate issues (several `any`, inconsistent naming)
- **1-3**: Major issues (missing types, poor structure)

#### 2.4 Testing (13% weight)

| Check              | What to Look For     | Pass Criteria                        |
| ------------------ | -------------------- | ------------------------------------ |
| Unit test coverage | `*.test.ts` files    | Key service functions tested         |
| Integration tests  | `tests/integration/` | API endpoints have integration tests |
| Edge cases         | Error scenarios      | Error conditions tested              |
| BDD-style naming   | Test descriptions    | Clear `describe`/`it` names          |
| Test isolation     | Shared state         | Tests don't depend on each other     |

**Score rubric**:

- **10**: Comprehensive coverage, edge cases, clear naming
- **7-9**: Good coverage, missing some edge cases
- **4-6**: Basic happy path tests only
- **1-3**: Minimal or no tests

#### 2.5 Architecture (10% weight)

| Check                  | What to Look For             | Pass Criteria                         |
| ---------------------- | ---------------------------- | ------------------------------------- |
| Separation of concerns | Service/route/handler layers | Clear boundaries                      |
| Query optimization     | N+1 queries, batch loading   | Batch queries used                    |
| Proper patterns        | Result types, event handling | Follows documented patterns           |
| No anti-patterns       | Direct DB in routes          | Database access through service layer |
| Scalability            | Single points of failure     | Stateless where possible              |

**Anti-patterns from LEARNINGS.md (L006)**:

- N+1 queries: Individual queries in `Promise.all()` instead of `inArray()` + `groupBy()`

**Score rubric**:

- **10**: Clean architecture, optimal queries
- **7-9**: Minor issues (one suboptimal query)
- **4-6**: Moderate issues (N+1 on some endpoints)
- **1-3**: Major issues (no separation, severe N+1)

#### 2.6 Performance (9% weight)

| Check            | What to Look For         | Pass Criteria                               |
| ---------------- | ------------------------ | ------------------------------------------- |
| Bundle impact    | Large dependencies added | No unnecessary deps, code splitting         |
| Query efficiency | Database indexes         | Queries use indexed columns                 |
| Memoization      | Expensive computations   | `useMemo`, `useCallback` for expensive ops  |
| Lazy loading     | Large components         | Dynamic imports for routes/heavy components |
| Caching          | Repeated data fetches    | Appropriate caching strategies              |

**Anti-patterns from LEARNINGS.md (L010)**:

- Missing `useMemo` for arrays causing infinite loops in hooks

**Score rubric**:

- **10**: Optimal performance patterns
- **7-9**: Minor issues (missing memoization on low-impact)
- **4-6**: Moderate issues (missing indexes, no lazy loading)
- **1-3**: Major issues (large bundle impact, no optimization)

#### 2.7 Observability (10% weight)

Cross-reference against [docs/concepts/observability.md](../../../docs/concepts/observability.md) and [docs/concepts/logging.md](../../../docs/concepts/logging.md).

| Check                     | What to Look For                                | Pass Criteria                                                                                     |
| ------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Observability Plan exists | Feature spec has "Observability Plan" section   | Present, or explicit "no new signals" statement                                                   |
| Logger usage              | `console.log/error/warn` in production code     | None — all logs use `getLogger()` or a pre-built LogTape logger                                   |
| Logger choice             | Which pre-built logger is used                  | Appropriate for context (wsLog for WS, authLog for auth, pubsubLog for pub/sub, etc.)             |
| Metric naming             | New `registerCounter`/`Histogram`/`Gauge` calls | Follow `commune_*` / `commune_admin_*` prefix rules from observability.md                         |
| Label cardinality         | Metric label sets                               | Bounded — no per-user, per-message, per-channel, per-request labels; server/type/status only      |
| Signal choice             | Log vs metric vs audit for each observation     | Matches decision framework (metric for rates/thresholds, log for debug context, audit for actors) |
| Important logs documented | New error/warn logs on critical paths           | Added to `docs/concepts/observability.md` "important logs to monitor" if broadly useful           |
| Metrics documented        | New metrics                                     | Added to `docs/concepts/observability.md` reference table with name, type, labels, purpose        |

**Anti-patterns** (from observability.md):

- Per-user/per-message label cardinality (explodes TSDB)
- `console.*` bypassing LogTape (breaks log correlation)
- Using logs for what should be a metric (no aggregation, no alerting)
- Using metrics for what should be a log (loses context)
- Adding a counter without documenting it in the reference table

**Score rubric**:

- **10**: Observability Plan followed exactly, metrics well-named and bounded, important logs documented
- **7-9**: Minor gaps (one undocumented metric, one missing log entry)
- **4-6**: Moderate issues (wrong logger choice, label cardinality risk, missing plan)
- **1-3**: Major issues (console.\* usage, unbounded cardinality, no instrumentation on critical path)

#### 2.8 Documentation (5% weight)

| Check                              | What to Look For              | Pass Criteria                                     |
| ---------------------------------- | ----------------------------- | ------------------------------------------------- |
| Feature spec complete              | Status, acceptance criteria   | All sections filled, status accurate              |
| Relevant `components/*.md` updated | API endpoints documented      | REST/WebSocket events in correct service file     |
| Relevant `data-model/*.md` updated | Schema changes (migrations)   | New tables/columns/indexes in correct domain file |
| WHATS_NEW.md entry                 | Significant changes logged    | Entry for feature completion                      |
| Implementation notes               | Complex behavior              | Non-obvious decisions documented                  |
| ADR created                        | Architectural decisions made  | ADR exists if triggers met (see below)            |
| Concept doc created                | Reusable patterns implemented | Concept doc exists if triggers met                |

**ADR Required When** (check `docs/adr/`):

- Added new external dependency or service
- Changed module structure or added new packages
- Chose between multiple valid technical approaches with trade-offs
- Deviated from an existing pattern for good reasons

**Concept Doc Required When** (check `docs/concepts/`):

- Implemented a complex pattern that will be reused
- Built something requiring understanding beyond reading the code
- Created abstractions other features will depend on

**`data-model/*.md` Update Required When** (pick the relevant domain file via [DATA_MODEL.md index]):

- Added new database tables
- Added/modified columns in existing tables
- Added/modified indexes
- Changed relationships between tables
- Added new enum types or constraints

**Score rubric**:

- **10**: Comprehensive documentation, ADRs/concepts created where needed
- **7-9**: Minor gaps (missing implementation note, optional concept doc)
- **4-6**: Moderate gaps (API not documented, missing required ADR)
- **1-3**: Major gaps (spec incomplete, DATA_MODEL outdated, no ADR for major decision)

### 3. Calculate Overall Grade

**Weighted formula**:

```
Score = (Security × 0.22) + (UX × 0.18) + (Code × 0.13) +
        (Testing × 0.13) + (Architecture × 0.10) +
        (Performance × 0.09) + (Observability × 0.10) +
        (Documentation × 0.05)
```

| Score Range | Grade | Description                                |
| ----------- | ----- | ------------------------------------------ |
| 9.0 - 10.0  | **A** | Excellent - Production ready               |
| 8.0 - 8.9   | **B** | Good - Minor improvements recommended      |
| 7.0 - 7.9   | **C** | Satisfactory - Several improvements needed |
| 6.0 - 6.9   | **D** | Needs Work - Significant issues            |
| Below 6.0   | **F** | Failing - Critical issues, not ready       |

### 4. Cross-Reference Standards

Before finalizing, verify against existing standards:

1. **CONVENTIONS.md**: TypeScript patterns, naming, import order, error handling
2. **LEARNINGS.md**: No repeated anti-patterns (N+1, CSRF, memoization)
3. **Design System**: Only `var(--color-*)`, `var(--space-*)`, `var(--font-*)` tokens
4. **Security ESLint**: Run `pnpm lint` and note security warnings

### 5. Generate Report

```markdown
# Feature Review: FXXX - [Feature Name]

**Review Date**: [date]
**Feature Status**: [status from spec]
**Files Reviewed**: [count]

## Overall Grade: [A-F]

**Weighted Score**: [X.X]/10.0

## Dimension Scores

| Dimension     | Score  | Weight | Weighted |
| ------------- | ------ | ------ | -------- |
| Security      | [X]/10 | 22%    | [X.XX]   |
| UX Quality    | [X]/10 | 18%    | [X.XX]   |
| Code Quality  | [X]/10 | 13%    | [X.XX]   |
| Testing       | [X]/10 | 13%    | [X.XX]   |
| Architecture  | [X]/10 | 10%    | [X.XX]   |
| Performance   | [X]/10 | 9%     | [X.XX]   |
| Observability | [X]/10 | 10%    | [X.XX]   |
| Documentation | [X]/10 | 5%     | [X.XX]   |

## Critical Issues (Must Fix)

1. **[SECURITY]** [Issue]
   - **Location**: `path/to/file.ts:line`
   - **Risk**: [What could go wrong]
   - **Fix**: [Specific remediation]

## High Priority Improvements

1. **[CATEGORY]** [Issue]
   - **Location**: `path/to/file.ts`
   - **Recommendation**: [Suggested approach]

## Recommendations (Nice to Have)

1. **[CATEGORY]** [Suggestion]

## Exemplary Patterns

1. **[CATEGORY]**: [What was done well]
   - **Location**: `path/to/file.ts`
   - **Why it's good**: [Explanation]

## Standards Compliance

### CONVENTIONS.md

- [ ] TypeScript strict mode patterns: [Pass/Fail]
- [ ] Naming conventions: [Pass/Fail]
- [ ] Import order: [Pass/Fail]
- [ ] Error handling patterns: [Pass/Fail]

### LEARNINGS.md Anti-Patterns Avoided

- [ ] No N+1 queries (L006): [Pass/Fail]
- [ ] CSRF tokens on POST (L018): [Pass/Fail]
- [ ] Memoized hook deps (L010): [Pass/Fail]

### Design System Compliance (see `apps/web/CLAUDE.md`)

- [ ] Uses `var(--color-*)` tokens: [Pass/Fail]
- [ ] Uses `var(--space-*)` tokens: [Pass/Fail]
- [ ] Uses designated fonts: [Pass/Fail]

### Security ESLint

- [ ] `pnpm lint` passes: [Pass/Fail]
- [ ] No security warnings: [Pass/Fail]

### Documentation Completeness

- [ ] Relevant `data-model/*.md` updated (if schema changed): [Pass/Fail/N/A]
- [ ] ADR created (if architectural decision): [Pass/Fail/N/A]
- [ ] Concept doc created (if reusable pattern): [Pass/Fail/N/A]

## Actionable Next Steps

1. **[CRITICAL]** [Action with file and change]
2. **[HIGH]** [Action with file and change]
3. **[MEDIUM]** [Action with file and change]
```

## Token Efficiency

Target output: ~600-900 tokens. Prioritize:

- Critical issues (always include)
- High priority improvements (top 3-5)
- Exemplary patterns (1-3 examples)
- Condensed Standards Compliance
- Omit low-priority items if lengthy

## Notes

- Allow 30-60 seconds for thorough review
- For large features (20+ files), focus on core implementation
- If feature spec incomplete, note this and score Documentation accordingly
- Run `pnpm lint` and `pnpm test` as part of review when possible
- Consider running `/security-scan` for security-focused features
- Cross-reference with plan in `docs/plans/FXXX-*.md` if exists

## Related Commands

- `/docs-context FXXX` - Get reading list before implementing
- `/docs-touched` - Check which docs need updating
- `/security-scan` - Deep security analysis
- `/docs-validate` - Check documentation integrity
