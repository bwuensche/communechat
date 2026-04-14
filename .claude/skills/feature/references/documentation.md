# Phase 6: Documentation & Wrap-up

## 6.1 Identify Documentation Needs

Run the `/docs-touched` skill to get a checklist of docs that need updating.

## 6.2 Update Documentation

Work through the checklist:

1. **Feature doc** (`docs/features/fXXX-*.md`):
   - Set status to `✅ Done`
   - Check off acceptance criteria that are met
   - Add Implementation Notes section if behavior differs from spec

2. **BACKLOG.md** (use CLI for safe edits):
   - Run `pnpm backlog status FXXX done` to mark complete
   - Run `pnpm backlog show FXXX` to see acceptance criteria numbers
   - Run `pnpm backlog check FXXX <N>` for each criterion to check off

3. **WHATS_NEW.md**:
   - Add entry with date, what changed, key details, files affected

4. **Architecture docs** (if applicable):
   - `docs/architecture/components/*.md` — new API endpoints
   - `docs/architecture/data-model/*.md` — schema changes
   - `docs/architecture/components/gateway.md` — new WebSocket events

5. **Observability docs** (if new metrics or important logs were added):
   - `docs/concepts/observability.md` — append new Prometheus metrics to the metrics reference table; add notable error/warn logs to the "important logs to monitor" list
   - Cross-check the feature's Observability Plan against what was actually implemented; note any deviations in the feature doc's Implementation Notes

6. **ADR** (if architectural decision was made):
   - Create `docs/adr/XXX-title.md` from template

7. **LEARNINGS.md** (if non-obvious bug was solved):
   - Add entry with symptoms, root cause, fix, prevention

## 6.3 Update Plan

Update `docs/plans/FXXX-*.md`:

- Set status to "Completed"
- Fill Execution Log with summary of what was done
- Check off all completed steps

## 6.4 Commit

Stage all changed files and commit:

```
git commit -m "feat: implement FXXX: Feature Name"
```

Present summary to user: feature ID, grade from review, files changed count, and any deferred items.
