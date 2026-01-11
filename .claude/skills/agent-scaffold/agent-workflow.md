# Agent Development Workflow (ADW)

A documentation-driven development workflow for autonomous AI coding agents.

## Core Principles

### 1. Documentation as Contract
- Specs are written BEFORE implementation
- Code is verified AGAINST documentation
- Discrepancies are bugs (in either code or docs)

### 2. Minimal Context Loading
- Agents load only what's needed for current task
- Hierarchical docs: summary → detail (on demand)
- Maximum 500 lines reading per task phase

### 3. Self-Maintaining Documentation
- Every code change triggers doc review
- Change manifests track what needs updating
- Stale docs are detected and flagged

### 4. Ownership Clarity
- Every doc has defined scope
- Every code area maps to specific docs
- No ambiguity about what to update

---

## The Five Phases

```
┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│  SELECT  │──▶│  CONTEXT │──▶│   PLAN   │──▶│IMPLEMENT │──▶│   SYNC   │
│   TASK   │   │   LOAD   │   │          │   │          │   │  & VERIFY│
└──────────┘   └──────────┘   └──────────┘   └──────────┘   └──────────┘
     │              │              │              │              │
     ▼              ▼              ▼              ▼              ▼
  Update        Read only       Create        Track bugs     Update all
  BACKLOG:      what's         change         for later      docs from
  In Progress   needed         manifest       LEARNINGS      manifest
```

---

## Phase 0: Task Selection

**Read**: CLAUDE.md → BACKLOG.md (~150 lines total)

**Actions**:
1. Read CLAUDE.md for current project status
2. Read BACKLOG.md for available work
3. Select a task marked "📋 Ready" with no unmet dependencies
4. Create feature branch:
   ```bash
   git checkout -b feature/[feature-id]-brief-description
   # Example: git checkout -b feature/f003-user-authentication
   ```
5. Update BACKLOG.md: status → "🚧 In Progress", add start date
6. Commit the status change:
   ```bash
   git commit -am "chore: start [feature-id] - [brief title]"
   ```

**Output**: Feature branch created, BACKLOG.md updated, initial commit made

**Branch Naming Convention**:
- Features: `feature/[id]-brief-description`
- Bugfixes: `bugfix/[id]-brief-description`
- Docs only: `docs/[id]-brief-description`

---

## Phase 1: Context Loading

**Read**: Feature spec → Component docs → Concepts → LEARNINGS.md (~300 lines)

**Actions**:
1. Read feature spec in `docs/features/[feature].md`
   - If no spec exists: CREATE ONE FIRST (see below)
2. Identify affected components from the spec
3. Read relevant sections of `docs/architecture/COMPONENTS.md`
4. Read any linked concept docs in `docs/concepts/`
5. Search LEARNINGS.md for keywords related to this feature
6. Check DECISIONS_QUICK.md for relevant architectural constraints

**Output**: Understanding of what to build and known pitfalls

### Creating a Feature Spec (If Missing)

Before implementing ANY feature without a spec, create the spec:

```markdown
# Feature: [Name]

**ID**: F0XX | **Status**: 🚧 In Progress | **Size**: S/M/L

## What
[2-3 sentences: what this does for users]

## Why
[1-2 sentences: business/user value]

## Acceptance Criteria
- [ ] [Specific, testable criterion]
- [ ] [Edge case handling]

## Technical Approach

### Components Affected
| Component | Change Type | Description |
|-----------|-------------|-------------|

### Interface Contract
[Public interfaces - implementation MUST match]

## Test Cases
| Scenario | Given | When | Then |
|----------|-------|------|------|

## Dependencies
- **Requires**: [Feature IDs]
- **Blocks**: [Feature IDs]
```

---

## Phase 2: Implementation Planning

**Create**: `.changes/[feature-id].md`

**Actions**:
1. List all files that will be created or modified
2. Identify all docs that will need updates
3. Copy the interface contract from the feature spec
4. Create the change manifest

**Change Manifest Template**:

```markdown
# Change Manifest: F0XX - [Feature Name]

## Files to Change

### New Files
- [ ] `path/to/new/file.ts` - [purpose]

### Modified Files
- [ ] `path/to/existing.ts` - [what changes]

## Documentation Updates

### Must Update (Before Merge)
- [ ] `docs/features/[feature].md` - Mark complete
- [ ] `BACKLOG.md` - Update status
- [ ] `CLAUDE.md` - Update status table

### Check If Needed
- [ ] `docs/architecture/COMPONENTS.md` - New/changed interfaces
- [ ] `LEARNINGS.md` - If bugs solved
- [ ] `docs/concepts/[name].md` - New concepts

## Interface Contract
[Copy from feature spec]

## Bugs Solved (for LEARNINGS.md)
| Symptom | Root Cause | Solution |
|---------|------------|----------|
```

**Output**: Change manifest created

---

## Phase 3: Implementation

**Do**: Write acceptance tests FIRST, then implement

**Actions**:

### Step 1: Write Acceptance Tests (BEFORE any implementation)

For EACH acceptance criterion in the feature spec, write a corresponding test:

```typescript
// Example: Feature spec says "User can log in with email/password"
describe('F003: User Authentication', () => {
  test('AC1: User can log in with valid email/password', async () => {
    // Test implementation
  });
  
  test('AC2: Invalid credentials return 401 error', async () => {
    // Test implementation
  });
  
  test('AC3: Login returns JWT token', async () => {
    // Test implementation
  });
});
```

**Rule**: If an acceptance criterion doesn't have a test, the feature is NOT complete.

### Step 2: Implement Until Tests Pass

1. Run tests in watch mode: `npm test -- --watch` (or equivalent)
2. Implement feature code
3. Iterate until ALL acceptance tests pass

### Step 3: Verify Quality Gates

```bash
# ALL must pass before proceeding:
npm test           # Full test suite - MUST PASS
npm run lint       # Linter - MUST PASS (zero errors)
```

**If tests fail**: Fix the code, not the tests (unless test was wrong)
**If linter fails**: Fix all errors before proceeding

### Step 4: Track Bugs for LEARNINGS.md

When solving non-obvious bugs during implementation, note:
```
BUG: [symptom you observed]
CAUSE: [root cause you discovered]
FIX: [solution that worked]
```

These become LEARNINGS.md entries in Phase 4.

**Output**: Working code, ALL acceptance tests passing, linter passing, bugs documented

---

## Phase 4: Documentation Sync

**Update**: All docs listed in change manifest

### Mandatory Updates

1. **Feature Spec** (`docs/features/[feature].md`)
   - Check all acceptance criteria boxes
   - Update status to ✅ Complete
   - Add "Implementation Notes" if approach differed

2. **BACKLOG.md**
   - Update status: 🚧 → ✅
   - Add completion date
   - Move to archived section if file is long

3. **COMPONENTS.md** (if new/changed interfaces)
   - Add new component documentation
   - Update interface definitions
   - Verify examples still work

4. **LEARNINGS.md** (if bugs were solved)
   - Add entries for non-obvious bugs
   - Follow the standard format
   - Add to Quick Reference table if common

5. **CLAUDE.md**
   - Update "Current Status" section
   - Verify navigation links

### Conditional Updates

| If... | Then Update... |
|-------|----------------|
| New concept introduced | Create `docs/concepts/[name].md` |
| Architecture decision made | Create ADR, update DECISIONS_QUICK.md |
| Setup process changed | Update QUICKSTART.md |
| External integration added | Update INTEGRATIONS.md |

**Output**: All docs current and accurate

---

## Phase 5: Verification & Completion

**Check**: All gates pass, docs accurate, then commit and optionally merge

### Verification Checklist

```markdown
## Pre-Completion Checklist

### Code Quality (ALL MUST PASS)
- [ ] All acceptance criteria have corresponding tests
- [ ] All acceptance tests pass
- [ ] Full test suite passes
- [ ] Linter passes with ZERO errors
- [ ] No hardcoded values that should be config

### Documentation Accuracy
- [ ] Feature spec acceptance criteria all checked
- [ ] Interface in COMPONENTS.md matches actual code
- [ ] Any new public functions are documented
- [ ] Examples in docs actually work

### Change Manifest Complete
- [ ] All "Must Update" items checked
- [ ] All "Check If Needed" items reviewed
- [ ] All "Verify Still Accurate" items confirmed

### Cross-References Valid
- [ ] Links in updated docs work
- [ ] No orphaned references to removed code
```

### Completion Steps

**Step 1: Final Verification**
```bash
# Run one final time - ALL must pass
npm test           # Full test suite
npm run lint       # Linter
```

**Step 2: Delete Change Manifest**
```bash
rm .changes/[feature-id].md
```

**Step 3: Commit All Changes**
```bash
git add .
git commit -m "feat: implement [feature-id] - [feature title]

- [Brief summary of what was implemented]
- [Any notable decisions or changes]

Acceptance criteria:
- [x] AC1: [criterion]
- [x] AC2: [criterion]
"
```

**Step 4: Ask User About Merge**

**IMPORTANT**: Always ask the user before merging:

> "Feature [feature-id] '[title]' is complete.
> 
> Summary:
> - All acceptance tests passing
> - Linter passing  
> - Documentation updated
> 
> **Merge feature branch to main? (y/n)**"

**Step 5: If User Confirms Merge**
```bash
git checkout main
git pull origin main                    # Ensure main is up to date
git merge feature/[feature-id]-* --no-ff -m "Merge feature/[feature-id]: [title]"
git push origin main                    # If remote exists
git branch -d feature/[feature-id]-*    # Clean up feature branch
```

**Step 6: If User Declines Merge**
```bash
# Leave on feature branch for later
git checkout feature/[feature-id]-*
echo "Feature branch preserved. Merge manually when ready."
```

**Output**: Feature complete, committed, optionally merged to main

---

## Token Efficiency Guidelines

### Reading Budgets by Phase

| Phase | Max Lines | Sources |
|-------|-----------|---------|
| Task Selection | 150 | CLAUDE.md, BACKLOG.md |
| Context Loading | 300 | Feature spec, components, concepts |
| Implementation | 100 | LEARNINGS.md, specific reference |
| Doc Update | 200 | Docs being modified |

**Total per feature**: ~750 lines max

### Progressive Disclosure

```
Level 0: CLAUDE.md (always read)
    ↓ need details?
Level 1: Task-specific docs (feature spec, affected components)
    ↓ need deep context?
Level 2: ADRs, full concept docs, detailed references
```

Never read Level 2 without needing it.

### The Summary Pattern

Every doc over 100 lines should have:

```markdown
## TL;DR
[3-5 bullets covering 80% of use cases]

## Details
[Full content for edge cases and deep understanding]
```

Agents read TL;DR first, details only if needed.

---

## Quality Gates

### Mandatory Gates (ALL Must Pass)

| Gate | Command | Requirement |
|------|---------|-------------|
| Acceptance Tests | `npm test` | All AC tests pass |
| Full Test Suite | `npm test` | 100% pass |
| Linter | `npm run lint` | Zero errors |

**No exceptions.** If any gate fails, fix before proceeding.

### Feature Completion Criteria

```markdown
### Code (Non-Negotiable)
- [ ] Every acceptance criterion has a test
- [ ] All acceptance tests pass
- [ ] Full test suite passes
- [ ] Linter passes with zero errors
- [ ] No TODO comments left

### Documentation
- [ ] Feature spec status: ✅ Complete
- [ ] BACKLOG.md updated
- [ ] CLAUDE.md status current
- [ ] New components documented
- [ ] LEARNINGS.md updated (if bugs solved)
- [ ] All doc links valid

### Git
- [ ] All changes committed to feature branch
- [ ] Commit message references feature ID
- [ ] User asked about merge to main

### Verification
- [ ] Another agent could implement similar feature using only docs
- [ ] Examples in docs actually run
- [ ] Interface docs match code
- [ ] Change manifest deleted
```

---

## When to Update LEARNINGS.md

Add an entry when:
- Bug took >15 minutes to diagnose
- Solution wasn't obvious from error message
- Same mistake could happen again
- Fix required understanding non-obvious system behavior

Keep entries:
- **Brief**: 5-10 lines maximum
- **Searchable**: Include error messages, symptoms as keywords
- **Actionable**: Clear solution, not just explanation

### LEARNINGS.md Entry Format

```markdown
### L00X: [Brief Descriptive Title]
**Date**: YYYY-MM-DD
**Symptoms**: [What you observed - include error messages]
**Root Cause**: [Why this happened]
**Solution**: [How to fix it]
**Prevention**: [How to avoid it in future]
**Files**: `path/to/relevant/files`
```

---

## Scaling to Large Projects

For projects with 10+ components, use module-based structure:

```
project/
├── CLAUDE.md                    # Project-wide entry
├── modules/
│   ├── [module]/
│   │   ├── MODULE.md            # Module entry point
│   │   ├── COMPONENTS.md        # Module components
│   │   ├── LEARNINGS.md         # Module-specific learnings
│   │   └── src/
│   └── ...
├── docs/
│   ├── architecture/
│   │   ├── OVERVIEW.md          # Cross-module architecture
│   │   ├── DEPENDENCIES.md      # Module dependency graph
│   │   └── INTEGRATION.md       # How modules connect
│   └── features/                # Cross-module features
└── ...
```

### Cross-Module Work

When a feature spans modules:
1. Create feature spec at project level (`docs/features/`)
2. List all affected modules in spec
3. Each module section defines that module's contract
4. Integration tests verify cross-module behavior

---

## Summary: Agent Mental Model

```
┌─────────────────────────────────────────────────────────────────┐
│                    AGENT DEVELOPMENT WORKFLOW                   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  1. SELECT TASK                                                 │
│     ├─ Read CLAUDE.md → BACKLOG.md → Pick ready task           │
│     ├─ Create branch: feature/[id]-description                  │
│     └─ Commit: "chore: start [id]"                              │
│                                                                 │
│  2. LOAD CONTEXT                                                │
│     └─ Read feature spec → components → concepts → learnings   │
│                                                                 │
│  3. PLAN                                                        │
│     └─ Create .changes/[id].md with file list and doc list     │
│                                                                 │
│  4. IMPLEMENT (TDD)                                             │
│     ├─ Write tests for EACH acceptance criterion FIRST         │
│     ├─ Implement until all tests pass                          │
│     ├─ Run full test suite → MUST PASS                         │
│     ├─ Run linter → MUST PASS (zero errors)                    │
│     └─ Track bugs for LEARNINGS.md                             │
│                                                                 │
│  5. SYNC DOCS                                                   │
│     └─ Update all docs from manifest                           │
│                                                                 │
│  6. VERIFY & COMPLETE                                           │
│     ├─ Verify: tests pass, lint passes, docs accurate          │
│     ├─ Delete change manifest                                   │
│     ├─ Commit: "feat: implement [id] - [title]"                │
│     ├─ ASK USER: "Merge to main? (y/n)"                        │
│     └─ If yes: merge --no-ff, delete feature branch            │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

QUALITY GATES (Non-Negotiable):
┌─────────────────────────────────────────────────────────────────┐
│  ✓ Every acceptance criterion has a test                       │
│  ✓ All tests pass                                               │
│  ✓ Linter passes with zero errors                               │
│  ✓ User confirms merge                                          │
└─────────────────────────────────────────────────────────────────┘
```

This workflow ensures:
1. **No feature starts without a branch** (isolation)
2. **No feature starts without a spec** (contract-first)
3. **Every acceptance criterion has a test** (TDD)
4. **All tests and linter must pass** (quality gates)
5. **No implementation completes without doc updates** (change manifest)
6. **No mistakes repeat** (LEARNINGS.md)
7. **User controls merge** (explicit approval)
8. **Agents stay token-efficient** (layered reading)
