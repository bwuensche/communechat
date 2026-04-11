---
name: feature
description: End-to-end feature development workflow with interactive requirements gathering, spec creation, architecture planning, parallelized agent implementation, verification, and documentation updates. Use when starting a new feature, implementing a BACKLOG item, or resuming an in-progress feature. Usage - /feature, /feature F011, /feature "user profiles"
---

Orchestrate the complete feature lifecycle: interview, spec, plan, implement (with agents), verify, document. Composes existing skills (`/docs-context`, `/feature-review`, `/docs-touched`, `/security-scan`, `/frontend-design`) and delegates to specialized agents (backend, frontend, realtime).

## Arguments

Optional:

- **Feature ID** (`F011`, `f011`, `011`) — load existing feature spec and resume/start implementation
- **Description** (free text, e.g., `"user profile pages"`) — start new feature with interview
- **No arguments** — prompt for feature ID or description

## Step 0: Input Classification & Routing

1. **Parse input**:
   - If numeric or FXXX format: normalize to `FXXX`, load `docs/features/fXXX-*.md`
   - If free text: treat as new feature description, proceed to Phase 1
   - If empty: ask user via AskUserQuestion whether they want to start a new feature or work on an existing one

2. **Determine entry path**:

| Condition                          | Path                                           |
| ---------------------------------- | ---------------------------------------------- |
| New feature (no spec exists)       | Phase 1 → 2 → 3 → 4 → 5 → 6                    |
| Existing spec, no plan             | Load spec → Phase 3 → 4 → 5 → 6                |
| Existing spec + plan (in progress) | Load plan → Resume at last incomplete phase    |
| Existing spec + plan (completed)   | Report already done, ask if user wants changes |

3. **Check for existing plan**: Look for `docs/plans/FXXX-*.md`. If found and status is not "Completed", read the Execution Log to determine where to resume.

## Phase 1: Interview & Discovery

For new features only. Conduct a multi-turn interview to gather requirements.

### Round 1 — Core Definition

Use AskUserQuestion or direct conversation to establish:

- **What**: What does this feature do? Describe the user-facing behavior in 2-3 sentences.
- **Why**: What problem does it solve? What's the business/user value?
- **Who**: Who uses this feature? (all users, admins, bot developers, etc.)

### Round 2 — Scoping

Based on Round 1 answers, ask about:

- **Components affected**: Which parts of the system? Suggest based on description:
  - Gateway (apps/gateway) — new API endpoints?
  - Web client (apps/web) — new UI components?
  - Chat service (services/chat) — new business logic?
  - Database (packages/db) — new tables/columns?
  - Types (packages/types) — new shared types?
- **Real-time**: Any new WebSocket events needed?
- **Schema changes**: New tables, columns, or migrations?
- **Size estimate**: Present definitions and ask user to confirm:
  - **S** — Single service, no schema changes, under 5 files
  - **M** — 2-3 services, may have schema changes, 5-15 files
  - **L** — Full stack (DB + backend + WS + frontend), 15+ files
- **Dependencies**: Does this depend on or block other features?

### Round 3 — Constraints (optional)

Only ask if the feature touches security, performance, or has design considerations:

- Security requirements? (auth, permissions, rate limiting)
- Performance requirements? (real-time, large datasets, caching)
- Design preferences? (specific UI patterns, existing components to reuse)

### Discovery Tasks (run during/after interview)

- Search LEARNINGS.md for keywords related to the feature
- Gather architecture context (read relevant docs from `docs/architecture/`)
- Check BACKLOG.md for related features
- **Reserve feature ID**: Read "Next Available Feature ID" from BACKLOG.md, use it, increment the counter immediately

## Phase 2: Feature Doc Creation

### Generate the Feature Spec

Create `docs/features/fXXX-feature-name.md` using the template at `docs/features/TEMPLATE.md`.

Fill in from interview data:

| Section             | Source                                                    |
| ------------------- | --------------------------------------------------------- |
| What                | Round 1 — user-facing behavior                            |
| Why                 | Round 1 — business value                                  |
| Acceptance Criteria | Derived from What + Scoping — testable criteria           |
| Components Affected | Round 2 — table of components and change types            |
| Interface Contract  | Draft TypeScript types/interfaces for public APIs         |
| Data Changes        | Round 2 — schema changes, migration description           |
| Test Cases          | Derive from acceptance criteria — happy path + edge cases |
| Dependencies        | Round 2 — feature IDs                                     |

Set status to `📋 Ready`.

### User Gate

Present the generated spec to the user. Say:

> Here is the feature spec for FXXX. Please review the acceptance criteria and interface contract. Let me know if anything needs to change, or confirm to proceed to planning.

**Wait for user approval before continuing.** Incorporate any requested changes.

## Phase 3: Architecture & Planning

### 3.1 Classify Size

Auto-detect from the feature spec:

| Criterion           | S   | M     | L   |
| ------------------- | --- | ----- | --- |
| Services affected   | 1   | 2-3   | 4+  |
| Schema changes      | No  | Maybe | Yes |
| WebSocket events    | No  | No    | Yes |
| Frontend components | 0-1 | 2-4   | 5+  |
| Estimated files     | <5  | 5-15  | 15+ |

Present classification to user. Allow override.

### 3.2 Architecture Review (M/L only)

Spawn agents for design input:

**For M/L features**:

- Spawn `architect` agent (subagent_type: "architect") with the feature spec
- Ask for: recommended approach, alternatives considered, risks, and phased implementation order
- The architect produces a design review, NOT code

**For M/L features with frontend work**:

- Spawn `frontend-designer` agent (subagent_type: "frontend-designer") in parallel with architect
- Ask for: design brief, component hierarchy, interaction patterns
- The designer produces a design spec, NOT code

### 3.3 Generate Implementation Plan

Create `docs/plans/FXXX-feature-name.md` using the template at `docs/plans/TEMPLATE.md`.

Structure the plan with these phases (adapt based on feature):

**Phase 1 — Types & Schema** (Lead):

- Shared types in `packages/types/src/`
- DB schema in `packages/db/src/schema.ts`
- Migration SQL in `packages/db/migrations/`

**Phase 2 — Backend** (backend agent for M/L, Lead for S):

- Gateway routes in `apps/gateway/src/modules/{feature}/`
- Service logic in `services/chat/src/` (or relevant service)
- Proxy client if cross-service

**Phase 3 — Frontend** (frontend agent for M/L, Lead for S):

- Components in `apps/web/src/components/`
- Stores in `apps/web/src/stores/`
- Hooks, pages, styles

**Phase 4 — Real-time** (realtime agent for L, Lead for M, skip for S):

- WebSocket handlers
- Redis pub/sub patterns

**Phase 5 — Wiring** (Lead):

- Route mounting in `apps/gateway/src/index.ts`
- WS handler registration in `websocket-handler.ts`
- Frontend routing in `apps/web/src/App.tsx`

Include: test strategy table, documentation update checklist, risks & mitigations.

### 3.4 Update Backlog

Update the feature's entry in BACKLOG.md: set status to `🚧 In Progress`.

### User Gate

Present the plan to the user. Say:

> Here is the implementation plan for FXXX. It's classified as [S/M/L] with [N] phases. Review the approach and agent assignments. Confirm to start implementation, or provide feedback.

**Wait for user approval before continuing.**

## Phase 4: Implementation

### S-Size Path (Lead implements solo)

Execute plan phases sequentially:

1. Create types and exports
2. Create schema + migration (if any)
3. Implement backend routes and services
4. Implement frontend components and stores
5. Wire everything together
6. Run `pnpm test` after each phase to catch issues early

### M/L-Size Path (Parallelized with agents)

#### Step 1 — Lead: Foundation (sequential)

1. Create shared types in `packages/types/src/`, update barrel export in `packages/types/src/index.ts`
2. Create DB schema changes in `packages/db/src/schema.ts`
3. Create migration SQL in `packages/db/migrations/NNNN_feature-name.sql`
4. Update migration journal `packages/db/migrations/meta/_journal.json`
5. Run `pnpm run validate-migrations` in packages/db

#### Step 2 — Agents: Parallel implementation

Spawn agents using the Agent tool. Each agent receives:

- Feature spec summary (what, acceptance criteria)
- Interface contract (TypeScript types created in Step 1)
- Their specific file assignments from the plan
- File ownership boundaries (what they must NOT touch)

Launch in parallel (single message, multiple Agent tool calls):

**backend agent** (subagent_type: "backend"):

```
Implement FXXX backend. [Feature summary].

Types are defined in packages/types/src/[file]. Schema in packages/db/src/schema.ts.

Create:
- Gateway routes: apps/gateway/src/modules/{feature}/routes.ts
- Service logic: [specific files from plan]

Interface contract: [paste TypeScript types]

DO NOT modify: packages/types/*, packages/db/*, apps/gateway/src/index.ts, websocket-handler.ts
```

**frontend agent** (subagent_type: "frontend"):

```
Implement FXXX frontend. [Feature summary].

Types are in packages/types/src/[file]. Design brief: [from frontend-designer output].

Create:
- Components: apps/web/src/components/{Feature}/
- Store: apps/web/src/stores/{feature}.ts
- [Other files from plan]

Use design system tokens. Follow component structure: ComponentName/, ComponentName.tsx, ComponentName.module.css, index.ts.

DO NOT modify: packages/types/*, packages/db/*, App.tsx, gateway files
```

**realtime agent** (subagent_type: "realtime", L-size only):

```
Implement FXXX real-time events. [Feature summary].

Types are in packages/types/src/[file]. Events: [list WS events from spec].

Create:
- WS handlers: [specific files]
- Redis pub/sub: [specific patterns]

Follow ONE subscription per server pattern. Use channel naming: server:{serverId}:{feature}.

DO NOT modify: websocket-handler.ts (lead wires handlers), packages/types/*, packages/db/*
```

#### Step 3 — Lead: Wiring (sequential, after agents complete)

1. Mount routes in `apps/gateway/src/index.ts`
2. Register WS handlers in `apps/gateway/src/ws/websocket-handler.ts` (if applicable)
3. Add frontend routes in `apps/web/src/App.tsx` (if applicable)
4. Verify imports and exports are connected

## Phase 5: Verification

### 5.1 Automated Checks

Run in sequence, fixing issues as they arise:

1. **Tests**: Run `pnpm test`
   - If failures: diagnose and fix (up to 2 retry cycles)
   - If still failing after 2 retries: present failures to user with context
2. **Lint**: Run `pnpm lint`
   - If failures: fix automatically (up to 2 retry cycles)
   - If still failing: present to user

### 5.2 Feature Review

Run the `/feature-review` skill with the feature ID.

- If grade **A or B**: proceed to Phase 6
- If grade **C**: present findings, ask user whether to fix or accept
- If grade **D or F**: present critical issues, recommend fixing before proceeding

### 5.3 Security Review (conditional)

Run `/security-scan` if the feature involves ANY of:

- New API endpoints
- Authentication or authorization changes
- Permission checks
- User input handling
- Database queries with user-provided data

If critical security findings: fix before proceeding. Present to user.

## Phase 6: Documentation & Wrap-up

### 6.1 Identify Documentation Needs

Run the `/docs-touched` skill to get a checklist of docs that need updating.

### 6.2 Update Documentation

Work through the checklist:

1. **Feature doc** (`docs/features/fXXX-*.md`):
   - Set status to `✅ Done`
   - Check off acceptance criteria that are met
   - Add Implementation Notes section if behavior differs from spec

2. **BACKLOG.md**:
   - Update feature status to `✅ Done`
   - Check off acceptance criteria

3. **WHATS_NEW.md**:
   - Add entry with date, what changed, key details, files affected

4. **Architecture docs** (if applicable):
   - `docs/architecture/components/*.md` — new API endpoints
   - `docs/architecture/data-model/*.md` — schema changes
   - `docs/architecture/components/gateway.md` — new WebSocket events

5. **ADR** (if architectural decision was made):
   - Create `docs/adr/XXX-title.md` from template

6. **LEARNINGS.md** (if non-obvious bug was solved):
   - Add entry with symptoms, root cause, fix, prevention

### 6.3 Update Plan

Update `docs/plans/FXXX-*.md`:

- Set status to "Completed"
- Fill Execution Log with summary of what was done
- Check off all completed steps

### 6.4 Commit

Stage all changed files and commit:

```
git commit -m "feat: implement FXXX: Feature Name"
```

Present summary to user: feature ID, grade from review, files changed count, and any deferred items.

## Error Recovery

### Test/Lint Failures

1. Read the error output carefully
2. Diagnose root cause (type error, missing import, logic bug)
3. Fix the specific issue
4. Re-run the failing check
5. After 2 failed retry cycles: stop and present to user with full context
6. Never suppress errors or skip tests

### Feature Review Findings

- **Critical issues** (security vulnerabilities, data loss risks): must fix before proceeding
- **High-priority issues** (missing validation, poor error handling): present to user, recommend fixing
- **Medium/low issues** (missing memoization, optional improvements): note for future, proceed

### Agent Failures

If a spawned agent fails or produces incorrect output:

1. Review the agent's output and identify the issue
2. Fix the specific files affected
3. Do NOT re-spawn the agent for minor fixes — fix directly
4. Only re-spawn if the agent's entire contribution needs rework

## Notes

- This skill replaces the manual "Starting a Feature" workflow in CLAUDE.md
- For bug fixes, doc-only changes, or single-file refactors: do NOT use this skill. Follow the "Starting a Bug Fix" workflow instead.
- The plan file (`docs/plans/FXXX-*.md`) is the source of truth for progress tracking across sessions
- Always use existing templates — do not invent new formats for specs or plans
- Token efficiency: keep interview rounds focused, don't ask questions you can infer from the codebase

## Related Commands

- `/docs-context FXXX` — pre-implementation reading list (composed in Phase 1)
- `/feature-review FXXX` — quality gate (composed in Phase 5)
- `/docs-touched` — doc update checklist (composed in Phase 6)
- `/security-scan` — security audit (composed in Phase 5)
- `/frontend-design` — UI design brief (used by frontend-designer agent in Phase 3)
