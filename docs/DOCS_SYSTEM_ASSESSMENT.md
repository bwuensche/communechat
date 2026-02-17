# Documentation System Assessment

Assessment of the documentation infrastructure used by AI agents in the Commune project. This evaluates how well the system helps agents find context, stay consistent, and avoid drift.

**Assessment Date**: 2026-02-17
**Assessor**: Backend Agent
**Scope**: All documentation tooling, skills, hooks, and structural conventions

---

## Scorecard

| #   | Metric                     | Score        | Summary                                           |
| --- | -------------------------- | ------------ | ------------------------------------------------- |
| M1  | Context Efficiency         | 8 / 10       | Split files reduce context load; index files thin |
| M2  | Drift Prevention           | 6 / 10       | Good triggers exist, but all enforcement advisory |
| M3  | Decision Alignment         | 7 / 10       | ADR + LEARNINGS solid; discovery could improve    |
| M4  | Validation Completeness    | 4 / 10       | Prompt-only validation; no scripts or CI          |
| M5  | Composability & Automation | 5 / 10       | Skills reference each other; hooks not enabled    |
|     | **Overall**                | **6.0 / 10** | **Good foundation, needs automation**             |

---

## Metric 1: Context Efficiency (8/10)

How efficiently can an agent load only the context it needs?

### Strengths

**Split architecture dramatically reduces per-query context.** Before the split, an agent needing chat service API details had to load the full 1,732-line COMPONENTS.md. After the split, `components/chat-service.md` is 96 lines. Measured file sizes across all 19 split files:

| Collection    | Files | Min Lines | Max Lines | Avg Lines | Total Lines |
| ------------- | ----- | --------- | --------- | --------- | ----------- |
| `components/` | 10    | 37        | 633       | 171       | 1,705       |
| `data-model/` | 9     | 55        | 221       | 118       | 1,066       |

For most tasks an agent reads 1-2 split files (~150-300 lines) instead of the full monolith. The outlier is `components/gateway.md` at 633 lines, but the gateway genuinely has the largest surface area.

**Index files are thin and navigable.** COMPONENTS.md (28 lines) and DATA_MODEL.md (65 lines) serve as routing tables, not content dumps. Both include tables mapping domains to files.

**`/docs-context` skill prioritizes reading order.** It produces a tiered reading list (Priority 1 / 2 / 3) with estimated time, preventing agents from reading everything upfront.

**CLAUDE.md is structured with tables, not prose.** The 267-line CLAUDE.md uses tables for documentation triggers, quick navigation, and conventions rather than lengthy paragraphs. This is efficient for scanning.

**Skills have token budget guidance.** Each skill specifies a target output range (300-900 tokens depending on the skill), preventing verbose responses.

### Weaknesses

**CLAUDE.md is loaded every session.** At 267 lines it includes frontend rules, design system tokens, and forbidden patterns that are irrelevant to backend agents. There is no mechanism to load only relevant subsections per agent role.

**No sub-file targeting.** When an agent needs one table definition from `data-model/core.md` (221 lines), it must load the entire file. The split helps, but further granularity (anchored sections, collapsible details) is not available.

**Cross-cutting features require multi-file reads.** Features like F045 (agents) touch `components/agent-apis.md`, `data-model/bots-agents.md`, `components/gateway.md`, and `components/bots.md`. The `/docs-context` skill helps prioritize but cannot eliminate the multi-file overhead.

---

## Metric 2: Drift Prevention (6/10)

How well does the system prevent documentation from becoming stale?

### Strengths

**Trigger tables explicitly map code changes to doc updates.** CLAUDE.md contains two trigger tables (Automatic and Conditional) plus a cross-reference table. CONVENTIONS.md has a parallel Documentation Triggers table. This redundancy increases the chance agents notice them.

**`/docs-touched` generates specific checklists.** After implementation, this skill analyzes `git status` and `git diff` to produce a per-file checklist with concrete update actions, not just generic reminders.

**`/feature-review` includes a documentation dimension.** The review skill checks for updated feature specs, COMPONENTS.md entries, DATA_MODEL.md entries, WHATS_NEW.md entries, and ADR creation when triggers are met.

**LEARNINGS.md captures past mistakes.** With 27 active entries and a quick-reference table, agents can search for symptoms before debugging. This prevents repeating the same documentation gap.

### Weaknesses

**All enforcement is purely advisory.** Trigger tables, checklists, and skills produce text that agents may ignore. No mechanism blocks a commit or PR when documentation is stale. The entire system relies on agent compliance.

**9 inaccuracies found during the recent DATA_MODEL.md split.** Despite trigger tables existing for months, the monolithic DATA_MODEL.md accumulated errors that were only discovered during the manual split process. This demonstrates that advisory-only enforcement has a measurable failure rate.

**Hooks are documented but not enabled.** `HOOK_RECOMMENDATIONS.md` (469 lines) describes 5 hooks with ready-to-paste JSON configurations, but `.claude/settings.json` only contains 2 hooks (migration validation and schema edit reminder). The SessionStart hook for WHATS_NEW.md injection and the pre-commit documentation checklist are not active.

**No CI/CD check for doc freshness.** There is no GitHub Action or pre-merge check that validates documentation. Drift is only caught if an agent manually runs `/docs-validate`.

**Documentation weight in feature-review is 5%.** This is the lowest weight of all 7 dimensions. An implementation could score a B grade overall while having zero documentation updates (scoring 0/10 on documentation only costs 0.5 points out of 10).

---

## Metric 3: Decision Alignment (7/10)

Can agents find and follow past decisions consistently?

### Strengths

**ADR system is well-established.** 11 ADRs (001-011, with gaps) document major architectural choices. Each follows a template with Context, Decision, Consequences, and Alternatives Considered. An INDEX.md provides a browsable list.

**DECISIONS_QUICK.md provides fast access.** A single table with ID, decision, rationale, and trade-off for each ADR. Agents can scan this in seconds rather than reading full ADR files.

**LEARNINGS.md prevents repeating mistakes.** The quick-reference table at the top maps symptoms to solutions with learning IDs (L001-L027). This is directly actionable.

**Feature specs include acceptance criteria and interface contracts.** These serve as mini-decisions about what a feature should do, reducing ambiguity during implementation.

**CONVENTIONS.md standardizes patterns.** Naming, import order, error handling, and testing patterns are documented with explicit DO/DON'T examples.

### Weaknesses

**ADR discovery depends on agents knowing to look.** There is no mechanism that surfaces a relevant ADR when an agent is about to make a conflicting decision. The `/docs-context` skill lists relevant ADRs in Priority 3 (background context), which agents may skip.

**No explicit decision-to-feature mapping.** When implementing F045 (agents), there is no quick way to find which ADRs apply. The agent must read DECISIONS_QUICK.md and mentally map decisions to the feature.

**`/docs-context` does not always surface relevant ADRs.** The skill's relevance mapping table only covers 6 focus areas (messaging, auth, voice, frontend, permissions, search). Newer features (games, bots, agents) are not mapped, so the skill relies on heuristic guessing.

---

## Metric 4: Validation Completeness (4/10)

How reliably can issues be detected and tracked?

### Strengths

**`/docs-validate` skill covers the right categories.** It checks broken links, orphaned documents, BACKLOG status sync, and WHATS_NEW.md coverage. The validation rules table distinguishes Error, Warning, and Info severity.

**`/feature-review` checks documentation completeness.** The Documentation dimension (section 2.7) has 7 specific checks including ADR triggers, concept doc triggers, and data-model update triggers.

**Plan template includes doc update checklist.** Implementation plans have a Documentation Updates section, catching missing docs during planning rather than after implementation.

### Weaknesses

**All validation is prompt-based.** The `/docs-validate` skill is a set of instructions, not a script. It depends on the agent correctly scanning files, extracting links, and checking existence. Agents may miss issues that a script would catch deterministically.

**No schema-to-documentation sync checking.** There is no validation that `packages/db/src/schema.ts` tables match what is documented in `docs/architecture/data-model/*.md`. New columns or tables can be added to the schema without any alert that documentation is stale.

**No route-to-documentation sync checking.** Similarly, adding endpoints in `apps/gateway/src/routes/` or `services/*/src/routes/` does not trigger a validation that `docs/architecture/components/*.md` is up to date.

**No validation script exists.** There is no `scripts/docs-validate.ts` or equivalent. A script could deterministically check link validity, extract table names from schema.ts, and diff against documented tables. This would catch 100% of structural issues versus the estimated ~80% that prompt-based validation catches.

**No CI integration.** Even if a script existed, there is no GitHub Action to run it on PRs. Validation only happens when an agent manually invokes `/docs-validate`.

**No issue tracking.** `/docs-validate` has no way to track whether previously reported issues were fixed. Each run starts fresh with no memory of past findings.

---

## Metric 5: Composability & Automation (5/10)

Can tools work together and run without manual intervention?

### Strengths

**Skills reference each other.** `/docs-touched` suggests running `/docs-validate` afterward. `/docs-validate` pairs with `/docs-touched`. `/feature-review` references `/docs-context`, `/docs-touched`, and `/docs-validate`. This creates a logical workflow chain.

**Plan template integrates skills into workflow.** The feature plan template references `/docs-context` for research, `/docs-touched` for post-implementation, and `/docs-validate` for verification.

**Hook system is designed for automation.** `HOOK_RECOMMENDATIONS.md` provides 5 hooks covering SessionStart, PreToolUse (commits), and PostToolUse (migrations, services, routes). The combined configuration section provides copy-paste JSON.

**Skills produce markdown output readable by agents.** All 5 documentation skills output structured markdown with tables, checklists, and actionable items. This is consumable by other agents in a team workflow.

### Weaknesses

**No skill produces machine-readable output.** All skills output human-readable markdown. If a CI script or another tool needed to consume validation results, it would need to parse markdown. A JSON output mode would enable tool chaining.

**Hooks are mostly not enabled.** Of the 5 recommended hooks, only 2 PostToolUse hooks are active in `.claude/settings.json` (migration validation and schema edit reminder). The highest-value hooks (SessionStart for WHATS_NEW.md, PreToolUse for commit checklist) are not enabled.

**No CI/CD pipeline for doc checks.** The entire documentation validation workflow is manual. There is no automated step in PR review, merge, or deployment that checks documentation.

**Skills cannot call scripts.** Skills are pure prompt instructions. They cannot invoke `scripts/docs-validate.ts` (even if it existed) to get deterministic results. The agent must manually run commands and interpret output.

**No feedback loop from validation to task creation.** When `/docs-validate` finds issues, the findings exist only in the conversation. They are not written to a tracking file, BACKLOG.md, or GitHub Issues. Issues may be forgotten between sessions.

---

## Current Infrastructure Inventory

### Active Components

| Component                 | Type              | Location                        | Status               |
| ------------------------- | ----------------- | ------------------------------- | -------------------- |
| CLAUDE.md                 | Instruction file  | Root                            | Active, 267 lines    |
| CONVENTIONS.md            | Standards doc     | Root                            | Active, 322 lines    |
| LEARNINGS.md              | Knowledge base    | Root                            | Active, 27 entries   |
| DECISIONS_QUICK.md        | Decision index    | Root                            | Active, 11 decisions |
| WHATS_NEW.md              | Change log        | Root                            | Active               |
| `/docs-index`             | Skill             | `.claude/skills/`               | Active               |
| `/docs-context`           | Skill             | `.claude/skills/`               | Active               |
| `/docs-touched`           | Skill             | `.claude/skills/`               | Active               |
| `/docs-validate`          | Skill             | `.claude/skills/`               | Active               |
| `/docs-quality`           | Skill             | `.claude/skills/`               | Active               |
| `/feature-review`         | Skill             | `.claude/skills/`               | Active               |
| Migration validation hook | PostToolUse       | `.claude/settings.json`         | Active               |
| Schema edit reminder hook | PostToolUse       | `.claude/settings.json`         | Active               |
| COMPONENTS.md index       | Architecture doc  | `docs/architecture/`            | Active, 28 lines     |
| DATA_MODEL.md index       | Architecture doc  | `docs/architecture/`            | Active, 65 lines     |
| 10 component split files  | Architecture docs | `docs/architecture/components/` | Active               |
| 9 data-model split files  | Architecture docs | `docs/architecture/data-model/` | Active               |
| 11 ADRs + index           | Decision records  | `docs/adr/`                     | Active               |

### Designed but Not Active

| Component                | Type          | Location                  | Status                  |
| ------------------------ | ------------- | ------------------------- | ----------------------- |
| SessionStart hook        | Hook          | `HOOK_RECOMMENDATIONS.md` | Documented, not enabled |
| Pre-commit doc checklist | Hook          | `HOOK_RECOMMENDATIONS.md` | Documented, not enabled |
| Post-migration reminder  | Hook          | `HOOK_RECOMMENDATIONS.md` | Documented, not enabled |
| Post-service ADR prompt  | Hook          | `HOOK_RECOMMENDATIONS.md` | Documented, not enabled |
| Post-route-edit reminder | Hook          | `HOOK_RECOMMENDATIONS.md` | Documented, not enabled |
| Validation script        | Script        | N/A                       | Does not exist          |
| CI doc check             | GitHub Action | N/A                       | Does not exist          |

---

## Recommendations (Priority Order)

### Priority 1: Enable Hooks (Effort: Low, Impact: High)

**What**: Add the SessionStart and PreToolUse commit hooks from `HOOK_RECOMMENDATIONS.md` to `.claude/settings.json`.

**Why**: These two hooks address the biggest gap (advisory-only enforcement) with zero risk. The SessionStart hook injects WHATS_NEW.md context automatically, eliminating the most common agent oversight. The pre-commit hook surfaces the documentation checklist at the exact moment it matters.

**How**: Copy the SessionStart and PreToolUse blocks from the "Combined Configuration" section of `HOOK_RECOMMENDATIONS.md` into `.claude/settings.json`.

### Priority 2: Create a Validation Script (Effort: Medium, Impact: High)

**What**: Create `scripts/docs-validate.ts` that programmatically checks:

- Broken links in all markdown files
- Schema tables in `packages/db/src/schema.ts` vs. documented tables in `data-model/*.md`
- Route files in `*/routes/*.ts` vs. documented endpoints in `components/*.md`
- BACKLOG.md status vs. feature spec status

**Why**: A script catches 100% of structural issues deterministically. The `/docs-validate` skill can then be updated to run the script first and interpret the JSON output, combining deterministic checking with context-aware recommendations.

**Output format**: JSON for machine consumption, with a human-readable summary mode.

```typescript
interface ValidationResult {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  info: ValidationIssue[];
  summary: { total: number; errors: number; warnings: number };
}

interface ValidationIssue {
  type: "broken_link" | "schema_drift" | "route_drift" | "status_mismatch";
  file: string;
  line?: number;
  message: string;
  suggestion?: string;
}
```

### Priority 3: Run Validation in CI (Effort: Medium, Impact: High)

**What**: Add a GitHub Action that runs the validation script on every PR that modifies `packages/db/`, `*/routes/`, or `docs/`.

**Why**: This is the only way to guarantee documentation is checked before merge. Advisory reminders have a demonstrated failure rate (9 inaccuracies found in DATA_MODEL.md during the split).

**Implementation**: A lightweight action that runs `bun scripts/docs-validate.ts --ci` and fails the check if errors are found. Warnings produce annotations but do not block.

### Priority 4: Increase Documentation Weight in Feature Review (Effort: Low, Impact: Medium)

**What**: Increase the Documentation dimension weight in `/feature-review` from 5% to 10%, taking 2.5% from UX Quality and 2.5% from Performance.

**Why**: At 5%, documentation has negligible impact on the overall grade. A feature with perfect scores everywhere else but zero documentation still scores 9.5/10 (Grade A). At 10%, the same scenario scores 9.0/10, which at least puts it at the boundary. The suggested donor dimensions (UX and Performance) are already well-covered by linting and design system enforcement.

### Priority 5: Add Related Files Sections to Split Files (Effort: Low, Impact: Medium)

**What**: Add a "Related Files" section at the top of each split file listing the 2-3 most commonly co-read files.

**Why**: Cross-cutting features require reading multiple split files. Currently agents must navigate back to the index to find related files. A "Related Files" section provides direct links.

**Example** for `components/chat-service.md`:

```markdown
## Related Files

- [gateway.md](gateway.md) - REST endpoints that proxy to this service
- [data-model/messaging.md](../data-model/messaging.md) - Schema for messages, threads, reactions
- [bots.md](bots.md) - Bot integration with chat events
```

### Priority 6: Add a `/docs-search` Skill (Effort: Medium, Impact: Medium)

**What**: Create a skill that helps agents find the right split file by keyword or table name, without reading the full index.

**Why**: After the split, agents sometimes read the wrong file (e.g., looking for `api_tokens` in `data-model/admin.md` when it is in `data-model/bots-agents.md`). A search skill that maps keywords to files would reduce misdirected reads.

---

## Comparison: Advisory vs. Automated Enforcement

| Enforcement Method          | Coverage              | Reliability                | Cost to Implement            |
| --------------------------- | --------------------- | -------------------------- | ---------------------------- |
| Trigger tables in CLAUDE.md | All changes           | ~60% (agent must notice)   | Already exists               |
| `/docs-touched` skill       | Post-implementation   | ~75% (agent must run it)   | Already exists               |
| PreToolUse commit hook      | Pre-commit            | ~85% (fires automatically) | Copy-paste JSON              |
| Validation script           | All structural issues | ~95% (deterministic)       | ~4 hours dev time            |
| CI check on PR              | Pre-merge             | ~99% (blocks merge)        | ~2 hours after script exists |

The progression from left to right increases reliability at each step. The current system operates entirely in the first two columns. Enabling hooks moves to column 3. Adding a script and CI check reaches column 5.

---

## Summary

The documentation system has a strong conceptual foundation: split architecture for context efficiency, well-designed skills for agent workflow, trigger tables for drift prevention, and an ADR system for decision tracking. The primary weakness is the gap between design and enforcement. All checks are advisory, hooks are documented but mostly not enabled, and no scripts or CI checks exist to catch drift deterministically.

The highest-ROI action is enabling the SessionStart and pre-commit hooks (Priority 1), which takes minutes and immediately improves agent compliance. The highest-impact structural change is building a validation script (Priority 2) and running it in CI (Priority 3), which closes the reliability gap from ~75% to ~99%.

**Overall Score: 6.0/10** -- a well-designed system that needs its automation layer activated and extended.
