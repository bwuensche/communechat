# Plan: FXXX - Feature Name

**Author**: [Agent/Human] | **Created**: YYYY-MM-DD | **Status**: Draft | In Review | Approved | Completed

## Overview

[2-3 sentences: What this plan accomplishes and why]

## Prerequisites

Before implementing, complete these steps:

- [ ] Read feature spec: [docs/features/fXXX-\*.md](link)
- [ ] Read relevant architecture: [docs/architecture/\*.md](link)
- [ ] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues
- [ ] Verify dependencies are complete: FXXX, FYYY

## Approach

### Option A: [Name] (Recommended)

**Description**: [How this approach works - 2-3 sentences]

**Pros**:

- [Advantage 1]
- [Advantage 2]

**Cons**:

- [Disadvantage 1]

**Effort**: S/M/L

### Option B: [Name]

**Description**: [Alternative approach]

**Pros**:

- [Advantage 1]

**Cons**:

- [Disadvantage 1]
- [Disadvantage 2]

**Why not chosen**: [Brief reason]

## Implementation Steps

### Phase 1: [Name] (e.g., "Database & Types")

1. [ ] Step description
   - **Files**: `path/to/file.ts`
   - **Details**: [specifics if needed]

2. [ ] Step description
   - **Files**: `path/to/file.ts`

### Phase 2: [Name] (e.g., "Backend API")

3. [ ] Step description
   - **Files**: `path/to/file.ts`

4. [ ] Step description
   - **Files**: `path/to/file.ts`

### Phase 3: [Name] (e.g., "Frontend")

5. [ ] Step description
   - **Files**: `path/to/file.tsx`

6. [ ] Step description
   - **Files**: `path/to/file.tsx`

## Test Strategy (TDD)

Tests are written as the first implementation artifact — before feature code. They define the contract agents implement against.

### Test Scaffold Files

| File                                              | Category             | Owner           |
| ------------------------------------------------- | -------------------- | --------------- |
| `apps/gateway/src/__integration__/fXXX-*.test.ts` | Functional, Security | Lead → backend  |
| `apps/web/src/stores/{feature}.test.ts`           | Functional (store)   | Lead → frontend |
| [additional as needed]                            | [category]           | [owner]         |

### Test Categories Applied

- [x] **Functional**: [list key scenarios — happy path, edge cases, error conditions]
- [ ] **Integration**: [list cross-service flows, or mark N/A]
- [ ] **Security**: [list auth/authz/validation scenarios, or mark N/A]
- [ ] **Performance**: [list query efficiency assertions, or mark N/A]

### Key Test Cases

**Functional**:

- [ ] [Happy path scenario]
- [ ] [Error condition scenario]
- [ ] [Edge case scenario]

**Security** (if applicable):

- [ ] Unauthenticated access returns 401
- [ ] Non-member access returns 403
- [ ] Invalid input returns 400
- [ ] [Feature-specific security scenario]

**Performance** (if applicable):

- [ ] [Query efficiency assertion]
- [ ] [Caching behavior assertion]

### Agent Test Rules

- Agents receive their test file paths and must make pre-written tests pass
- Agents MAY add new tests for discovered edge cases
- Agents must NOT delete, comment out, or `.skip` any pre-written test

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/features/fXXX-*.md` - Update status, add implementation notes
- [ ] `docs/architecture/components/*.md` - Add new API endpoints (pick the relevant service file)
- [ ] `docs/architecture/data-model/*.md` - Add schema changes (pick the relevant domain file)
- [ ] `BACKLOG.md` - Mark feature complete, check acceptance criteria
- [ ] `WHATS_NEW.md` - Add entry for significant changes

## Risks & Mitigations

| Risk     | Impact | Likelihood | Mitigation      |
| -------- | ------ | ---------- | --------------- |
| [Risk 1] | H/M/L  | H/M/L      | [How to handle] |
| [Risk 2] | H/M/L  | H/M/L      | [How to handle] |

## Open Questions

Questions to resolve before or during implementation:

- [ ] [Question 1]?
- [ ] [Question 2]?

## Review Checklist

Before starting implementation, verify:

- [ ] Approach aligns with feature spec acceptance criteria
- [ ] All dependencies are identified and complete
- [ ] Test strategy covers acceptance criteria
- [ ] Documentation update list is complete
- [ ] No conflicts with existing ADRs
- [ ] Design system rules followed (if frontend work)

---

## Execution Log

Track progress across sessions. Add entries as you work.

### Session 1 - YYYY-MM-DD

**Completed**:

- Steps 1-2

**Blocked** (if any):

- [Issue encountered]

**Next**:

- Step 3

**Learnings** (if any):

- [Add to LEARNINGS.md if useful for future]

---

### Session 2 - YYYY-MM-DD

**Completed**:

- Steps 3-4

**Notes**:

- [Any relevant observations]

---

## Completion

When plan is complete:

- [ ] All steps checked off
- [ ] All tests passing (`pnpm test`)
- [ ] Lint passing (`pnpm lint`)
- [ ] Documentation updated (run `/docs-touched`)
- [ ] WHATS_NEW.md entry added
- [ ] Plan status changed to "Completed"
- [ ] BACKLOG.md updated
