# Enhanced Documentation Templates for Multi-Agent Development

Additions and improvements to the existing templates, focused on token-efficient agent onboarding and avoiding repeated mistakes.

---

## NEW: LEARNINGS.md Template (Error Prevention Hub)

Critical for preventing agents from repeating solved problems.

```markdown
# Project Learnings

Solutions to problems encountered during development. **Read this before debugging.**

## How to Use This File

1. **Before debugging**: Search this file for related keywords
2. **After solving a tricky bug**: Add an entry (keep it brief)
3. **Regular maintenance**: Archive entries older than 3 months to `docs/archive/learnings/`

## Quick Reference (Most Common)

| Symptom | Solution | See |
|---------|----------|-----|
| `TypeError: Cannot read X of undefined` | Check async/await ordering | #L003 |
| Tests hang indefinitely | Missing mock for [service] | #L007 |
| Build fails silently | Node version mismatch | #L001 |

---

## Active Learnings

### L001: Node Version Causes Silent Build Failures
**Date**: 2024-01-15
**Symptoms**: `npm run build` exits 0 but produces no output
**Root Cause**: Project requires Node 20+, older versions fail silently
**Solution**: Check `.nvmrc` exists and run `nvm use` before build
**Prevention**: Added Node version check to `npm run build` script

---

### L002: Auth Token Refresh Race Condition
**Date**: 2024-01-18
**Symptoms**: Sporadic 401 errors on valid tokens
**Root Cause**: Token refresh and API call racing; stale token used
**Solution**: Implement token refresh queue in `src/services/auth.ts`
**Code Pattern**:
```typescript
// DON'T: Parallel token refresh
const [data1, data2] = await Promise.all([fetch1(), fetch2()]);

// DO: Centralized refresh with queue
const data = await withTokenRefresh(() => fetch1());
```
**Related Files**: `src/services/auth.ts`, `src/utils/tokenQueue.ts`

---

### L003: Database Connection Pool Exhaustion
**Date**: 2024-01-20
**Symptoms**: "Connection pool exhausted" after ~100 requests in tests
**Root Cause**: Each test file creates new pool, never releases
**Solution**: Shared pool via `tests/setup/db.ts`, explicit cleanup in `afterAll`
**Prevention**: Added pool size monitoring to test runner

---

## Patterns to Avoid

### DON'T: Direct Database Queries in Route Handlers
**Why**: Bypasses connection pooling, causes leaks under load
**Instead**: Use `src/db/queries/` functions which handle pooling

### DON'T: Mocking `Date.now()` Globally
**Why**: Breaks unrelated async code that depends on real time
**Instead**: Inject time provider, mock only where needed

### DON'T: Storing Derived State in Component State
**Why**: Stale data bugs when source updates
**Instead**: Use `useMemo` for derived values

---

## Environment-Specific Gotchas

### Local Development
- Docker must be running for database tests
- Port 3000 conflicts with [other common service]
- `.env.local` must exist even if empty

### CI/CD
- GitHub Actions caches node_modules aggressively; bump cache key on package.json changes
- Integration tests need `services` block for Postgres

### Production
- Connection strings differ; never hardcode
- Memory limits are 512MB; watch for leaks in long-running processes

---

## Archived Learnings

<details>
<summary>Older entries (click to expand)</summary>

Entries older than 3 months are archived here. Consider if they're still relevant before following.

### L000: Initial Setup Path Issues (2023-10-01)
[Content moved to archive]

</details>
```

---

## NEW: QUICKSTART.md Template (Token-Efficient Onboarding)

Absolute minimum an agent needs to start working. Linked from CLAUDE.md.

```markdown
# Quickstart for AI Agents

**Read time**: 2 minutes. Everything you need to start contributing.

## 1. What This Is

[Project name]: [One sentence description]

**Tech Stack**: [Language] + [Framework] + [Database]

## 2. Get Running

```bash
# One-time setup
[single command or 2-3 commands max]

# Verify it works
[test command]

# Start developing
[dev server command]
```

## 3. Make a Change

```bash
# Before coding
npm test -- --watch    # Keep tests running

# After coding  
npm run lint           # Must pass
npm test               # Must pass
```

## 4. Where Things Are

```
src/
├── api/        → Route handlers
├── services/   → Business logic  
├── db/         → Database access
└── utils/      → Shared helpers

tests/          → Co-located with src/ structure
docs/           → Architecture and concepts
```

## 5. Before You Commit

- [ ] Tests pass
- [ ] Lint passes
- [ ] Update BACKLOG.md status if feature-related
- [ ] Add to LEARNINGS.md if you solved a tricky bug

## 6. Key Files to Know

| When You Need | Read This |
|---------------|-----------|
| Current priorities | BACKLOG.md |
| Past mistakes | LEARNINGS.md |
| How components connect | docs/architecture/COMPONENTS.md |
| Why decisions were made | docs/adr/INDEX.md |
| Coding standards | CONVENTIONS.md |
```

---

## ENHANCED: CLAUDE.md Template (Revised)

Slimmed down with better navigation, incorporating learnings and quickstart.

```markdown
# [Project Name]

> [One-line description]

## Instant Start

New here? Read [QUICKSTART.md](QUICKSTART.md) (2 min).

## Commands

```bash
npm install && npm run dev    # Start development
npm test                       # Run tests
npm run lint                   # Check style
```

## Before Every Task

1. Check [LEARNINGS.md](LEARNINGS.md) - avoid known pitfalls
2. Check [BACKLOG.md](BACKLOG.md) - understand context and dependencies
3. Run tests in watch mode while working

## Current Status

| Status | Features |
|--------|----------|
| ✅ Done | F001 Auth, F002 Dashboard |
| 🚧 Active | F003 API (started Jan 15) |
| 📋 Ready | F004 Search, F005 Export |
| ⏸️ Blocked | F006 Reports (needs F003) |

## Quick Navigation

| Need | Location |
|------|----------|
| **Pick work** | [BACKLOG.md](BACKLOG.md) |
| **Avoid past mistakes** | [LEARNINGS.md](LEARNINGS.md) |
| **System design** | [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) |
| **Component APIs** | [docs/architecture/COMPONENTS.md](docs/architecture/COMPONENTS.md) |
| **Why decisions** | [docs/adr/INDEX.md](docs/adr/INDEX.md) |
| **Code style** | [CONVENTIONS.md](CONVENTIONS.md) |

## Architecture Snapshot

```
┌─────────┐     ┌─────────┐     ┌─────────┐
│ Frontend│────▶│ Backend │────▶│   DB    │
└─────────┘     └─────────┘     └─────────┘
```

## Key Patterns (Brief)

- **Errors**: Through `src/utils/errors.ts`
- **API calls**: Use `src/services/api.ts`
- **State**: Zustand in `src/stores/`
- **Tests**: Co-located as `*.test.ts`
```

---

## NEW: docs/architecture/INDEX.md (Token-Efficient Architecture Navigation)

Helps agents find the right doc without reading everything.

```markdown
# Architecture Documentation Index

Use this to find the right doc quickly.

## Finding What You Need

| If you're working on... | Read | ~Lines |
|-------------------------|------|--------|
| Understanding the system | [OVERVIEW.md](OVERVIEW.md) | ~100 |
| Component interfaces | [COMPONENTS.md](COMPONENTS.md) | ~200 |
| Data models | [DATA_MODEL.md](DATA_MODEL.md) | ~150 |
| External integrations | [INTEGRATIONS.md](INTEGRATIONS.md) | ~100 |

## Component Quick Reference

| Component | Purpose | Key File | Interface Doc |
|-----------|---------|----------|---------------|
| AuthService | User auth & sessions | `src/services/auth.ts` | [Link](#auth) |
| APIClient | External API calls | `src/services/api.ts` | [Link](#api) |
| DataStore | State management | `src/stores/index.ts` | [Link](#store) |

## Concept Dependencies

```
Understanding order (read left to right if unfamiliar):

Authentication → Authorization → Sessions
     ↓
Data Model → Queries → Caching
     ↓
API Layer → Error Handling → Validation
```

## Recent Changes

- **2024-01-15**: Auth refactored, see ADR-0012
- **2024-01-10**: New caching layer, see [COMPONENTS.md#cache]
```

---

## NEW: DECISIONS_QUICK.md (Compressed ADR Reference)

For when agents need the "why" without reading full ADRs.

```markdown
# Quick Decision Reference

One-line summaries of architectural decisions. Full details in [docs/adr/](docs/adr/).

## Active Decisions

| ID | Decision | Why (Brief) | Trade-off |
|----|----------|-------------|-----------|
| ADR-001 | PostgreSQL over MongoDB | Complex queries, ACID needed | More ops complexity |
| ADR-002 | JWT with refresh tokens | Stateless auth, mobile support | Token storage burden |
| ADR-003 | Zustand over Redux | Less boilerplate, adequate for scale | Less ecosystem |
| ADR-004 | Monorepo | Shared types, atomic deploys | Build complexity |

## Superseded (Don't Follow)

| ID | Was | Now | Why Changed |
|----|-----|-----|-------------|
| ADR-000 | REST only | GraphQL for reads | Client flexibility needs |
```

---

## Updated Directory Structure

```
project/
├── CLAUDE.md                    # Agent entry point (slim)
├── QUICKSTART.md                # NEW: Minimal onboarding
├── LEARNINGS.md                 # NEW: Error prevention
├── BACKLOG.md                   # Work queue
├── CONVENTIONS.md               # Code standards
├── DECISIONS_QUICK.md           # NEW: Compressed ADRs
├── README.md                    # Human-readable overview
├── docs/
│   ├── architecture/
│   │   ├── INDEX.md             # NEW: Navigation
│   │   ├── OVERVIEW.md
│   │   ├── COMPONENTS.md
│   │   ├── DATA_MODEL.md
│   │   └── INTEGRATIONS.md
│   ├── concepts/
│   │   └── [concept-name].md
│   ├── adr/
│   │   ├── INDEX.md
│   │   └── [decision].md
│   ├── features/
│   │   └── [feature-name].md
│   └── archive/
│       └── learnings/           # NEW: Old learnings
├── src/
└── tests/
```

---

## Token Efficiency Guidelines

### For Agents Reading Docs

1. **Start narrow, expand as needed**
   - CLAUDE.md → QUICKSTART.md → specific doc
   - Never read everything upfront

2. **Use indexes**
   - docs/architecture/INDEX.md tells you what to read
   - ADR INDEX.md for decision context

3. **Search before read**
   - LEARNINGS.md is searchable by symptom
   - BACKLOG.md is searchable by feature ID

### For Agents Maintaining Docs

1. **Keep summaries current**
   - DECISIONS_QUICK.md should stay in sync with ADRs
   - CLAUDE.md status table should match BACKLOG.md

2. **Archive aggressively**
   - Learnings older than 3 months → archive
   - Completed features → collapse in BACKLOG.md

3. **Link, don't duplicate**
   - One source of truth per concept
   - Other docs link to it

### Size Targets (Revised)

| Document | Target | Reasoning |
|----------|--------|-----------|
| CLAUDE.md | <100 lines | Entry point, must be scannable |
| QUICKSTART.md | <50 lines | Minimal viable onboarding |
| LEARNINGS.md | <100 active entries | Search, don't read |
| DECISIONS_QUICK.md | <50 lines | One table |
| Architecture docs | <200 lines each | Focused scope |
