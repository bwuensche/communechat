---
name: agent-docs-scaffold
description: Scaffold a new git project with documentation architecture optimized for parallel AI coding agents. Use when creating new projects, initializing repos with agent-friendly docs, setting up CLAUDE.md files, or when asked to make a project "agent-ready" or "AI-friendly". ALWAYS start with the interview process to gather project requirements before scaffolding. The interview extracts vision, architecture, features, and conventions to create documentation that enables multiple agents (Claude Code, Codex, Cline, etc.) to work in parallel with self-maintaining documentation.
---

# Agent-Friendly Documentation Scaffold

Create git projects with documentation-driven development workflows for autonomous AI coding agents.

## Core Philosophy

### Documentation as Contract
- **Specs before code**: Features are specified before implementation
- **Code matches docs**: Discrepancies are bugs (in either)
- **Self-maintaining**: Every code change triggers doc review

### Token Efficiency
- **Layered reading**: Entry point → task-specific → deep reference
- **500-line budget**: Agents should never read more per task phase
- **Indexes everywhere**: Find the right doc without reading all docs

### Error Prevention
- **LEARNINGS.md**: Solved problems stay solved
- **Change manifests**: Know what docs to update before you forget
- **Verification phase**: Docs are checked before "done"

---

## Workflow

**ALWAYS follow this workflow:**

1. **Interview** - Gather project information
2. **Scaffold** - Generate documentation structure  
3. **Review** - Walk user through generated docs for refinement

---

## Interview Protocol

See `references/interview-guide.md` for complete question bank.

### Interview Phases

**Phase 1: Vision & Scope** (2-3 questions)
- What problem does this solve? Who is it for?
- What's the MVP vs. full vision?
- What's explicitly out of scope?

**Phase 2: Architecture** (3-4 questions)
- What are the main components/modules?
- What external services/APIs are involved?
- What are the key data entities?
- What technical constraints exist?

**Phase 3: Feature Backlog** (iterative)
- List features in priority order
- For each: acceptance criteria, dependencies, parallelizable?
- Identify integration points between features

**Phase 4: Conventions & Quality** (2-3 questions)
- Language/framework preferences?
- Testing strategy?
- Any existing patterns to follow?

**Phase 5: Known Issues & History** (1-2 questions)
- Any existing bugs or gotchas to document?
- Past project failures or patterns to avoid?

---

## Generated Structure

### Standard Project
```
project/
├── CLAUDE.md                    # Agent entry point (~80 lines)
├── QUICKSTART.md                # Minimal onboarding (~50 lines)
├── LEARNINGS.md                 # Error prevention hub
├── BACKLOG.md                   # Work queue with specs
├── CONVENTIONS.md               # Code standards + doc triggers
├── DECISIONS_QUICK.md           # Compressed ADR reference
├── README.md                    # Human-readable overview
├── .changes/                    # Active change manifests (gitignored)
├── docs/
│   ├── architecture/
│   │   ├── INDEX.md             # Task-based navigation
│   │   ├── OVERVIEW.md          # System design
│   │   ├── COMPONENTS.md        # Component interfaces (contract)
│   │   ├── DATA_MODEL.md        # Entity definitions
│   │   └── INTEGRATIONS.md      # External services
│   ├── features/                # Feature specifications
│   │   ├── TEMPLATE.md
│   │   └── [feature-name].md
│   ├── concepts/                # Extracted complexity
│   │   └── [concept-name].md
│   ├── adr/                     # Architecture Decision Records
│   │   ├── INDEX.md
│   │   └── TEMPLATE.md
│   └── archive/
│       ├── features/            # Completed feature specs
│       └── learnings/           # Old learnings (>3 months)
├── src/
├── tests/
└── .gitignore
```

### Large Project (10+ components)
```
project/
├── CLAUDE.md                    # Project-wide entry
├── QUICKSTART.md
├── BACKLOG.md                   # May link to module backlogs
├── modules/
│   ├── [module-name]/
│   │   ├── MODULE.md            # Module-specific entry point
│   │   ├── COMPONENTS.md        # Module components
│   │   ├── LEARNINGS.md         # Module-specific learnings
│   │   ├── BACKLOG.md           # Module work queue (optional)
│   │   └── src/
│   └── .../
├── docs/
│   ├── architecture/
│   │   ├── OVERVIEW.md          # Cross-module architecture
│   │   ├── DEPENDENCIES.md      # Module dependency graph
│   │   └── INTEGRATION.md       # How modules connect
│   ├── features/                # Cross-module features
│   └── adr/                     # Project-wide decisions
└── ...
```

---

## Agent Development Workflow (ADW)

This workflow is embedded in CONVENTIONS.md and enforced by the documentation structure.

### The Six Phases

```
┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐
│  SELECT  │──▶│  CONTEXT │──▶│   PLAN   │──▶│IMPLEMENT │──▶│   SYNC   │──▶│ COMPLETE │
│  + BRANCH│   │   LOAD   │   │          │   │   (TDD)  │   │   DOCS   │   │  + MERGE │
└──────────┘   └──────────┘   └──────────┘   └──────────┘   └──────────┘   └──────────┘
     │              │              │              │              │              │
     ▼              ▼              ▼              ▼              ▼              ▼
  Create        Read only       Create        Tests for      Update all    Ask user:
  feature       what's         change        EACH AC        docs from     "Merge?"
  branch        needed         manifest      MUST pass      manifest      
```

### Phase 0: Task Selection
**Read:** CLAUDE.md → BACKLOG.md (~150 lines)
**Do:** 
1. Pick "📋 Ready" task
2. Create feature branch: `git checkout -b feature/[feature-id]-brief-description`
3. Update BACKLOG.md status to "🚧 In Progress"
4. Commit: `git commit -am "chore: start [feature-id]"`

### Phase 1: Context Loading  
**Read:** Feature spec → Component docs → Concepts → LEARNINGS.md (~300 lines)
**Do:** If no feature spec exists, CREATE ONE first (see template)

### Phase 2: Planning
**Create:** `.changes/[feature-id].md` (change manifest)
**Do:** List files to change, docs to update, interface contract

### Phase 3: Implementation
**Do:**
1. Write tests for EACH acceptance criterion FIRST (TDD)
2. Implement until all acceptance tests pass
3. Run full test suite: all tests must pass
4. Run linter: must pass with zero errors
5. Track non-obvious bugs for LEARNINGS.md

**Tests are non-negotiable:** Every acceptance criterion needs a corresponding test.

### Phase 4: Documentation Sync
**Update:** All docs listed in change manifest
**Mandatory:** Feature spec ✅, BACKLOG.md ✅, CLAUDE.md status

### Phase 5: Verification & Completion
**Check:**
1. All acceptance criteria tests pass
2. Full test suite passes
3. Linter passes with zero errors
4. All docs from manifest updated
5. Links valid, examples work

**Complete:**
1. Delete `.changes/[feature-id].md`
2. Commit all changes: `git commit -am "feat: implement [feature-id] - [title]"`
3. **Ask user**: "Feature [feature-id] is complete. Merge to main? (y/n)"
4. If yes: `git checkout main && git merge feature/[feature-id]-* --no-ff`

---

## Key Document Specifications

### CLAUDE.md - Entry Point (~80 lines)

```markdown
# [Project Name]

> [One sentence description]

## Quick Start
New here? Read [QUICKSTART.md](QUICKSTART.md) (2 min).

## Commands
\`\`\`bash
npm install && npm run dev    # Start
npm test                       # Test
npm run lint                   # Lint
\`\`\`

## Before Every Task
1. ⚠️  Check [LEARNINGS.md](LEARNINGS.md) for known pitfalls
2. 📋 Pick task from [BACKLOG.md](BACKLOG.md)
3. 📝 Create/verify feature spec exists

## Current Status
| Status | Items |
|--------|-------|
| ✅ Done | F001, F002 |
| 🚧 Active | F003 (Jan 15) |
| 📋 Ready | F004, F005 |
| ⏸️ Blocked | F006 (needs F003) |

## Navigation
| Need | Location |
|------|----------|
| Pick work | [BACKLOG.md](BACKLOG.md) |
| Avoid mistakes | [LEARNINGS.md](LEARNINGS.md) |
| Architecture | [docs/architecture/INDEX.md](docs/architecture/INDEX.md) |
| Decisions | [DECISIONS_QUICK.md](DECISIONS_QUICK.md) |
| Code style | [CONVENTIONS.md](CONVENTIONS.md) |
```

### LEARNINGS.md - Error Prevention

```markdown
# Project Learnings

**Read before debugging. Update after solving non-obvious bugs.**

## Quick Reference
| Symptom | Solution | Entry |
|---------|----------|-------|
| [Error message] | [Quick fix] | #L001 |

## Active Learnings

### L001: [Brief Title]
**Date**: YYYY-MM-DD  
**Symptoms**: [What you observe]
**Root Cause**: [Why it happens]
**Solution**: [How to fix]
**Prevention**: [How to avoid]
**Files**: [Related files]

## Patterns to Avoid
### DON'T: [Anti-pattern]
**Why**: [Problem it causes]
**Instead**: [Correct approach]

## Environment Gotchas
### Local | CI | Production
[Environment-specific issues]
```

### Feature Spec Template

```markdown
# Feature: [Name]

**ID**: F0XX | **Status**: 📋 Ready | **Priority**: P0/P1/P2 | **Size**: S/M/L

## What
[2-3 sentences: user-facing behavior]

## Why  
[Business/user value]

## Acceptance Criteria
- [ ] [Testable criterion]
- [ ] [Testable criterion]
- [ ] [Edge case]

## Technical Approach

### Components Affected
| Component | Change | Details |
|-----------|--------|---------|
| [name] | New/Modify | [description] |

### Interface Contract
[Public interfaces - implementation MUST match]

### Data Changes
[Schema changes, migrations]

## Test Cases
| Scenario | Given | When | Then |
|----------|-------|------|------|

## Dependencies
- **Requires**: [Feature IDs]
- **Blocks**: [Feature IDs]

## Open Questions
- [ ] [Unresolved items]
```

### Change Manifest Template

```markdown
# Change Manifest: F0XX - [Feature Name]

## Files to Change
### New
- path/file.ts - [purpose]

### Modified  
- path/file.ts - [what changes]

## Documentation Updates

### Must Update
- [ ] docs/features/[feature].md - mark complete
- [ ] BACKLOG.md - status
- [ ] CLAUDE.md - status (if major)

### Check If Needed
- [ ] docs/architecture/COMPONENTS.md
- [ ] LEARNINGS.md (if bugs solved)
- [ ] QUICKSTART.md (if setup changed)

## Interface Contract
[Copied from spec - must match implementation]

## Bugs Solved (for LEARNINGS.md)
- [Symptom] → [Cause] → [Fix]
```

---

## Token Efficiency Guidelines

### Reading Budgets
| Phase | Max Lines | Sources |
|-------|-----------|---------|
| Task Selection | 150 | CLAUDE.md, BACKLOG.md |
| Context Loading | 300 | Feature spec, components, concepts |
| Implementation | 100 | LEARNINGS.md, specific reference |
| Doc Updates | 200 | Docs being modified |

### Progressive Disclosure
```
Level 0: CLAUDE.md (always read)
    ↓ need details?
Level 1: Task-specific docs
    ↓ need deep context?
Level 2: ADRs, full concept docs
```

### Summary Pattern
Every doc over 100 lines needs:
```markdown
## TL;DR
[3-5 bullets covering 80% of use cases]

## Details
[Full content]
```

---

## Document Size Guidelines

| Document | Target | If Exceeds |
|----------|--------|------------|
| CLAUDE.md | <80 lines | Extract to linked docs |
| QUICKSTART.md | <50 lines | Essential commands only |
| LEARNINGS.md | <100 active | Archive old entries |
| Feature specs | <100 lines | Split complex features |
| COMPONENTS.md | <200 lines | Use component-specific files |
| BACKLOG.md | <300 visible | Collapse completed in details |

---

## Quality Gates (Non-Negotiable)

| Gate | Requirement |
|------|-------------|
| **Acceptance Tests** | Every criterion has a test, all pass |
| **Full Test Suite** | 100% pass |
| **Linter** | Zero errors |
| **User Approval** | Must confirm before merge |

### Feature Completion Checklist

```markdown
### Code
- [ ] Every acceptance criterion has a test
- [ ] All tests pass
- [ ] Linter passes (zero errors)

### Documentation  
- [ ] Feature spec: status ✅
- [ ] BACKLOG.md: updated
- [ ] CLAUDE.md: status current
- [ ] COMPONENTS.md: interfaces documented
- [ ] LEARNINGS.md: bugs added (if any)
- [ ] All doc links valid
- [ ] Change manifest deleted

### Git
- [ ] Changes committed to feature branch
- [ ] User asked: "Merge to main?"
- [ ] If approved: merged with --no-ff
```

---

## Running the Scaffold

```bash
python3 scripts/scaffold_project.py <project-name> [options]
```

**Options:**
- `--type [app|lib|api|monorepo]` - Project type
- `--lang [python|typescript|rust|go|generic]` - Primary language
- `--large` - Use module-based structure for large projects
- `--interview <file.json>` - Load interview responses
- `--no-git` - Skip git initialization

**Maintenance commands:**
```bash
# Add feature with spec
python3 scripts/scaffold_project.py --new-feature "Feature title"

# Add learning entry
python3 scripts/scaffold_project.py --new-learning "Brief title"

# Add ADR
python3 scripts/scaffold_project.py --new-adr "Decision title"

# Archive old learnings
python3 scripts/scaffold_project.py --archive-learnings --older-than 90
```

---

## Templates Reference

See `references/doc-templates.md` for complete templates:
- CLAUDE.md, QUICKSTART.md, LEARNINGS.md
- Feature spec, Change manifest
- COMPONENTS.md interface template
- MODULE.md (for large projects)
- ADR template, Concept template
- DECISIONS_QUICK.md

See `references/interview-guide.md` for interview protocol.

See `references/agent-workflow.md` for detailed ADW documentation.
