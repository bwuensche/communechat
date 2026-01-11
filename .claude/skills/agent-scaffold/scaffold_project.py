#!/usr/bin/env python3
"""
Scaffold a new git project with agent-friendly documentation architecture.

This scaffold implements the Agent Development Workflow (ADW) which ensures:
- Documentation-driven development (specs before code)
- Error prevention via LEARNINGS.md
- Self-maintaining docs via change manifests
- Token-efficient navigation for AI agents

Usage:
    python3 scaffold_project.py <project-name> [options]
    
Options:
    --path <dir>              Output directory (default: current directory)
    --type <type>             Project type: app|lib|api|monorepo (default: app)
    --lang <lang>             Primary language: python|typescript|rust|go|generic (default: generic)
    --large                   Use module-based structure for large projects
    --no-git                  Skip git initialization
    --interview <file.json>   Load interview responses from JSON file
    
Maintenance commands (run from project root):
    --new-feature <title>     Add new feature to backlog with spec
    --new-learning <title>    Add new learning entry
    --new-adr <title>         Create new Architecture Decision Record
    --new-concept <name>      Create new concept document
    --archive-learnings       Move old learnings to archive
        --older-than <days>   Days threshold (default: 90)
"""

import argparse
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path


# =============================================================================
# GITIGNORE TEMPLATES
# =============================================================================

def get_gitignore(lang: str) -> str:
    """Generate .gitignore content based on language."""
    common = """# IDE
.idea/
.vscode/
*.swp
*.swo
*~

# OS
.DS_Store
Thumbs.db

# Environment
.env
.env.local
*.log

# Build artifacts
dist/
build/
*.egg-info/

# Change manifests (temporary, per-feature)
.changes/
"""
    
    lang_specific = {
        "python": """
# Python
__pycache__/
*.py[cod]
*$py.class
.Python
venv/
.venv/
ENV/
.pytest_cache/
.mypy_cache/
.coverage
htmlcov/
""",
        "typescript": """
# Node/TypeScript
node_modules/
npm-debug.log
yarn-error.log
.npm
*.tsbuildinfo
coverage/
""",
        "rust": """
# Rust
target/
Cargo.lock
**/*.rs.bk
""",
        "go": """
# Go
bin/
pkg/
vendor/
""",
        "generic": ""
    }
    
    return common + lang_specific.get(lang, "")


# =============================================================================
# LANGUAGE-SPECIFIC COMMANDS
# =============================================================================

def get_lang_commands(lang: str, project_name: str) -> dict:
    """Get language-specific commands as dict."""
    project_snake = project_name.replace('-', '_')
    
    commands = {
        "python": {
            "setup": "python -m venv venv && source venv/bin/activate && pip install -e '.[dev]'",
            "dev": f"python -m {project_snake}",
            "test": "pytest",
            "lint": "ruff check . && mypy ."
        },
        "typescript": {
            "setup": "npm install",
            "dev": "npm run dev",
            "test": "npm test",
            "lint": "npm run lint && npm run typecheck"
        },
        "rust": {
            "setup": "cargo build",
            "dev": "cargo run",
            "test": "cargo test",
            "lint": "cargo clippy && cargo fmt --check"
        },
        "go": {
            "setup": "go mod download",
            "dev": "go run .",
            "test": "go test ./...",
            "lint": "golangci-lint run"
        },
        "generic": {
            "setup": "# TODO: Add setup command",
            "dev": "# TODO: Add dev command",
            "test": "# TODO: Add test command",
            "lint": "# TODO: Add lint command"
        }
    }
    
    return commands.get(lang, commands['generic'])


def format_commands(cmds: dict) -> str:
    """Format commands dict as bash block."""
    return f"""```bash
{cmds['setup']}    # Setup
{cmds['dev']}      # Run dev
{cmds['test']}     # Test
{cmds['lint']}     # Lint
```"""


def format_commands_oneliner(cmds: dict) -> str:
    """Format as one-liners for CLAUDE.md."""
    return f"""```bash
{cmds['setup']}  # Setup
{cmds['test']}   # Test  
{cmds['lint']}   # Lint
```"""


# =============================================================================
# CLAUDE.md - ENTRY POINT (SLIM VERSION)
# =============================================================================

def get_claude_md(project_name: str, lang: str, features: list = None) -> str:
    """Generate slim CLAUDE.md focused on navigation and status."""
    cmds = get_lang_commands(lang, project_name)
    
    # Generate status table from features
    if features:
        completed = [f"{f['id']}" for f in features if f.get('status') == 'complete']
        in_progress = [(f['id'], f.get('started', '')) for f in features if f.get('status') == 'in_progress']
        ready = [f['id'] for f in features if f.get('status') == 'ready']
        blocked = [(f['id'], f.get('dependencies', [])) for f in features if f.get('status') == 'blocked']
        
        status_rows = []
        if completed:
            status_rows.append(f"| ✅ Done | {', '.join(completed)} |")
        if in_progress:
            ip_str = ', '.join([f"{fid} ({date})" if date else fid for fid, date in in_progress])
            status_rows.append(f"| 🚧 Active | {ip_str} |")
        if ready:
            status_rows.append(f"| 📋 Ready | {', '.join(ready)} |")
        if blocked:
            bl_str = ', '.join([f"{fid} (needs {', '.join(deps)})" for fid, deps in blocked])
            status_rows.append(f"| ⏸️ Blocked | {bl_str} |")
        
        status_table = "| Status | Items |\n|--------|-------|\n" + "\n".join(status_rows)
    else:
        status_table = """| Status | Items |
|--------|-------|
| ✅ Done | F000 (setup) |
| 📋 Ready | F001 |"""

    return f"""# {project_name}

> TODO: One-line description of what this project does.

## Quick Start

New here? Read [QUICKSTART.md](QUICKSTART.md) (2 min).

## Commands

{format_commands_oneliner(cmds)}

## Before Every Task

1. ⚠️ Check [LEARNINGS.md](LEARNINGS.md) for known pitfalls
2. 📋 Pick task from [BACKLOG.md](BACKLOG.md)  
3. 📝 Verify feature spec exists in `docs/features/`
4. 📄 Create change manifest: `.changes/[feature-id].md`

## Current Status

{status_table}

## Navigation

| Need | Location |
|------|----------|
| **Start here** | [QUICKSTART.md](QUICKSTART.md) |
| **Pick work** | [BACKLOG.md](BACKLOG.md) |
| **Avoid mistakes** | [LEARNINGS.md](LEARNINGS.md) |
| **Architecture** | [docs/architecture/INDEX.md](docs/architecture/INDEX.md) |
| **Why decisions** | [DECISIONS_QUICK.md](DECISIONS_QUICK.md) |
| **Code style** | [CONVENTIONS.md](CONVENTIONS.md) |

## Key Patterns

- **Errors**: `src/utils/errors` 
- **Tests**: Co-located as `*.test.*`
- **Config**: Environment variables via `.env`
"""


# =============================================================================
# QUICKSTART.md - MINIMAL ONBOARDING
# =============================================================================

def get_quickstart_md(project_name: str, lang: str) -> str:
    """Generate QUICKSTART.md for fast agent onboarding."""
    cmds = get_lang_commands(lang, project_name)
    
    dir_structure = {
        "python": """```
src/           → Source code
tests/         → Test files (pytest)
docs/          → Documentation
```""",
        "typescript": """```
src/           → Source code
tests/         → Test files
docs/          → Documentation
```""",
        "rust": """```
src/           → Source code
tests/         → Integration tests
docs/          → Documentation
```""",
        "go": """```
cmd/           → Entry points
internal/      → Private packages
pkg/           → Public packages
docs/          → Documentation
```""",
        "generic": """```
src/           → Source code
tests/         → Test files
docs/          → Documentation
```"""
    }

    return f"""# Quickstart for AI Agents

**Read time**: 2 minutes. Everything you need to start contributing.

## 1. What This Is

{project_name}: TODO: One sentence description.

**Stack**: {lang.title() if lang != 'generic' else 'TODO: Define stack'}

## 2. Get Running

```bash
{cmds['setup']}

# Verify
{cmds['test']}

# Start dev
{cmds['dev']}
```

## 3. Make a Change

```bash
# Before coding
{cmds['test']} --watch    # Keep tests running (if supported)

# After coding
{cmds['lint']}            # Must pass
{cmds['test']}            # Must pass
```

## 4. Where Things Are

{dir_structure.get(lang, dir_structure['generic'])}

## 5. Workflow (Every Feature)

1. Check [LEARNINGS.md](LEARNINGS.md) for gotchas
2. Read/create feature spec in `docs/features/`
3. Create `.changes/[feature-id].md` (change manifest)
4. Implement with tests
5. Update all docs in manifest
6. Delete manifest when done

## 6. Before You Commit

- [ ] Tests pass
- [ ] Lint passes  
- [ ] Feature spec marked complete
- [ ] BACKLOG.md status updated
- [ ] LEARNINGS.md updated (if bugs solved)
- [ ] Change manifest deleted
"""


# =============================================================================
# LEARNINGS.md - ERROR PREVENTION
# =============================================================================

def get_learnings_md(project_name: str) -> str:
    """Generate LEARNINGS.md for error prevention."""
    today = datetime.now().strftime("%Y-%m-%d")
    
    return f"""# Project Learnings

Solutions to problems encountered during development. **Search this before debugging.**

## How to Use

1. **Before debugging**: Search for error messages or symptoms
2. **After solving a tricky bug**: Add entry (keep brief, 5-10 lines)
3. **Maintenance**: Archive entries older than 90 days

## Quick Reference

| Symptom | Solution | Entry |
|---------|----------|-------|
| <!-- Add common issues here --> | | |

---

## Active Learnings

### L001: Example - Template Entry
**Date**: {today}
**Symptoms**: What error or behavior you observed
**Root Cause**: Why this happened
**Solution**: How to fix it
**Prevention**: How to avoid it in future
**Files**: `path/to/relevant/files.ts`

---

<!-- Add new learnings above this line -->

## Patterns to Avoid

### DON'T: [Anti-pattern name]
**Why**: [What problem it causes]
**Instead**: [Correct approach]

---

## Environment Gotchas

### Local Development
- [List local-specific issues]

### CI/CD
- [List CI-specific issues]

### Production
- [List prod-specific issues]

---

## Archived Learnings

<details>
<summary>Entries older than 90 days (click to expand)</summary>

<!-- Old entries are moved here automatically -->

</details>
"""


# =============================================================================
# DECISIONS_QUICK.md - COMPRESSED ADRS
# =============================================================================

def get_decisions_quick_md() -> str:
    """Generate compressed ADR reference."""
    return """# Quick Decision Reference

One-line summaries of architectural decisions. Full details in [docs/adr/](docs/adr/).

## Active Decisions

| ID | Decision | Why (Brief) | Trade-off |
|----|----------|-------------|-----------|
| ADR-0001 | Initial architecture | Project setup | Baseline, may evolve |
| <!-- Add decisions here --> | | | |

## Superseded (Don't Follow)

| ID | Was | Now | Why Changed |
|----|-----|-----|-------------|
| <!-- Old decisions here --> | | | |

---

**To add a decision**: Create ADR in `docs/adr/`, then add one-liner here.
"""


# =============================================================================
# BACKLOG.md - WORK QUEUE
# =============================================================================

def get_backlog_md(project_name: str, features: list = None) -> str:
    """Generate BACKLOG.md with feature specifications."""
    today = datetime.now().strftime("%Y-%m-%d")
    
    def format_feature(f):
        status_icons = {
            'ready': '📋',
            'in_progress': '🚧', 
            'blocked': '⏸️',
            'complete': '✅'
        }
        icon = status_icons.get(f.get('status', 'ready'), '📋')
        
        criteria = '\n'.join([f"- [ ] {c}" for c in f.get('acceptance_criteria', ['TODO: Add criteria'])])
        deps = ', '.join(f.get('dependencies', [])) or 'None'
        size = f.get('size', 'M')
        
        spec_link = ""
        if size == 'L' or f.get('has_spec'):
            slug = f['id'].lower()
            spec_link = f"\n**Spec**: [docs/features/{slug}.md](docs/features/{slug}.md)"
        
        return f"""### {f['id']}: {f['title']} {icon}
**Status**: {f.get('status', 'Ready').replace('_', ' ').title()}
**Size**: {size} | **Dependencies**: {deps}{spec_link}
**Acceptance Criteria**:
{criteria}

---
"""

    if features:
        p0 = [f for f in features if f.get('priority') == 'P0']
        p1 = [f for f in features if f.get('priority') == 'P1']
        p2 = [f for f in features if f.get('priority') == 'P2']
        
        p0_section = "\n".join([format_feature(f) for f in p0]) if p0 else "No P0 features yet.\n"
        p1_section = "\n".join([format_feature(f) for f in p1]) if p1 else "No P1 features yet.\n"
        p2_section = "\n".join([format_feature(f) for f in p2]) if p2 else "No P2 features yet.\n"
    else:
        p0_section = """### F001: [First Feature] 📋
**Status**: Ready
**Size**: M | **Dependencies**: None
**Acceptance Criteria**:
- [ ] TODO: Define what "done" means
- [ ] TODO: Add testable criteria

---
"""
        p1_section = "No P1 features yet.\n"
        p2_section = "No P2 features yet.\n"

    return f"""# Feature Backlog

Prioritized features for {project_name}. Pick any "📋 Ready" feature.

## Workflow Reminder

1. **Before starting**: Create/check feature spec in `docs/features/`
2. **During work**: Create `.changes/[id].md` manifest
3. **After completing**: Update this file, delete manifest

## Status Legend

| Icon | Status | Meaning |
|------|--------|---------|
| 📋 | Ready | Can start immediately |
| 🚧 | In Progress | Being worked on |
| ⏸️ | Blocked | Waiting on dependencies |
| ✅ | Complete | Done and tested |

## Priority Levels

- **P0**: MVP - Must have for launch
- **P1**: Important - Soon after MVP  
- **P2**: Nice to have

---

## P0: MVP Features

{p0_section}

## P1: Post-MVP

{p1_section}

## P2: Nice to Have

{p2_section}

## Dependency Graph

```
TODO: Visualize dependencies
F001 ──▶ F002 ──▶ F003
```

---

## Archived (Completed)

<details>
<summary>Click to expand completed features</summary>

### F000: Project Setup ✅
**Completed**: {today}
- Initial scaffold
- Documentation structure
- Development environment

</details>
"""


# =============================================================================
# CONVENTIONS.md - WITH DOC TRIGGERS
# =============================================================================

def get_conventions_md(lang: str) -> str:
    """Generate CONVENTIONS.md with documentation triggers."""
    lang_conventions = {
        "python": """## Python Conventions

- Type hints for all function signatures
- Docstrings: Google style  
- Formatting: Black + isort
- Linting: Ruff + mypy
- Testing: pytest
""",
        "typescript": """## TypeScript Conventions

- Strict mode (`strict: true`)
- Interfaces over type aliases for objects
- Formatting: Prettier
- Linting: ESLint
- Testing: Jest or Vitest
""",
        "rust": """## Rust Conventions

- `cargo fmt` before commit
- Doc comments on public items
- `thiserror` for error types
- Testing: built-in `#[test]`
""",
        "go": """## Go Conventions

- `gofmt` before commit
- Effective Go guidelines
- Error wrapping with `fmt.Errorf`
- Testing: built-in `testing`
""",
        "generic": """## Language Conventions

TODO: Define language-specific conventions.
"""
    }

    return f"""# Coding Conventions

Standards for this project. All contributors (human and AI) must follow these.

## Naming

| Type | Convention | Example |
|------|------------|---------|
| Files | snake_case | `user_service.py` |
| Classes | PascalCase | `UserService` |
| Functions | snake_case | `get_user()` |
| Constants | SCREAMING_CASE | `MAX_RETRIES` |
| Config files | kebab-case | `docker-compose.yml` |

{lang_conventions.get(lang, lang_conventions['generic'])}

## Testing

- Co-locate tests: `thing.ts` → `thing.test.ts`
- Test naming: `test_[what]_[condition]_[expected]`
- Coverage target: 80%+ for critical paths

## Git

- Commits: `type: description` (feat, fix, docs, refactor, test)
- Branches: `type/description` (feature/, bugfix/, docs/)
- PRs: Reference feature ID (e.g., "Implements F001")

---

## Documentation Triggers

### After Creating a File

Ask yourself:
- [ ] Does `docs/architecture/COMPONENTS.md` need updating?
- [ ] Is there a new concept to document in `docs/concepts/`?
- [ ] Should this be mentioned in the feature spec?

### After Fixing a Bug

Ask yourself:
- [ ] Did this take >15 minutes to figure out?
- [ ] Would another agent hit the same issue?
- [ ] → Add to [LEARNINGS.md](LEARNINGS.md)

### After Completing a Feature

**Mandatory updates:**
- [ ] Feature spec status → ✅ Complete
- [ ] BACKLOG.md status → ✅
- [ ] CLAUDE.md status table (if major feature)
- [ ] Delete `.changes/[feature-id].md`

**Check if needed:**
- [ ] COMPONENTS.md (new/changed interfaces)
- [ ] New concept docs
- [ ] ADR (if architectural decision made)
- [ ] QUICKSTART.md (if setup changed)

### When to Create an ADR

Create `docs/adr/NNNN-title.md` when:
- Choosing between significant alternatives
- Making a decision that's hard to reverse
- The "why" isn't obvious from the code

Then add one-liner to [DECISIONS_QUICK.md](DECISIONS_QUICK.md).
"""


# =============================================================================
# FEATURE SPEC TEMPLATE
# =============================================================================

def get_feature_template() -> str:
    """Generate feature specification template."""
    return """# Feature: [Feature Name]

**ID**: F0XX | **Status**: 📋 Ready | **Priority**: P0/P1/P2 | **Size**: S/M/L

## What

[2-3 sentences: What this feature does for users]

## Why

[1-2 sentences: Business or user value]

## Acceptance Criteria

- [ ] [Specific, testable criterion]
- [ ] [Specific, testable criterion]  
- [ ] [Edge case handling]
- [ ] [Error case handling]

## Technical Approach

### Components Affected

| Component | Change Type | Description |
|-----------|-------------|-------------|
| [name] | New/Modify | [what changes] |

### Interface Contract

```typescript
// Define public interfaces - implementation MUST match
interface NewInterface {
  method(param: Type): ReturnType;
}
```

### Data Changes

- [ ] New fields: [describe]
- [ ] Migrations needed: [yes/no]
- [ ] Schema changes: [describe]

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Happy path | [precondition] | [action] | [result] |
| Invalid input | [precondition] | [action] | [error] |
| Edge case | [precondition] | [action] | [result] |

## Dependencies

- **Requires**: [Feature IDs that must complete first]
- **Blocks**: [Feature IDs that depend on this]

## Open Questions

- [ ] [Unresolved question needing decision]

---

## Implementation Notes

<!-- Fill in after implementation -->

**Completed**: YYYY-MM-DD
**Actual approach**: [If different from planned]
**Learnings**: [Reference LEARNINGS.md entries if any]
"""


# =============================================================================
# CHANGE MANIFEST TEMPLATE
# =============================================================================

def get_change_manifest_template() -> str:
    """Generate change manifest template."""
    return """# Change Manifest: F0XX - [Feature Name]

Created: YYYY-MM-DD

## Files to Change

### New Files
- [ ] `path/to/new/file.ts` - [purpose]

### Modified Files  
- [ ] `path/to/existing.ts` - [what changes]

## Documentation Updates

### Must Update (Before Merge)
- [ ] `docs/features/f0xx.md` - Mark status ✅
- [ ] `BACKLOG.md` - Update status
- [ ] `CLAUDE.md` - Update status table (if major)

### Check If Needed
- [ ] `docs/architecture/COMPONENTS.md` - New/changed interfaces
- [ ] `LEARNINGS.md` - If non-obvious bugs solved
- [ ] `docs/concepts/[name].md` - New concepts
- [ ] `QUICKSTART.md` - If setup changed
- [ ] `DECISIONS_QUICK.md` - If ADR created

### Verify Still Accurate
- [ ] Examples in docs still work
- [ ] Links not broken

## Interface Contract

<!-- Copy from feature spec - implementation MUST match -->

```typescript
// Paste interface definitions here
```

## Bugs Solved (for LEARNINGS.md)

<!-- Note any non-obvious bugs to add to LEARNINGS.md -->

| Symptom | Root Cause | Solution |
|---------|------------|----------|
| | | |

---

**Delete this file after merge.**
"""


# =============================================================================
# ARCHITECTURE DOCS
# =============================================================================

def get_architecture_index() -> str:
    """Generate docs/architecture/INDEX.md for navigation."""
    return """# Architecture Documentation

Find the right doc quickly. Don't read everything—read what you need.

## By Task

| If you're working on... | Read | ~Lines |
|-------------------------|------|--------|
| Understanding the system | [OVERVIEW.md](OVERVIEW.md) | ~100 |
| Component interfaces | [COMPONENTS.md](COMPONENTS.md) | ~150 |
| Data models | [DATA_MODEL.md](DATA_MODEL.md) | ~100 |
| External integrations | [INTEGRATIONS.md](INTEGRATIONS.md) | ~80 |

## Component Quick Reference

| Component | Purpose | Entry Point |
|-----------|---------|-------------|
| <!-- Add components --> | | |

## Reading Order (If New)

```
OVERVIEW.md → COMPONENTS.md → (task-specific docs)
```

## Recent Changes

| Date | Change | See |
|------|--------|-----|
| <!-- Track major arch changes --> | | |
"""


def get_architecture_overview(project_name: str, components: list = None) -> str:
    """Generate architecture overview."""
    if components:
        comp_list = "\n".join([f"- **{c['name']}**: {c.get('description', 'TODO')}" for c in components])
    else:
        comp_list = """- **TODO**: Add components"""

    return f"""# Architecture Overview

## TL;DR

{project_name} is a TODO: [one sentence architecture summary].

## System Diagram

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Component  │────▶│  Component  │────▶│  Component  │
│      A      │◀────│      B      │◀────│      C      │
└─────────────┘     └─────────────┘     └─────────────┘
```

## Components

{comp_list}

## Data Flow

1. TODO: Describe how data flows through the system

## Key Constraints

- TODO: List architectural constraints

## See Also

- [COMPONENTS.md](COMPONENTS.md) - Detailed component interfaces
- [DATA_MODEL.md](DATA_MODEL.md) - Entity definitions
- [ADRs](../adr/INDEX.md) - Why decisions were made
"""


def get_components_md() -> str:
    """Generate COMPONENTS.md template."""
    return """# Component Interfaces

Contracts that define how components interact. **Implementation must match these.**

## TL;DR

| Component | Purpose | Interface |
|-----------|---------|-----------|
| <!-- Summary table --> | | |

---

## [Component Name]

### Purpose

[What this component does]

### Public Interface

```typescript
interface ComponentName {
  // Define ALL public methods
  method(param: Type): ReturnType;
}
```

### Dependencies

- **Uses**: [Other components this calls]
- **Used by**: [Components that call this]

### Configuration

| Config | Type | Default | Description |
|--------|------|---------|-------------|
| | | | |

### Example Usage

```typescript
// Show how to use this component
const result = component.method(input);
```

---

<!-- Add more components following the same pattern -->
"""


def get_data_model_md(entities: list = None) -> str:
    """Generate DATA_MODEL.md."""
    if entities:
        entity_sections = []
        for e in entities:
            rels = ', '.join(e.get('relationships', [])) or 'None'
            entity_sections.append(f"""### {e['name']}

{e.get('description', 'TODO: Add description')}

**Relationships**: {rels}

```typescript
interface {e['name']} {{
  id: string;
  // TODO: Add fields
}}
```
""")
        entities_content = "\n".join(entity_sections)
    else:
        entities_content = """### [Entity Name]

[Description]

**Relationships**: [Other entities]

```typescript
interface Entity {
  id: string;
  // fields
}
```
"""

    return f"""# Data Model

Entity definitions and relationships.

## TL;DR

```
[Entity A] ──1:N──▶ [Entity B] ──1:1──▶ [Entity C]
```

## Entities

{entities_content}

## Indexes

| Entity | Field(s) | Purpose |
|--------|----------|---------|
| | | |

## Migrations

<!-- Track schema changes -->

| Version | Change | Date |
|---------|--------|------|
| 001 | Initial schema | YYYY-MM-DD |
"""


def get_integrations_md() -> str:
    """Generate INTEGRATIONS.md for external services."""
    return """# External Integrations

How this project connects to external services.

## TL;DR

| Service | Purpose | Auth |
|---------|---------|------|
| <!-- List services --> | | |

---

## [Service Name]

### Purpose

[What we use this service for]

### Configuration

| Env Var | Description | Required |
|---------|-------------|----------|
| `SERVICE_API_KEY` | API key | Yes |

### Usage

```typescript
// How to call this service
import { serviceClient } from './services/service';
const result = await serviceClient.method();
```

### Error Handling

| Error | Cause | Recovery |
|-------|-------|----------|
| 401 | Invalid key | Check env var |
| 429 | Rate limited | Retry with backoff |

### Testing

- Mock: `tests/mocks/service.ts`
- Integration tests require: [describe setup]
"""


# =============================================================================
# ADR TEMPLATES
# =============================================================================

def get_adr_index() -> str:
    """Generate ADR index."""
    return """# Architecture Decision Records

Decisions that shape the system. For quick reference, see [DECISIONS_QUICK.md](../../DECISIONS_QUICK.md).

## Index

| ID | Title | Status | Date |
|----|-------|--------|------|
| [0001](0001-initial-architecture.md) | Initial Architecture | Accepted | YYYY-MM-DD |

## How to Add

1. Copy [TEMPLATE.md](TEMPLATE.md)
2. Name as `NNNN-brief-title.md`
3. Fill in context, decision, consequences
4. Add to index above
5. Add one-liner to `DECISIONS_QUICK.md`
"""


def get_adr_template() -> str:
    """Generate ADR template."""
    return """# ADR-NNNN: [Title]

## Status

Proposed | Accepted | Deprecated | Superseded by [ADR-NNNN](link)

## Context

What situation prompted this decision?

## Decision

We will [specific decision].

## Consequences

### Positive
- [Benefit]

### Negative  
- [Trade-off]

## Alternatives Considered

### [Alternative A]
Rejected because: [reason]
"""


def get_initial_adr(project_name: str) -> str:
    """Generate initial ADR for project setup."""
    today = datetime.now().strftime("%Y-%m-%d")
    return f"""# ADR-0001: Initial Architecture

## Status

Accepted ({today})

## Context

Setting up {project_name} with a documentation-first approach optimized for AI agent development.

## Decision

We will use the Agent Development Workflow (ADW) which includes:
- Feature specs before implementation
- LEARNINGS.md for error prevention
- Change manifests for documentation tracking
- Token-efficient hierarchical documentation

## Consequences

### Positive
- Agents can work in parallel with clear contracts
- Mistakes don't repeat (LEARNINGS.md)
- Documentation stays current (change manifests)
- Fast onboarding for new agents

### Negative
- More upfront documentation work
- Need to maintain change manifests
- Learning curve for the workflow
"""


# =============================================================================
# CONCEPTS
# =============================================================================

def get_concepts_readme() -> str:
    """Generate concepts README."""
    return """# Concepts

Complex ideas that need dedicated explanation. Keep these focused and linked from other docs.

## When to Create

Create a concept doc when:
- Idea is referenced in 2+ places
- Needs more than a paragraph to explain
- Has specific gotchas or patterns

## Index

| Concept | Summary |
|---------|---------|
| <!-- Add concepts --> | |

## Template

See any existing concept doc for structure.
"""


# =============================================================================
# README.md
# =============================================================================

def get_readme(project_name: str, description: str = None) -> str:
    """Generate README.md."""
    desc = description or "TODO: Project description"
    return f"""# {project_name}

{desc}

## Overview

TODO: What problem does this solve? Who is it for?

## Installation

```bash
# TODO: Add installation steps
```

## Usage

```bash
# TODO: Add usage examples
```

## Documentation

| Doc | Purpose |
|-----|---------|
| [CLAUDE.md](CLAUDE.md) | AI agent entry point |
| [QUICKSTART.md](QUICKSTART.md) | Fast onboarding |
| [BACKLOG.md](BACKLOG.md) | Feature roadmap |
| [docs/architecture/](docs/architecture/) | System design |

## Contributing

See [CONVENTIONS.md](CONVENTIONS.md) for standards.

## License

TODO: Add license
"""


# =============================================================================
# LARGE PROJECT: MODULE STRUCTURE
# =============================================================================

def get_module_md(module_name: str, lang: str) -> str:
    """Generate MODULE.md for a module in a large project."""
    return f"""# Module: {module_name}

> TODO: One line description of what this module does.

## Ownership

| Aspect | Details |
|--------|---------|
| **Scope** | TODO: What this module handles |
| **Not Scope** | TODO: What belongs elsewhere |
| **Depends On** | TODO: Other modules used |
| **Used By** | TODO: Modules that use this |

## Entry Points

| Task | Start Here |
|------|------------|
| Add new [X] | `src/[file]` |
| Modify [Y] | `src/[file]` |

## Module Commands

```bash
# If module has specific commands
npm run test:{module_name}
npm run lint:{module_name}
```

## Quick Links

- [Components](./COMPONENTS.md)
- [Learnings](./LEARNINGS.md)
"""


def get_dependencies_md() -> str:
    """Generate DEPENDENCIES.md for large projects."""
    return """# Module Dependencies

How modules relate to each other.

## Dependency Matrix

| Module | Depends On | API Surface |
|--------|------------|-------------|
| <!-- Add modules --> | | |

## Dependency Graph

```
auth ──────┬──▶ payments ──▶ reporting
           │        │
           │        ▼
           └──▶ notifications
```

## Breaking Change Protocol

When modifying a module's public API:

1. Check "Used By" in that module's MODULE.md
2. Update dependent modules' specs
3. Coordinate implementation
4. Update integration tests
"""


# =============================================================================
# MAINTENANCE COMMANDS
# =============================================================================

def create_new_feature(title: str, project_path: Path) -> None:
    """Add new feature to BACKLOG.md and create spec."""
    backlog = project_path / "BACKLOG.md"
    features_dir = project_path / "docs" / "features"
    
    if not backlog.exists():
        print(f"❌ BACKLOG.md not found at {project_path}")
        sys.exit(1)
    
    content = backlog.read_text()
    
    # Find highest feature number
    feature_nums = re.findall(r'F(\d+)', content)
    next_num = max([int(n) for n in feature_nums] + [0]) + 1
    feature_id = f"F{next_num:03d}"
    
    # Add to backlog
    new_feature = f"""
### {feature_id}: {title} 📋
**Status**: Ready
**Size**: M | **Dependencies**: None
**Spec**: [docs/features/{feature_id.lower()}.md](docs/features/{feature_id.lower()}.md)
**Acceptance Criteria**:
- [ ] TODO: Define acceptance criteria

---
"""
    
    if "## P1:" in content:
        content = content.replace("## P1:", new_feature + "\n## P1:")
    elif "## P0:" in content:
        # Add after P0 header
        p0_pos = content.find("## P0:")
        next_section = content.find("## P1:", p0_pos)
        if next_section == -1:
            next_section = content.find("## P2:", p0_pos)
        if next_section != -1:
            content = content[:next_section] + new_feature + "\n" + content[next_section:]
        else:
            content += new_feature
    else:
        content += new_feature
    
    backlog.write_text(content)
    print(f"✅ Added {feature_id} to BACKLOG.md")
    
    # Create feature spec
    features_dir.mkdir(parents=True, exist_ok=True)
    spec_content = get_feature_template().replace("F0XX", feature_id).replace("[Feature Name]", title)
    spec_path = features_dir / f"{feature_id.lower()}.md"
    spec_path.write_text(spec_content)
    print(f"✅ Created spec: docs/features/{feature_id.lower()}.md")
    
    # Create change manifest template
    changes_dir = project_path / ".changes"
    changes_dir.mkdir(exist_ok=True)
    manifest_content = get_change_manifest_template().replace("F0XX", feature_id).replace("[Feature Name]", title)
    manifest_path = changes_dir / f"{feature_id.lower()}.md"
    manifest_path.write_text(manifest_content)
    print(f"✅ Created manifest: .changes/{feature_id.lower()}.md")
    
    print(f"\nNext steps:")
    print(f"   1. Edit docs/features/{feature_id.lower()}.md - fill in spec")
    print(f"   2. Edit .changes/{feature_id.lower()}.md - plan your changes")
    print(f"   3. Implement the feature")
    print(f"   4. Update docs per manifest, then delete manifest")


def create_new_learning(title: str, project_path: Path) -> None:
    """Add new learning entry to LEARNINGS.md."""
    learnings = project_path / "LEARNINGS.md"
    
    if not learnings.exists():
        print(f"❌ LEARNINGS.md not found at {project_path}")
        sys.exit(1)
    
    content = learnings.read_text()
    today = datetime.now().strftime("%Y-%m-%d")
    
    # Find highest learning number
    learning_nums = re.findall(r'### L(\d+):', content)
    next_num = max([int(n) for n in learning_nums] + [0]) + 1
    
    new_entry = f"""### L{next_num:03d}: {title}
**Date**: {today}
**Symptoms**: TODO: What error or behavior you observed
**Root Cause**: TODO: Why this happened
**Solution**: TODO: How to fix it
**Prevention**: TODO: How to avoid it
**Files**: TODO: `path/to/relevant/files`

---

"""
    
    # Insert after "## Active Learnings"
    marker = "## Active Learnings"
    if marker in content:
        pos = content.find(marker) + len(marker)
        # Find the next line
        newline = content.find("\n", pos)
        content = content[:newline+1] + "\n" + new_entry + content[newline+1:]
    else:
        content += "\n" + new_entry
    
    learnings.write_text(content)
    print(f"✅ Added L{next_num:03d}: {title} to LEARNINGS.md")
    print("   Fill in the details while the bug is fresh!")


def create_new_adr(title: str, project_path: Path) -> None:
    """Create a new ADR."""
    adr_dir = project_path / "docs" / "adr"
    
    if not adr_dir.exists():
        print(f"❌ ADR directory not found at {adr_dir}")
        sys.exit(1)
    
    existing = list(adr_dir.glob("[0-9][0-9][0-9][0-9]-*.md"))
    next_num = max([int(f.name[:4]) for f in existing] + [0]) + 1
    
    slug = "".join(c if c.isalnum() else "-" for c in title.lower()).strip("-")
    slug = "-".join(filter(None, slug.split("-")))[:50]
    filename = f"{next_num:04d}-{slug}.md"
    
    content = f"""# ADR-{next_num:04d}: {title}

## Status

Proposed

## Context

<!-- What situation prompted this decision? -->

## Decision

We will [specific decision].

## Consequences

### Positive
- 

### Negative
- 

## Alternatives Considered

### [Alternative A]
Rejected because: 
"""
    
    (adr_dir / filename).write_text(content)
    print(f"✅ Created: docs/adr/{filename}")
    print("   Remember to:")
    print("   1. Update docs/adr/INDEX.md")
    print("   2. Add one-liner to DECISIONS_QUICK.md")


def create_new_concept(name: str, project_path: Path) -> None:
    """Create new concept document."""
    concepts_dir = project_path / "docs" / "concepts"
    concepts_dir.mkdir(parents=True, exist_ok=True)
    
    slug = "".join(c if c.isalnum() else "-" for c in name.lower()).strip("-")
    slug = "-".join(filter(None, slug.split("-")))
    filename = f"{slug}.md"
    
    content = f"""# Concept: {name}

## TL;DR

[2-3 sentences covering the essential understanding]

## What It Is

[One paragraph explaining this concept]

## Why It Exists

[What problem does this solve?]

## How It Works

### Overview

[Brief explanation]

### Key Points

1. [Point one]
2. [Point two]

## Usage Example

```
# Code example
```

## Common Pitfalls

- **Pitfall**: How to avoid

## Related

- [Link to related doc](../path)
"""
    
    (concepts_dir / filename).write_text(content)
    print(f"✅ Created: docs/concepts/{filename}")
    print("   Remember to update docs/concepts/README.md index")


def archive_learnings(project_path: Path, older_than_days: int = 90) -> None:
    """Move old learnings to archive section."""
    learnings = project_path / "LEARNINGS.md"
    
    if not learnings.exists():
        print(f"❌ LEARNINGS.md not found at {project_path}")
        sys.exit(1)
    
    content = learnings.read_text()
    cutoff = datetime.now() - timedelta(days=older_than_days)
    
    # Find all learning entries with dates
    pattern = r'(### L\d+:.*?(?=### L\d+:|## Patterns|## Environment|## Archived|$))'
    entries = re.findall(pattern, content, re.DOTALL)
    
    archived = []
    kept = []
    
    for entry in entries:
        date_match = re.search(r'\*\*Date\*\*:\s*(\d{4}-\d{2}-\d{2})', entry)
        if date_match:
            entry_date = datetime.strptime(date_match.group(1), "%Y-%m-%d")
            if entry_date < cutoff:
                archived.append(entry.strip())
            else:
                kept.append(entry)
        else:
            kept.append(entry)
    
    if not archived:
        print(f"No learnings older than {older_than_days} days found.")
        return
    
    # Rebuild content
    # Keep everything before "## Active Learnings" entries
    active_marker = "## Active Learnings"
    active_pos = content.find(active_marker)
    
    if active_pos == -1:
        print("❌ Could not find '## Active Learnings' section")
        return
    
    # Find where active learnings end
    patterns_pos = content.find("## Patterns to Avoid")
    env_pos = content.find("## Environment Gotchas")
    archive_pos = content.find("## Archived Learnings")
    
    end_pos = min([p for p in [patterns_pos, env_pos, archive_pos] if p != -1] or [len(content)])
    
    # Rebuild
    before_active = content[:active_pos + len(active_marker) + 1]
    kept_content = "\n".join(kept) if kept else "\n<!-- No active learnings -->\n"
    after_entries = content[end_pos:]
    
    # Add to archive section
    if "## Archived Learnings" in after_entries:
        archive_insert = "\n\n".join(archived)
        after_entries = after_entries.replace(
            "<!-- Old entries are moved here automatically -->",
            archive_insert + "\n\n<!-- Old entries are moved here automatically -->"
        )
    
    new_content = before_active + "\n" + kept_content + "\n" + after_entries
    learnings.write_text(new_content)
    
    print(f"✅ Archived {len(archived)} learning(s) older than {older_than_days} days")


# =============================================================================
# MAIN SCAFFOLD FUNCTION
# =============================================================================

def scaffold_project(
    name: str,
    output_path: Path,
    project_type: str,
    lang: str,
    init_git: bool,
    large: bool = False,
    interview_data: dict = None
) -> None:
    """Create complete project structure."""
    project_dir = output_path / name
    
    if project_dir.exists():
        print(f"❌ Directory exists: {project_dir}")
        sys.exit(1)
    
    print(f"🚀 Creating {name}...")
    print(f"   Type: {project_type}, Language: {lang}, Large: {large}")
    
    # Extract interview data
    features = interview_data.get('features', []) if interview_data else None
    components = interview_data.get('architecture', {}).get('components', []) if interview_data else None
    entities = interview_data.get('architecture', {}).get('data_entities', []) if interview_data else None
    description = interview_data.get('project', {}).get('description') if interview_data else None
    
    # Create directories
    dirs = [
        "src",
        "tests",
        "docs/architecture",
        "docs/adr",
        "docs/concepts",
        "docs/features",
        "docs/archive/features",
        "docs/archive/learnings",
        ".changes",
    ]
    
    if large:
        # Add example module structure
        dirs.extend([
            "modules/core",
            "modules/core/src",
        ])
    
    for d in dirs:
        (project_dir / d).mkdir(parents=True, exist_ok=True)
        print(f"   📁 {d}/")
    
    # Create files
    files = {
        # Root files
        "CLAUDE.md": get_claude_md(name, lang, features),
        "QUICKSTART.md": get_quickstart_md(name, lang),
        "LEARNINGS.md": get_learnings_md(name),
        "BACKLOG.md": get_backlog_md(name, features),
        "CONVENTIONS.md": get_conventions_md(lang),
        "DECISIONS_QUICK.md": get_decisions_quick_md(),
        "README.md": get_readme(name, description),
        ".gitignore": get_gitignore(lang),
        
        # Architecture
        "docs/architecture/INDEX.md": get_architecture_index(),
        "docs/architecture/OVERVIEW.md": get_architecture_overview(name, components),
        "docs/architecture/COMPONENTS.md": get_components_md(),
        "docs/architecture/DATA_MODEL.md": get_data_model_md(entities),
        "docs/architecture/INTEGRATIONS.md": get_integrations_md(),
        
        # ADRs
        "docs/adr/INDEX.md": get_adr_index(),
        "docs/adr/TEMPLATE.md": get_adr_template(),
        "docs/adr/0001-initial-architecture.md": get_initial_adr(name),
        
        # Features
        "docs/features/TEMPLATE.md": get_feature_template(),
        
        # Concepts
        "docs/concepts/README.md": get_concepts_readme(),
        
        # Change manifest template
        ".changes/TEMPLATE.md": get_change_manifest_template(),
        
        # Placeholder files
        "src/.gitkeep": "",
        "tests/.gitkeep": "",
    }
    
    if large:
        files.update({
            "docs/architecture/DEPENDENCIES.md": get_dependencies_md(),
            "modules/core/MODULE.md": get_module_md("core", lang),
            "modules/core/COMPONENTS.md": get_components_md(),
            "modules/core/LEARNINGS.md": get_learnings_md("core"),
            "modules/core/src/.gitkeep": "",
        })
    
    for path, content in files.items():
        (project_dir / path).write_text(content)
        print(f"   📄 {path}")
    
    # Initialize git
    if init_git:
        try:
            subprocess.run(["git", "init"], cwd=project_dir, capture_output=True, check=True)
            subprocess.run(["git", "add", "."], cwd=project_dir, capture_output=True, check=True)
            subprocess.run(
                ["git", "commit", "-m", "feat: initial scaffold with agent development workflow"],
                cwd=project_dir, capture_output=True, check=True
            )
            print("   🔧 Git initialized")
        except (subprocess.CalledProcessError, FileNotFoundError):
            print("   ⚠️  Git init skipped")
    
    print(f"\n✅ Created: {project_dir}")
    print("\nNext steps:")
    print(f"   cd {name}")
    print("   1. Update CLAUDE.md description")
    print("   2. Review BACKLOG.md features")
    print("   3. Fill in docs/architecture/OVERVIEW.md")
    print("   4. Start building! 🚀")
    print("\nAgent workflow:")
    print("   • Pick feature from BACKLOG.md")
    print("   • Create spec in docs/features/")
    print("   • Create manifest in .changes/")
    print("   • Implement, update docs, delete manifest")


# =============================================================================
# MAIN
# =============================================================================

def main():
    parser = argparse.ArgumentParser(
        description="Scaffold agent-friendly project with documentation-driven workflow",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  %(prog)s my-project --lang typescript
  %(prog)s my-api --type api --lang python
  %(prog)s big-project --large --lang rust

Maintenance (from project root):
  %(prog)s --new-feature "User authentication"
  %(prog)s --new-learning "Race condition in token refresh"
  %(prog)s --archive-learnings --older-than 60
        """
    )
    
    parser.add_argument("name", nargs="?", help="Project name")
    parser.add_argument("--path", default=".", help="Output directory")
    parser.add_argument("--type", choices=["app", "lib", "api", "monorepo"], default="app")
    parser.add_argument("--lang", choices=["python", "typescript", "rust", "go", "generic"], default="generic")
    parser.add_argument("--large", action="store_true", help="Use module-based structure")
    parser.add_argument("--no-git", action="store_true")
    parser.add_argument("--interview", help="JSON file with interview responses")
    
    # Maintenance commands
    parser.add_argument("--new-feature", metavar="TITLE", help="Add feature with spec")
    parser.add_argument("--new-learning", metavar="TITLE", help="Add learning entry")
    parser.add_argument("--new-adr", metavar="TITLE", help="Create new ADR")
    parser.add_argument("--new-concept", metavar="NAME", help="Create concept doc")
    parser.add_argument("--archive-learnings", action="store_true", help="Archive old learnings")
    parser.add_argument("--older-than", type=int, default=90, help="Days threshold for archiving")
    
    args = parser.parse_args()
    
    # Handle maintenance commands
    if args.new_feature:
        create_new_feature(args.new_feature, Path(args.path))
    elif args.new_learning:
        create_new_learning(args.new_learning, Path(args.path))
    elif args.new_adr:
        create_new_adr(args.new_adr, Path(args.path))
    elif args.new_concept:
        create_new_concept(args.new_concept, Path(args.path))
    elif args.archive_learnings:
        archive_learnings(Path(args.path), args.older_than)
    elif args.name:
        # Scaffold new project
        interview_data = None
        if args.interview:
            with open(args.interview) as f:
                interview_data = json.load(f)
        
        scaffold_project(
            args.name,
            Path(args.path),
            args.type,
            args.lang,
            not args.no_git,
            args.large,
            interview_data
        )
    else:
        parser.print_help()
        sys.exit(1)


if __name__ == "__main__":
    main()
