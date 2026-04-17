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

## 6.3 Downstream Handoff (conditional)

Two downstream consumers depend on the gateway API: the **`openclaw-commune/`** plugin and the **`tools/commune-cli/`** CLI. Both live outside the feature's implementation loop — they are updated in a separate session (or later in this one) by the `openclaw-commune-plugin` and `commune-cli` skills.

**Decide if a handoff is required**: write one if this feature added, removed, or changed any of:

- REST routes in `apps/gateway/src/modules/*/routes.ts`
- WebSocket events (new event types or payload shape changes)
- Shared types in `packages/types/` that downstreams import
- Authentication, CSRF, rate-limit, or permission rules affecting callers

If none of the above changed (e.g., frontend-only, DB-internal, service-layer refactor), skip this step.

**If required**, create `docs/handoffs/FXXX-downstream.md` using the structure defined in [docs/CLAUDE.md](../../../../docs/CLAUDE.md#handoffs). Populate it with:

- Exact API surface changes (endpoints, events, types) — copy from the plan or diff, don't paraphrase
- Per-consumer section (plugin, CLI) with a yes/no update verdict and a concrete checklist of files and actions
- Verification steps so the follow-up session can confirm the downstream update worked

Leave the status as `📋 Pending` — a later session (`/openclaw-commune-plugin` or `/commune-cli` skills) picks this up and ticks off the checklist.

Announce to the user that a handoff was written so they know to queue (or immediately run) the follow-up session.

## 6.4 Update Plan

Update `docs/plans/FXXX-*.md`:

- Set status to "Completed"
- Fill Execution Log with summary of what was done
- Check off all completed steps

## 6.5 Commit

Stage all changed files and commit:

```
git commit -m "feat: implement FXXX: Feature Name"
```

Present summary to user: feature ID, grade from review, files changed count, and any deferred items.
