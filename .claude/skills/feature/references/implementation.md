# Phase 4: Implementation

## S-Size Path (Lead implements solo)

Execute plan phases sequentially, tests first:

1. Create types and exports
2. Create schema + migration (if any)
3. **Write integration test scaffold** for the API contract (see `references/test-scaffold.md`). Lightweight: one integration test file covering functional + security basics. Run `pnpm test` — tests should fail (confirms they're real).
4. Implement backend routes and services — run tests after each meaningful change until green
5. **If frontend work exists**: Use the `/frontend-design` skill to create an HTML mockup in `docs/designs/FXXX/` for any new or significantly changed UI components. Present to user for approval before implementing.
6. Implement frontend components and stores (following approved design)
7. Wire everything together
8. Run `pnpm test` — all scaffold tests should now pass

## M/L-Size Path (Parallelized with agents)

### Step 1 — Lead: Foundation & Test Scaffold (sequential)

1. Create shared types in `packages/types/src/`, update barrel export in `packages/types/src/index.ts`
2. Create DB schema changes in `packages/db/src/schema.ts`
3. Create migration SQL in `packages/db/migrations/NNNN_feature-name.sql`
4. Update migration journal `packages/db/migrations/meta/_journal.json`
5. Run `pnpm run validate-migrations` in packages/db
6. **Generate test scaffold** following `references/test-scaffold.md`:
   - Integration tests in `apps/gateway/src/__integration__/fXXX-*.test.ts`
   - Store tests in `apps/web/src/stores/{feature}.test.ts` (if frontend work)
   - Security boundary tests for any new endpoints
   - Performance contract tests where applicable
7. Run `pnpm test` — scaffold tests should fail (import errors, 404s). This confirms the tests are real contracts, not tautologies.

### Step 2 — Agents: Parallel implementation

Spawn agents using the Agent tool. Each agent receives:

- Feature spec summary (what, acceptance criteria)
- Interface contract (TypeScript types created in Step 1)
- Their specific file assignments from the plan
- **Path to their pre-written test file(s)** — their success criterion
- File ownership boundaries (what they must NOT touch)
- **Test rules**: May ADD tests, must NOT delete/skip/comment-out any pre-written tests

Launch in parallel (single message, multiple Agent tool calls):

**backend agent** (subagent_type: "backend"):

```
Implement FXXX backend. [Feature summary].

Types are defined in packages/types/src/[file]. Schema in packages/db/src/schema.ts.

Create:
- Gateway routes: apps/gateway/src/modules/{feature}/routes.ts
- Service logic: [specific files from plan]

Interface contract: [paste TypeScript types]

TEST CONTRACT: Pre-written tests at apps/gateway/src/__integration__/fXXX-*.test.ts
- Run `pnpm test apps/gateway/src/__integration__/fXXX-*.test.ts` frequently
- Your implementation is done when all pre-written tests pass
- You MAY add additional test cases if you discover edge cases or regressions
- You must NOT delete, comment out, or .skip any pre-written test — if a test seems wrong, flag it in your output

OBSERVABILITY CONTRACT (from the spec's Observability Plan):
- Never use console.log/error/warn — always use a pre-built LogTape logger (log, authLog, pubsubLog, jobLog, s3Log, backgroundLog) per docs/concepts/logging.md
- New Prometheus metrics must follow docs/concepts/observability.md: commune_* prefix, bounded label cardinality (no per-user/per-message/per-channel labels), injected via factory pattern
- Emit the signals listed in the Observability Plan; if you discover additional signals are needed, add them and flag them in your output

DO NOT modify: packages/types/*, packages/db/*, apps/gateway/src/index.ts, websocket-handler.ts, test scaffold files (only add new tests)
```

**frontend agent** (subagent_type: "frontend"):

```
Implement FXXX frontend. [Feature summary].

Types are in packages/types/src/[file]. Design brief: [from frontend-designer output].
Approved HTML mockups are in docs/designs/FXXX/ — reference these for the intended layout, styling, and interaction patterns.

Create:
- Components: apps/web/src/components/{Feature}/
- Store: apps/web/src/stores/{feature}.ts
- [Other files from plan]

Use design system tokens. Follow component structure: ComponentName/, ComponentName.tsx, ComponentName.module.css, index.ts.

TEST CONTRACT: Pre-written store tests at apps/web/src/stores/{feature}.test.ts
- Run `pnpm test apps/web/src/stores/{feature}.test.ts` frequently
- Your store implementation is done when all pre-written tests pass
- You MAY add additional test cases for component behavior, edge cases, or regressions
- You must NOT delete, comment out, or .skip any pre-written test — if a test seems wrong, flag it in your output

DO NOT modify: packages/types/*, packages/db/*, App.tsx, gateway files, test scaffold files (only add new tests)
```

**realtime agent** (subagent_type: "realtime", L-size only):

```
Implement FXXX real-time events. [Feature summary].

Types are in packages/types/src/[file]. Events: [list WS events from spec].

Create:
- WS handlers: [specific files]
- Redis pub/sub: [specific patterns]

Follow ONE subscription per server pattern. Use channel naming: server:{serverId}:{feature}.

OBSERVABILITY CONTRACT (from the spec's Observability Plan):
- Use `wsLog` / `pubsubLog` pre-built loggers per docs/concepts/logging.md — never console.*
- New pub/sub or WS counters follow docs/concepts/observability.md naming + bounded label cardinality (no per-user or per-channel labels — use server-scoped aggregates)
- Emit signals listed in the Observability Plan; flag any additions in your output

TEST RULES:
- You MAY add test cases for WS handler behavior, pub/sub edge cases, or regressions
- You must NOT delete, comment out, or .skip any pre-written test — if a test seems wrong, flag it in your output

DO NOT modify: websocket-handler.ts (lead wires handlers), packages/types/*, packages/db/*, test scaffold files (only add new tests)
```

### Step 3 — Lead: Wiring (sequential, after agents complete)

1. Mount routes in `apps/gateway/src/index.ts`
2. Register WS handlers in `apps/gateway/src/ws/websocket-handler.ts` (if applicable)
3. Add frontend routes in `apps/web/src/App.tsx` (if applicable)
4. Verify imports and exports are connected
