---
name: docs-validate
description: Validate documentation integrity - find broken links, orphaned docs, and doc-code sync issues. Use for weekly maintenance or before releases.
---

Validate the documentation system's integrity by checking for broken links, orphaned documents, and sync issues between documentation and code/backlog.

## Execution Steps

0. **Run the validation script first** (if available):
   - Run `npx tsx scripts/docs-validate.ts` to get structured JSON output
   - The script checks: broken links, orphaned docs, BACKLOG/spec status sync, and line count drift in index files
   - Use the JSON findings as the foundation for your report
   - Add context-aware suggestions and additional checks that the script cannot perform

1. **Build documentation link graph** (supplement script findings):
   - Scan all `.md` files in `docs/`, root level
   - Extract all markdown links `[text](path)`
   - Build graph of which docs link to which

2. **Find broken links**:
   - Check each link target exists
   - Flag relative links that resolve to non-existent files
   - Note any external links (don't validate, just note)

3. **Find orphaned documents**:
   - Identify docs not linked from any other doc
   - Exception: INDEX files and templates are OK to be orphaned
   - Prioritize: orphaned feature specs or concept docs need attention

4. **Check BACKLOG.md sync**:
   - For each feature in BACKLOG.md, check if corresponding `docs/features/fXXX-*.md` exists
   - Compare status between BACKLOG and feature spec
   - Flag mismatches (e.g., BACKLOG says Done but spec says Ready)

5. **Check WHATS_NEW.md coverage**:
   - Look at recent commits for feature completions
   - Check if corresponding WHATS_NEW.md entries exist
   - Flag missing entries for significant changes

6. **Generate validation report**:

```markdown
## Documentation Validation Report

### Summary

- Total docs scanned: [count]
- Issues found: [X errors, Y warnings]

### Errors (must fix)

1. **Broken Link** in `docs/architecture/INDEX.md:42`
   Link: `[EVENT_FLOW.md](EVENT_FLOW.md)`
   File does not exist

2. **Missing Feature Spec**
   BACKLOG.md lists F011 (Threads) but no `docs/features/f011-*.md` exists

3. **Status Mismatch**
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

### Sync Status

| Feature | BACKLOG Status | Spec Status | Spec Exists    |
| ------- | -------------- | ----------- | -------------- |
| F001    | Done           | Done        | Yes            |
| F004    | Done           | Ready       | Yes (MISMATCH) |
| F011    | Draft          | -           | No             |

### Link Graph Health

- Docs with no outgoing links: [count]
- Docs with no incoming links: [count]
- Most connected doc: [name] ([count] links)

### Recommendations

1. [Priority action based on findings]
2. [Secondary action]
3. [Optional improvement]
```

7. **Token efficiency**: Output should be ~300-450 tokens. Focus on issues, not healthy docs.

## Validation Rules

| Check             | Severity | Condition                                            |
| ----------------- | -------- | ---------------------------------------------------- |
| Broken link       | Error    | Link target doesn't exist                            |
| Missing spec      | Error    | Feature in BACKLOG but no spec file                  |
| Status mismatch   | Error    | BACKLOG and spec status disagree                     |
| Orphaned doc      | Warning  | Doc has no incoming links (except templates/indexes) |
| Missing WHATS_NEW | Warning  | Recent feature completion without entry              |
| Empty section     | Info     | Doc section with only placeholder text               |

## Notes

- Run weekly or before major releases
- Errors should be fixed before merging features
- Warnings can be deferred but tracked
- This command pairs well with `/docs-touched` after implementation
