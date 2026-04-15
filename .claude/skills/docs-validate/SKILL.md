---
name: docs-validate
description: Validate documentation integrity - find broken links, orphaned docs, and doc-code sync issues. Use for weekly maintenance or before releases.
---

Validate the documentation system's integrity by checking for broken links, orphaned documents, and sync issues between documentation and code/backlog.

## Execution Steps

1. **Run the validation script**:
   - Run `npx tsx scripts/docs-validate.ts` to get structured JSON output
   - The script covers: broken links, orphaned docs, BACKLOG/spec status sync, and line count drift in index files
   - Use the JSON findings as the sole foundation for your report
   - If the script fails, fall back to manual scanning (steps 2–5 below)

2. **[Script fallback only] Build documentation link graph**:
   - Scan all `.md` files in `docs/`, root level
   - Extract all markdown links `[text](path)`
   - Build graph of which docs link to which

3. **[Script fallback only] Find broken links**:
   - Check each link target exists
   - Flag relative links that resolve to non-existent files
   - Note any external links (don't validate, just note)

4. **[Script fallback only] Find orphaned documents**:
   - Identify docs not linked from any other doc
   - Exception: INDEX files and templates are OK to be orphaned
   - Prioritize: orphaned feature specs or concept docs need attention

5. **[Script fallback only] Check BACKLOG.md sync**:
   - For each feature in BACKLOG.md, check if corresponding `docs/features/fXXX-*.md` exists
   - Compare status between BACKLOG and feature spec
   - Flag mismatches (e.g., BACKLOG says Done but spec says Ready)

6. **[Always manual] Check WHATS_NEW.md coverage**:
   - The script does NOT check this — always do it manually
   - Look at recent commits for feature completions (`git log --oneline -20`)
   - Check if corresponding WHATS_NEW.md entries exist
   - Flag missing entries for significant changes

7. **Generate validation report**:

```markdown
## Documentation Validation Report

### Summary

- Issues found: [X errors, Y warnings, Z info]

### Errors (must fix)

1. **Broken Link** in `docs/architecture/INDEX.md:42`
   Link: `[EVENT_FLOW.md](EVENT_FLOW.md)`
   File does not exist

2. **Status Mismatch**
   - BACKLOG.md: F004 = Done
   - docs/features/f004-\*.md: Status = Ready
     Action: Update feature spec status

### Warnings (should fix)

1. **Orphaned Doc**: `docs/concepts/event-types.md`
   Not linked from any other documentation
   Suggestion: Add to INDEX.md or CLAUDE.md navigation

2. **Missing WHATS_NEW Entry**
   Commit `abc123` completed F010 but no WHATS_NEW.md entry found
   Suggestion: Add entry for Message Search feature

### Info (low priority)

1. **Missing Sub-ID Spec**: F021a–g have no individual spec files
   Parent spec `docs/features/f021-*.md` covers these — OK to leave

### Recommendations

1. [Priority action based on findings]
2. [Secondary action]
3. [Optional improvement]
```

8. **Token efficiency**: Output should be ~400-600 tokens. Focus on issues, skip healthy docs.

## Validation Rules

| Check             | Severity | Condition                                                   |
| ----------------- | -------- | ----------------------------------------------------------- |
| Broken link       | Error    | Link target doesn't exist                                   |
| Status mismatch   | Error    | BACKLOG and spec status disagree                            |
| Orphaned doc      | Warning  | Doc has no incoming links (except templates/indexes/plans)  |
| Line count drift  | Warning  | Index file line count is >20% off from actual file length   |
| Missing WHATS_NEW | Warning  | Recent feature completion without entry                     |
| Missing spec      | Info     | Feature ID in BACKLOG but no spec file (normal for sub-IDs) |
| Empty section     | Info     | Doc section with only placeholder text                      |

## Notes

- Run weekly or before major releases
- Errors should be fixed before merging features
- Warnings can be deferred but tracked
- This command pairs well with `/docs-touched` after implementation
